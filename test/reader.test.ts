import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_FILE_SIZE, ProjectReader } from "../src/server/reader.ts";
import { readStats } from "../src/server/stats.ts";

const RUN = "20260101-1767225600-some-run";

let dir: string;
let data: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "atry-reader-"));
  data = join(dir, "project", ".agent-relay");
  await mkdir(join(data, RUN, "10-plan"), { recursive: true });
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const reader = () => new ProjectReader(join(dir, "project"));

describe("ProjectReader", () => {
  it("returns empty lists without .agent-relay", async () => {
    const none = new ProjectReader(dir);
    expect(await none.runs()).toEqual({ runs: [], problems: [] });
    expect(await none.brainstorms()).toEqual({ brainstorms: [], problems: [] });
    expect(await none.run(RUN)).toBeUndefined();
  });

  it("does not read through a link that leaves .agent-relay", async () => {
    const outside = join(dir, "outside");
    await mkdir(join(outside, "10-plan"), { recursive: true });
    await writeFile(join(outside, "10-plan", "overview.md"), "secret");
    await writeFile(join(outside, "run.json"), '{"title":"secret"}');
    await symlink(outside, join(data, "20260102-1767312000-linked-run"));
    await symlink(join(outside, "run.json"), join(data, RUN, "run.json"));
    await symlink(join(outside, "10-plan", "overview.md"), join(data, RUN, "10-plan", "overview.md"));
    await symlink(outside, join(data, RUN, "20-implement"));

    const list = await reader().runs();
    expect(list.runs.map((run) => run.name)).toEqual([RUN]);
    const detail = await reader().run(RUN);
    expect(JSON.stringify([list, detail])).not.toContain("secret");
    expect(detail?.problems.map((problem) => problem.file)).toContain(`${RUN}/10-plan/overview.md`);
    expect(await reader().run("20260102-1767312000-linked-run")).toBeUndefined();
  });

  it("reports a file larger than the limit", async () => {
    await writeFile(join(data, RUN, "10-plan", "overview.md"), "a".repeat(MAX_FILE_SIZE + 1));
    const detail = await reader().run(RUN);
    expect(detail?.overview).toBe("");
    expect(detail?.problems).toEqual([
      { file: `${RUN}/10-plan/overview.md`, reason: "Larger than 2 MB" },
    ]);
  });

  it("reports an empty JSON file, but not a missing one", async () => {
    expect((await reader().runs()).runs[0]?.problems).toEqual([]);
    await writeFile(join(data, RUN, "run.json"), "");
    const problems = (await reader().runs()).runs[0]?.problems;
    expect(problems).toMatchObject([{ file: `${RUN}/run.json` }]);
    expect(problems?.[0]?.reason).toContain("Invalid JSON");
  });

  it("names the task of an unverified item without an id", async () => {
    await mkdir(join(data, RUN, "30-self-review"));
    const item = { task: "T1", claim: "c", status: "open", evidence: "e" };
    await writeFile(
      join(data, RUN, "30-self-review", "01.json"),
      JSON.stringify({ unverified: [item] }),
    );
    expect((await reader().run(RUN))?.reviews[0]?.unverified[0]?.id).toBe("T1");
  });

  it("skips bad event lines and reports the file once", async () => {
    const line = (action: string, minute: number) =>
      JSON.stringify({ ts: `2026-01-01T00:0${minute}:00.000Z`, stage: "plan", action, x: 1 });
    const content = [line("started", 0), "not json", '{"ts":"soon"}', line("completed", 2), ""];
    await writeFile(join(data, RUN, "events.jsonl"), content.join("\n"));
    const detail = await reader().run(RUN);
    expect(detail?.timing.stageTime).toBe(120_000);
    expect(detail?.problems).toEqual([
      { file: `${RUN}/events.jsonl`, reason: "Skipped 2 bad lines, first at line 2" },
    ]);
  });

  it("reads run content without reading events.jsonl", async () => {
    await writeFile(join(data, RUN, "10-plan", "overview.md"), "# Plan\n");
    await writeFile(join(data, RUN, "events.jsonl"), "not json\n");
    const content = await reader().runContent(RUN);
    expect(content?.overview).toBe("# Plan\n");
    expect(content?.problems).toEqual([]);
    expect(await reader().runContent("../outside")).toBeUndefined();
  });

  it("keeps the times and reports the file in the stats when an event line is bad", async () => {
    const line = (action: string, minute: number) =>
      JSON.stringify({ ts: `2026-01-01T00:0${minute}:00.000Z`, stage: "plan", action });
    const content = [line("started", 0), "not json", line("completed", 2)];
    await writeFile(join(data, RUN, "events.jsonl"), content.join("\n"));
    const stats = await readStats(reader());
    expect(stats.stageTime).toBe(120_000);
    expect(stats.problems).toEqual([
      { file: `${RUN}/events.jsonl`, reason: "Skipped 1 bad line, first at line 2" },
    ]);
  });

  it("returns null times without events.jsonl", async () => {
    const detail = await reader().run(RUN);
    expect(detail?.timing).toEqual({
      stages: [],
      tasks: [],
      stageTime: null,
      first: null,
      last: null,
    });
    expect(detail?.outcome).toEqual({ tests: {}, notes: [] });
    expect(detail?.problems).toEqual([]);
  });

  it("does not read events through a link that leaves .agent-relay", async () => {
    const outside = join(dir, "events.jsonl");
    const event = { ts: "2026-01-01T00:00:00.000Z", stage: "plan", action: "started" };
    await writeFile(outside, JSON.stringify(event));
    await symlink(outside, join(data, RUN, "events.jsonl"));
    const detail = await reader().run(RUN);
    expect(detail?.timing.first).toBeNull();
    expect(detail?.problems.map((problem) => problem.file)).toEqual([`${RUN}/events.jsonl`]);
  });

  it("does not use a task id as a path", async () => {
    await writeFile(join(data, RUN, "10-plan", "index.json"), '{"tasks":[{"id":"../../x"}]}');
    expect((await reader().run(RUN))?.planTasks).toEqual([]);
    expect((await reader().runs()).runs[0]?.tasks).toEqual([]);
  });

  it("counts planned tasks in the run list and merges run.json statuses", async () => {
    await writeFile(
      join(data, RUN, "10-plan", "index.json"),
      JSON.stringify({
        tasks: ["T1", "T2", "T3", "T4", "T5", "T6", "bad-id"].map((id) => ({ id, title: id })),
      }),
    );
    await writeFile(
      join(data, RUN, "run.json"),
      JSON.stringify({
        state: {
          tasks: [
            { id: "T1", status: "done" },
            { id: "T2", status: "done" },
            { id: "T3", status: "in-progress" },
          ],
        },
      }),
    );
    const list = await reader().runs();
    expect(list.runs[0]?.tasks).toEqual([
      { id: "T1", status: "done" },
      { id: "T2", status: "done" },
      { id: "T3", status: "in-progress" },
      { id: "T4", status: "" },
      { id: "T5", status: "" },
      { id: "T6", status: "" },
    ]);
    expect(list.runs[0]?.problems).toEqual([]);
  });

  it("returns all planned tasks with empty status when none have started", async () => {
    await writeFile(
      join(data, RUN, "10-plan", "index.json"),
      JSON.stringify({ tasks: [{ id: "T2" }, { id: "T1" }] }),
    );
    await writeFile(join(data, RUN, "run.json"), JSON.stringify({ state: { tasks: [] } }));
    const list = await reader().runs();
    expect(list.runs[0]?.tasks).toEqual([
      { id: "T1", status: "" },
      { id: "T2", status: "" },
    ]);
  });

  it("includes tasks named only in run.json in task-number order", async () => {
    await writeFile(
      join(data, RUN, "10-plan", "index.json"),
      JSON.stringify({ tasks: [{ id: "T1" }, { id: "T3" }] }),
    );
    await writeFile(
      join(data, RUN, "run.json"),
      JSON.stringify({ state: { tasks: [{ id: "T2", status: "done" }] } }),
    );
    expect((await reader().runs()).runs[0]?.tasks).toEqual([
      { id: "T1", status: "" },
      { id: "T2", status: "done" },
      { id: "T3", status: "" },
    ]);
  });

  it("keeps run.json tasks without a problem when 10-plan/index.json is missing", async () => {
    await writeFile(
      join(data, RUN, "run.json"),
      JSON.stringify({ state: { tasks: [{ id: "T1", status: "done" }] } }),
    );
    const list = await reader().runs();
    expect(list.runs[0]?.tasks).toEqual([{ id: "T1", status: "done" }]);
    expect(list.runs[0]?.problems).toEqual([]);
  });

  it("reports a malformed index once in list, run detail, and stats", async () => {
    await writeFile(join(data, RUN, "10-plan", "index.json"), "{");
    await writeFile(
      join(data, RUN, "run.json"),
      JSON.stringify({ state: { tasks: [{ id: "T1", status: "done" }] } }),
    );
    const list = await reader().runs();
    expect(list.runs[0]?.tasks).toEqual([{ id: "T1", status: "done" }]);
    expect(list.runs[0]?.problems).toMatchObject([{ file: `${RUN}/10-plan/index.json` }]);
    expect(list.runs[0]?.problems).toHaveLength(1);

    const detail = await reader().run(RUN);
    expect(detail?.problems).toMatchObject([{ file: `${RUN}/10-plan/index.json` }]);
    expect(detail?.problems).toHaveLength(1);

    const stats = await readStats(reader());
    expect(stats.problems).toMatchObject([{ file: `${RUN}/10-plan/index.json` }]);
    expect(stats.problems).toHaveLength(1);
  });
});

