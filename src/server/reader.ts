/**
 * Read one project's .agent-relay directory. This module never writes.
 * Every path is resolved, and a path that leaves .agent-relay is not read.
 */
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { join, sep } from "node:path";
import type {
  BrainstormDetail,
  BrainstormSummary,
  BrainstormsResponse,
  Claim,
  Finding,
  KnowledgeItem,
  OpenQuestion,
  Problem,
  Review,
  RunDetail,
  RunsResponse,
  RunSummary,
  RunTask,
  RunTiming,
  TaskState,
} from "../shared/types.ts";
import type { RunStats } from "./stats.ts";
import { inCompletionOrder, parseEvents, runOutcome, runTiming, type RunEvent } from "./timing.ts";

export const MAX_FILE_SIZE = 2 * 1024 * 1024;
export type RunContent = Omit<RunDetail, "timing" | "outcome">;

const RUN_NAME = /^(\d{8})-(\d{10,11})-([a-z0-9]+(?:-[a-z0-9]+)*)$/;
const BRAINSTORM_NAME = /^(\d{8})-([a-z0-9]+(?:-[a-z0-9]+)*)$/;
const TASK_ID = /^T\d+$/;
const REVIEW_FILE = /^(\d+)\.(md|json)$/;
/** One path segment that ends in .md. */
const KNOWLEDGE_FILE = /^[^/\\]+\.md$/;

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const objects = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isObject) : []);
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];

const taskNumber = (id: string): number => Number(id.slice(1));

function reason(error: unknown): string {
  const code = (error as NodeJS.ErrnoException).code;
  return code ? `Cannot read (${code})` : (error as Error).message;
}