describe("ProjectReader knowledge", () => {
  const folder = () => join(data, RUN, "90-distill", "knowledge");
  const writeIndex = async (value: unknown) => {
    await mkdir(folder(), { recursive: true });
    await writeFile(
      join(folder(), "index.json"),
      typeof value === "string" ? value : JSON.stringify(value),
    );
  };

  it("reads items with their metadata and Markdown", async () => {
    const meta = {
      id: "01",
      type: "other",
      slug: "one",
      title: "One",
      file: "one.md",
      scope: ["src/a.ts"],
      origin: "new-origin",
      evidence: ["10-plan/overview.md"],
    };
    await writeIndex({ items: [{ ...meta, unknown: 1 }] });
    await writeFile(join(folder(), "one.md"), "# One\n\nBody");
    const detail = await reader().run(RUN);
    expect(detail?.knowledge).toEqual([{ ...meta, markdown: "# One\n\nBody" }]);
    expect(detail?.problems).toEqual([]);
  });

  it("returns no items and no problem without 90-distill", async () => {
    const detail = await reader().run(RUN);
    expect(detail?.knowledge).toEqual([]);
    expect(detail?.problems).toEqual([]);
  });

  it("reports a malformed index", async () => {
    await writeIndex("{");
    const detail = await reader().run(RUN);
    expect(detail?.knowledge).toEqual([]);
    expect(detail?.problems).toMatchObject([{ file: `${RUN}/90-distill/knowledge/index.json` }]);
  });

  it("reports an index without an items list", async () => {
    await writeIndex({ schema: 1 });
    const detail = await reader().run(RUN);
    expect(detail?.knowledge).toEqual([]);
    expect(detail?.problems).toEqual([
      { file: `${RUN}/90-distill/knowledge/index.json`, reason: "No items list" },
    ]);
  });

  it("reports a missing and an oversized Markdown file", async () => {
    await writeIndex({ items: [{ file: "gone.md" }, { file: "big.md" }] });
    await writeFile(join(folder(), "big.md"), "a".repeat(MAX_FILE_SIZE + 1));
    const detail = await reader().run(RUN);
    expect(detail?.knowledge.map((item) => item.markdown)).toEqual(["", ""]);
    expect(detail?.problems).toEqual([
      { file: `${RUN}/90-distill/knowledge/gone.md`, reason: "Missing file" },
      { file: `${RUN}/90-distill/knowledge/big.md`, reason: "Larger than 2 MB" },
    ]);
  });

  it("does not read an item file that is not a plain .md name", async () => {
    const files = ["../../run.json", "../secret.md", "a/b.md", "a\\b.md", "..md", ".md", "a.txt", 1];
    await writeIndex({ items: files.map((file) => ({ file })) });
    await mkdir(join(folder(), "a"));
    await writeFile(join(folder(), "a", "b.md"), "secret");
    await writeFile(join(data, RUN, "90-distill", "secret.md"), "secret");
    const detail = await reader().run(RUN);
    expect(detail?.knowledge.map((item) => [item.file, item.markdown])).toEqual(
      files.map(() => ["", ""]),
    );
    expect(detail?.problems).toHaveLength(files.length);
    expect(JSON.stringify(detail)).not.toContain("secret\"");
  });
});