const isMissing = (error: unknown): boolean =>
  ["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "");

function openQuestions(value: unknown): OpenQuestion[] {
  return objects(value).map((item) => ({
    q: text(item.q),
    a: text(item.a),
    b: text(item.b),
    need: text(item.need),
  }));
}

function findings(review: Json | undefined): Finding[] {
  return objects(review?.findings).map((item) => ({
    id: text(item.id),
    severity: text(item.severity),
    file: text(item.file),
    line: typeof item.line === "number" ? item.line : null,
    status: text(item.status),
    evidence: text(item.evidence),
  }));
}

export class ProjectReader {
  private readonly root: string;

  constructor(projectPath: string) {
    this.root = join(projectPath, ".agent-relay");
  }

  /** The real path of a file or directory inside .agent-relay. Throws when it leaves. */
  private async resolve(path: string): Promise<string> {
    const root = await realpath(this.root);
    const real = await realpath(join(this.root, path));
    if (real !== root && !real.startsWith(root + sep)) {
      throw new Error("Points outside .agent-relay");
    }
    return real;
  }

  /** Content of a file, or undefined when it is missing or cannot be read. */
  private async read(path: string, problems: Problem[]): Promise<string | undefined> {
    try {
      const real = await this.resolve(path);
      const info = await stat(real);
      if (!info.isFile()) throw new Error("Not a regular file");
      if (info.size > MAX_FILE_SIZE) throw new Error("Larger than 2 MB");
      return await readFile(real, "utf8");
    } catch (error) {
      if (!isMissing(error)) problems.push({ file: path, reason: reason(error) });
      return undefined;
    }
  }

  /** Content of a file, or "" when it is missing or cannot be read. */
  async readText(path: string, problems: Problem[]): Promise<string> {
    return (await this.read(path, problems)) ?? "";
  }

  private async readJson(path: string, problems: Problem[]): Promise<Json | undefined> {
    const content = await this.read(path, problems);
    if (content === undefined) return undefined;
    try {
      const value: unknown = JSON.parse(content);
      if (isObject(value)) return value;
      problems.push({ file: path, reason: "Not a JSON object" });
    } catch (error) {
      problems.push({ file: path, reason: `Invalid JSON: ${(error as Error).message}` });
    }
    return undefined;
  }

  /** Names in a directory, or [] when it is missing or cannot be read. */
  async list(path: string, problems: Problem[]): Promise<string[]> {
    try {
      return (await readdir(await this.resolve(path))).sort();
    } catch (error) {
      if (!isMissing(error)) problems.push({ file: path || ".", reason: reason(error) });
      return [];
    }
  }

  /** True for a directory inside .agent-relay. */
  private async isDirectory(path: string): Promise<boolean> {
    try {
      return (await stat(await this.resolve(path))).isDirectory();
    } catch {
      return false;
    }
  }

  /** Parsed events from events.jsonl. A bad line is skipped and reported once for the file. */
  private async events(name: string, problems: Problem[]): Promise<RunEvent[]> {
    const file = `${name}/events.jsonl`;
    const { events, bad, firstBad } = parseEvents(await this.readText(file, problems));
    if (bad) {
      const lines = bad === 1 ? "1 bad line" : `${bad} bad lines`;
      problems.push({ file, reason: `Skipped ${lines}, first at line ${firstBad}` });
    }
    return events;
  }

  /** Timing from events.jsonl. */
  private async timing(name: string, problems: Problem[]): Promise<RunTiming> {
    return runTiming(await this.events(name, problems));
  }

  private async summary(name: string): Promise<{ summary: RunSummary; index: Json | undefined }> {
    const [, ymd = "", id = "", slug = ""] = RUN_NAME.exec(name) ?? [];
    const problems: Problem[] = [];
    const run = await this.readJson(`${name}/run.json`, problems);
    const index = await this.readJson(`${name}/10-plan/index.json`, problems);
    const state = isObject(run?.state) ? run.state : {};
    const runTasks: TaskState[] = objects(state.tasks).map((task) => ({
      id: text(task.id),
      status: text(task.status),
    }));
    const indexIds = objects(index?.tasks)
      .map((task) => text(task.id))
      .filter((taskId) => TASK_ID.test(taskId));
    let tasks: TaskState[];
    if (indexIds.length === 0) {
      tasks = runTasks;
    } else {
      const status = new Map(runTasks.map((task) => [task.id, task.status]));
      const order = (taskId: string) =>
        TASK_ID.test(taskId) ? taskNumber(taskId) : Number.POSITIVE_INFINITY;
      const ids = [...new Set([...indexIds, ...runTasks.map((task) => task.id)])].sort(
        (a, b) => order(a) - order(b),
      );
      tasks = ids.map((taskId) => ({ id: taskId, status: status.get(taskId) ?? "" }));
    }
    return {
      summary: {
        name,
        ymd,
        id,
        slug,
        title: text(run?.title) || slug,
        lifecycle: text(state.lifecycle),
        stage: text(state.stage),
        approved: state.approved === true,
        rounds: {
          self: await this.rounds(name, "self"),
          cross: await this.rounds(name, "cross"),
        },
        tasks,
        problems,
      },
      index,
    };
  }

  private async directories(path: string, pattern: RegExp, problems: Problem[]) {
    const names = (await this.list(path, problems)).filter((name) => pattern.test(name));
    const found = await Promise.all(
      names.map((name) => this.isDirectory(path ? `${path}/${name}` : name)),
    );
    return names.filter((_, index) => found[index]);
  }

  /** Run directory names, newest first. */
  async runNames(problems: Problem[] = []): Promise<string[]> {
    const names = await this.directories("", RUN_NAME, problems);
    // A run name starts with the date and the id, so name order is age order.
    names.reverse();
    return names;
  }

  /** Runs, newest first. */
  async runs(): Promise<RunsResponse> {
    const problems: Problem[] = [];
    const names = await this.runNames(problems);
    const entries = await Promise.all(names.map((name) => this.summary(name)));
    return { runs: entries.map((entry) => entry.summary), problems };
  }

  /** Run content without timing from events.jsonl. */
  async runContent(name: string): Promise<RunContent | undefined> {
    if (!RUN_NAME.test(name) || !(await this.isDirectory(name))) return undefined;
    const { summary, index } = await this.summary(name);
    const { problems } = summary;
    const overview = await this.readText(`${name}/10-plan/overview.md`, problems);
    const planned = new Map(objects(index?.tasks).map((task) => [text(task.id), task]));
    const status = new Map(summary.tasks.map((task) => [task.id, task.status]));
    const files = [
      ...(await this.list(`${name}/10-plan`, problems)),
      ...(await this.list(`${name}/20-implement`, problems)),
    ];
    const ids = [...new Set([...planned.keys(), ...status.keys(), ...files.map(stem)])]
      .filter((id) => TASK_ID.test(id))
      .sort((a, b) => taskNumber(a) - taskNumber(b));
    const planTasks: RunTask[] = [];
    for (const id of ids) {
      const task = planned.get(id);
      planTasks.push({
        id,
        title: text(task?.title),
        status: status.get(id) ?? "",
        deps: strings(task?.deps),
        files: strings(task?.files),
        plan: await this.readText(`${name}/10-plan/${id}.md`, problems),
        report: await this.readText(`${name}/20-implement/${id}.md`, problems),
      });
    }
    const reviews = [
      ...(await this.reviews(name, "self", problems)),
      ...(await this.reviews(name, "cross", problems)),
    ];
    const knowledge = await this.knowledge(name, problems);
    return { ...summary, overview, planTasks, reviews, knowledge };
  }

  async run(name: string): Promise<RunDetail | undefined> {
    const content = await this.runContent(name);
    if (!content) return undefined;
    const events = await this.events(name, content.problems);
    const reviews = inCompletionOrder(content.reviews, events);
    return { ...content, reviews, timing: runTiming(events), outcome: runOutcome(events) };
  }

  /** What the project stats need from a run. It reads no Markdown file. */
  async runStats(name: string): Promise<RunStats> {
    const {
      summary: { ymd, title, lifecycle, problems },
      index,
    } = await this.summary(name);
    const found: Finding[] = [];
    for (const kind of ["self", "cross"] as const) {
      const { folder, files } = await this.reviewFiles(name, kind, problems);
      for (const file of files.filter((file) => file.endsWith(".json"))) {
        found.push(...findings(await this.readJson(`${folder}/${file}`, problems)));
      }
    }
    return {
      name,
      ymd,
      title,
      lifecycle,
      timing: await this.timing(name, problems),
      taskTitles: new Map(objects(index?.tasks).map((task) => [text(task.id), text(task.title)])),
      findings: found,
      problems,
    };
  }

  private async reviewFiles(name: string, kind: Review["kind"], problems: Problem[]) {
    const folder = `${name}/${kind === "self" ? "30-self-review" : "40-cross-review"}`;
    const files = (await this.list(folder, problems)).filter((file) => REVIEW_FILE.test(file));
    return { folder, files };
  }

  /** An unreadable folder counts as empty here. The run page reports it. */
  private async rounds(name: string, kind: Review["kind"]): Promise<number> {
    const { files } = await this.reviewFiles(name, kind, []);
    return new Set(files.map(stem)).size;
  }

  private async reviews(name: string, kind: Review["kind"], problems: Problem[]) {
    const { folder, files } = await this.reviewFiles(name, kind, problems);
    const reviews: Review[] = [];
    for (const round of [...new Set(files.map(stem))]) {
      const data = await this.readJson(`${folder}/${round}.json`, problems);
      reviews.push({
        kind,
        round,
        markdown: await this.readText(`${folder}/${round}.md`, problems),
        tool: text(data?.tool),
        model: text(data?.model),
        findings: findings(data),
        unverified: objects(data?.unverified).map(
          (item): Claim => ({
            // Some older reviews name the task instead of an id.
            id: text(item.id) || text(item.task),
            claim: text(item.claim),
            status: text(item.status),
            evidence: text(item.evidence),
          }),
        ),
        open: openQuestions(data?.open),
      });
    }
    return reviews;
  }

  /** The distilled knowledge of a run, or [] without an index. */
  private async knowledge(name: string, problems: Problem[]): Promise<KnowledgeItem[]> {
    const folder = `${name}/90-distill/knowledge`;
    const indexFile = `${folder}/index.json`;
    const index = await this.readJson(indexFile, problems);
    if (!index) return [];
    if (!Array.isArray(index.items)) {
      problems.push({ file: indexFile, reason: "No items list" });
    }
    const items: KnowledgeItem[] = [];
    for (const item of objects(index.items)) {
      let file = text(item.file);
      let markdown = "";
      if (!KNOWLEDGE_FILE.test(file) || file.includes("..")) {
        problems.push({ file: indexFile, reason: `Invalid item file: ${JSON.stringify(item.file)}` });
        file = "";
      } else {
        const path = `${folder}/${file}`;
        const reported = problems.length;
        const content = await this.read(path, problems);
        // The index names the file, so a missing one is a problem too.
        if (content === undefined && problems.length === reported) {
          problems.push({ file: path, reason: "Missing file" });
        }
        markdown = content ?? "";
      }
      items.push({
        id: text(item.id),
        type: text(item.type),
        slug: text(item.slug),
        title: text(item.title),
        file,
        scope: strings(item.scope),
        origin: text(item.origin),
        evidence: strings(item.evidence),
        markdown,
      });
    }
    return items;
  }

  private async brainstormDetail(name: string): Promise<BrainstormDetail> {
    const [, ymd = "", slug = ""] = BRAINSTORM_NAME.exec(name) ?? [];
    const problems: Problem[] = [];
    const notes = await this.readText(`brainstorms/${name}/notes.md`, problems);
    const open = await this.readJson(`brainstorms/${name}/open.json`, problems);
    const title = /^#\s+(.+)$/m.exec(notes)?.[1]?.trim() || slug;
    return { name, ymd, slug, title, problems, notes, open: openQuestions(open?.open) };
  }

  /** Brainstorm directory names, newest first. */
  async brainstormNames(problems: Problem[] = []): Promise<string[]> {
    const names = await this.directories("brainstorms", BRAINSTORM_NAME, problems);
    names.reverse();
    return names;
  }

  /** Brainstorms, newest first. */
  async brainstorms(): Promise<BrainstormsResponse> {
    const problems: Problem[] = [];
    const names = await this.brainstormNames(problems);
    const brainstorms: BrainstormSummary[] = await Promise.all(
      names.map(async (name) => {
        const { notes: _notes, open: _open, ...summary } = await this.brainstormDetail(name);
        return summary;
      }),
    );
    return { brainstorms, problems };
  }

  async brainstorm(name: string): Promise<BrainstormDetail | undefined> {
    if (!BRAINSTORM_NAME.test(name) || !(await this.isDirectory(`brainstorms/${name}`))) {
      return undefined;
    }
    return this.brainstormDetail(name);
  }
}

function stem(file: string): string {
  return file.replace(/\.[^.]*$/, "");
}
