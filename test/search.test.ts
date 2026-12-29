import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ProjectReader } from "../src/server/reader.ts";
import { RESULT_LIMIT, search, type SearchOptions } from "../src/server/search.ts";
import { createAppServer } from "../src/server/server.ts";

const OLD = "20250101-1735689600-parser";
const RUN = "20260101-1767225600-graph-view";

let dir: string;
let server: Server;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "atry-search-"));
  const data = join(dir, ".agent-relay");
  await mkdir(join(data, RUN, "10-plan"), { recursive: true });
  await mkdir(join(data, "brainstorms", "20260101-ideas"), { recursive: true });
  await writeFile(join(data, RUN, "run.json"), '{"title":"Đường dẫn"}');
  await writeFile(join(data, RUN, "10-plan", "overview.md"), "# Plan\n\nVẽ Đồ Thị phụ thuộc.\n");
  // Decomposed text, as some editors write it.
  await writeFile(
    join(data, "brainstorms", "20260101-ideas", "notes.md"),
    "# Ideas\n\nthử đồ thị\n".normalize("NFD"),
  );
  server = createAppServer({ webRoot: dir, registryPath: join(dir, "projects.json") });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
});

afterAll(async () => {
  server.close();
  await rm(dir, { recursive: true, force: true });
});

const find = (query: string, options?: SearchOptions) =>
  search(new ProjectReader(dir), query, options);
const files = async (query: string, options?: SearchOptions) =>
  (await find(query, options)).results.map((result) => result.file);

describe("search", () => {
  it("ignores case and Vietnamese marks", async () => {
    const { results } = await find("do thi");
    expect(results).toEqual([
      {
        kind: "run",
        name: RUN,
        title: "Đường dẫn",
        scope: "plan",
        file: "10-plan/overview.md",
        snippet: "Vẽ Đồ Thị phụ thuộc.",
      },
      {
        kind: "brainstorm",
        name: "20260101-ideas",
        title: "Ideas",
        scope: "notes",
        file: "notes.md",
        snippet: "thử đồ thị",
      },
    ]);
  });

  it("matches titles and slugs, and needs every word", async () => {
    expect((await find("duong dan")).results[0]).toMatchObject({ name: RUN, file: "" });
    expect((await find("graph view")).results).toHaveLength(1);
    // The heading of the notes only repeats the title.
    expect((await find("ideas")).results).toMatchObject([{ name: "20260101-ideas", file: "" }]);
    expect((await find("do thi missing")).results).toEqual([]);
  });

  it.each(["", "   ", "-graph"])("returns nothing for %j", async (query) => {
    expect(await find(query)).toMatchObject({ results: [], total: 0 });
  });

  it("finds a pasted name, and the runs of a day", async () => {
    expect((await find(RUN)).results[0]).toMatchObject({ name: RUN, file: "" });
    expect((await find("20260101")).counts.title).toBe(2);
  });

  it("reads findings, questions, and task titles", async () => {
    const run = join(dir, ".agent-relay", OLD);
    await mkdir(join(run, "10-plan"), { recursive: true });
    await mkdir(join(run, "30-self-review"));
    await writeFile(join(run, "run.json"), '{"title":"Old"}');
    await writeFile(join(run, "10-plan", "index.json"), '{"tasks":[{"id":"T1","title":"Tune the lexer"}]}');
    await writeFile(
      join(run, "30-self-review", "01.json"),
      '{"findings":[{"id":"F1","evidence":"The lexer drops a token"}]}',
    );
    await writeFile(
      join(dir, ".agent-relay", "brainstorms", "20260101-ideas", "open.json"),
      '{"open":[{"q":"Which lexer?"}]}',
    );
    // The newer brainstorm comes first among equal matches.
    expect((await files("lexer")).sort()).toEqual(["10-plan/T1.md", "30-self-review/01.md", "open.json"]);
    expect(await files("lexer", { scope: "review" })).toEqual(["30-self-review/01.md"]);
    expect((await find("lexer", { scope: "review" })).counts).toMatchObject({ plan: 1, notes: 1 });
    expect((await files("lexer", { sort: "oldest" })).at(-1)).toBe("open.json");
    expect((await files("lexer", { sort: "newest" }))[0]).toBe("open.json");
  });

  it("matches a phrase across a line break, and leaves words out", async () => {
    const plan = join(dir, ".agent-relay", OLD, "10-plan");
    await writeFile(join(plan, "overview.md"), "Skip the close\ngate. Use --no-verify.\n");
    await writeFile(join(plan, "T1.md"), "The gate must close. It has no gate.\n");
    expect(await files('"close gate"')).toEqual(["10-plan/overview.md"]);
    expect(await files("close gate -skip")).toEqual(["10-plan/T1.md"]);
    expect(await files("--no-verify")).toEqual(["10-plan/overview.md"]);
  });

  it("puts titles and close matches first", async () => {
    const plan = join(dir, ".agent-relay", OLD, "10-plan");
    await writeFile(join(plan, "overview.md"), "alpha\n\nbeta\n");
    await writeFile(join(plan, "T1.md"), "alpha beta\n");
    expect(await files("alpha beta")).toEqual(["10-plan/T1.md", "10-plan/overview.md"]);
    await writeFile(join(plan, "T1.md"), "old\n");
    expect((await files("old"))[0]).toBe("");
  });

  it("searches distilled knowledge", async () => {
    const knowledge = join(dir, ".agent-relay", OLD, "90-distill", "knowledge");
    await mkdir(knowledge, { recursive: true });
    const item = {
      id: "01",
      type: "gotcha",
      title: "Quokka title",
      file: "gotcha_01_quokka.md",
      scope: ["src/wombat.ts"],
      origin: "agent-claimed",
      evidence: ["20-implement/numbat.md"],
    };
    const invalid = { ...item, title: "Quokka without a file", file: "../quokka.md" };
    await writeFile(join(knowledge, "index.json"), JSON.stringify({ items: [item, invalid] }));
    await writeFile(join(knowledge, item.file), "# Quokka title\n\nThe bilby is in the body.\n");

    const file = `90-distill/knowledge/${item.file}`;
    for (const query of ["quokka", "bilby", "wombat", "numbat", "gotcha agent-claimed"]) {
      expect((await find(query)).results).toMatchObject([{ scope: "knowledge", file }]);
    }
    const scoped = await find("quokka", { scope: "knowledge" });
    expect(scoped.results.map((result) => result.file)).toEqual([file]);
    expect(scoped.counts.knowledge).toBe(1);
    expect(await files("bilby", { scope: "plan" })).toEqual([]);

  });

  it("limits the number of results", async () => {
    const reports = join(dir, ".agent-relay", RUN, "20-implement");
    await mkdir(reports);
    for (let n = 0; n <= RESULT_LIMIT; n++) await writeFile(join(reports, `T${n}.md`), "many");
    const found = await find("many");
    expect(found.results).toHaveLength(RESULT_LIMIT);
    expect(found.total).toBe(RESULT_LIMIT + 1);
    expect(found.counts).toEqual({ title: 0, plan: 0, report: RESULT_LIMIT + 1, review: 0, knowledge: 0, notes: 0 });
    expect((await find("many", { limit: RESULT_LIMIT + 1 })).results).toHaveLength(RESULT_LIMIT + 1);
  });

  it("is served over HTTP", async () => {
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/projects`;
    await fetch(base, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "p", path: dir }),
    });
    const res = await fetch(`${base}/p/search?q=${encodeURIComponent("đồ thị")}`);
    expect(((await res.json()) as { results: unknown[] }).results.length).toBeGreaterThan(0);
    const get = async (query: string) =>
      (await (await fetch(`${base}/p/search?${query}`)).json()) as { results: unknown[]; total: number };
    expect((await get("q=many&limit=2")).results).toHaveLength(2);
    expect((await get("q=many&in=plan")).total).toBe(0);
    // Unknown and non-positive values are ignored.
    expect((await get("q=many&in=bad&sort=bad&limit=bad")).results).toHaveLength(RESULT_LIMIT);
    expect((await get("q=many&limit=-100")).results).toHaveLength(RESULT_LIMIT);
    expect((await get("q=many&limit=0.5")).results).toHaveLength(RESULT_LIMIT);
  });

  it("handles code blocks, blockquotes, wrapped flags, and emoji snippets", async () => {
    const plan = join(dir, ".agent-relay", OLD, "10-plan");
    await writeFile(
      join(plan, "T2.md"),
      [
        "```ts",
        "const first = 1;",
        "const second = 2;",
        "```",
        "AfterFence",
        "",
        "Pass the",
        "--no-verify flag.",
        "",
        "Use the",
        "**close gate** now.",
        "",
        "> quote line",
        "> continues here",
        "",
        "colA | colB",
        "--- | ---",
        "val1 | val2",
      ].join("\n"),
    );
    expect(await files('"1; const second"')).toEqual([]);
    expect(await files('"AfterFence"')).toEqual(["10-plan/T2.md"]);
    expect(await files('"Pass the --no-verify"')).toEqual(["10-plan/T2.md"]);
    expect(await files('"Use the **close"')).toEqual(["10-plan/T2.md"]);
    expect(await files('"quote line continues"')).toEqual(["10-plan/T2.md"]);
    expect(await files('"--- | --- val1"')).toEqual([]);

    await writeFile(join(plan, "T3.md"), `${"⚠️ ".repeat(160)}TARGET_EMOJI is here.\n`);
    const emoji = await find("TARGET_EMOJI");
    expect(emoji.results[0]?.snippet).toContain("TARGET_EMOJI");

    await writeFile(join(plan, "T4.md"), `ROCKET_START ${"🚀".repeat(120)}\n`);
    const rocket = (await find("ROCKET_START")).results[0]?.snippet ?? "";
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(rocket)).toBe(false);
  });

  it("orders same-day runs chronologically for oldest sort and ignores symbol-only word bonus", async () => {
    const earlier = "20260201-1769904001-earlier";
    const later = "20260201-1769904099-later";
    await mkdir(join(dir, ".agent-relay", earlier, "10-plan"), { recursive: true });
    await mkdir(join(dir, ".agent-relay", later, "10-plan"), { recursive: true });
    await writeFile(join(dir, ".agent-relay", earlier, "run.json"), '{"title":"SameDay Earlier"}');
    await writeFile(join(dir, ".agent-relay", later, "run.json"), '{"title":"SameDay Later"}');
    const oldest = await find("SameDay", { sort: "oldest" });
    expect(oldest.results.map((r) => r.name)).toEqual([earlier, later]);

    await writeFile(join(dir, ".agent-relay", earlier, "10-plan", "overview.md"), "foo===bar\n\nalpha\n");
    const sym = await find("=== alpha");
    expect(sym.results[0]?.snippet).toBe("alpha");
  });

  it("falls back to approximate matches for typos and Vietnamese swaps", async () => {
    const typoRun = "20261229-1798514000-typo-target";
    const base = join(dir, ".agent-relay", typoRun);
    await mkdir(join(base, "10-plan"), { recursive: true });
    await mkdir(join(base, "90-distill", "knowledge"), { recursive: true });
    await writeFile(join(base, "run.json"), '{"title":"Config review checklist"}');
    await writeFile(
      join(base, "10-plan", "overview.md"),
      [
        "# Config review checklist",
        "",
        `${"padding ".repeat(35)}Check the review config before release.`,
        "",
        "Cần kiểm tra toàn bộ cấu hình.",
      ].join("\n"),
    );
    await writeFile(
      join(base, "10-plan", "T1.md"),
      "Only review appears in this file. It is dated 20261229.\n",
    );
    await writeFile(
      join(base, "90-distill", "knowledge", "index.json"),
      JSON.stringify({
        items: [{ id: "01", type: "lesson", title: "Review note", file: "lesson_01.md" }],
      }),
    );
    await writeFile(
      join(base, "90-distill", "knowledge", "lesson_01.md"),
      "Always review config changes.\n",
    );
    const idea = join(dir, ".agent-relay", "brainstorms", "20261229-config-review");
    await mkdir(idea, { recursive: true });
    await writeFile(join(idea, "notes.md"), "# Config review notes\n\nDiscuss config review.\n");

    // Exact match stays exact with approximate: false and no words.
    const exact = await find("review");
    expect(exact.approximate).toBe(false);
    expect(exact.results.length).toBeGreaterThan(0);
    expect(exact.results.every((r) => r.words === undefined)).toBe(true);

    // Scope filter with no exact match does not trigger fallback when another scope matched.
    const scopedExact = await find("duong dan", { scope: "review" });
    expect(scopedExact.results).toEqual([]);
    expect(scopedExact.approximate).toBe(false);

    // Swaps and 1-edit typos match review and config, with approximate: true and words.
    for (const q of ["reveiw", "revew", "conifg"]) {
      const res = await find(q);
      expect(res.approximate).toBe(true);
      expect(res.results.length).toBeGreaterThan(0);
      expect(res.results[0]?.scope).toBe("title");
      for (const r of res.results) {
        expect(r.words?.length).toBeGreaterThan(0);
      }
    }

    // Snippet centers around the matched word.
    const longHit = (await find("reveiw")).results.find(
      (r) => r.name === typoRun && r.file === "10-plan/overview.md",
    );
    expect(longHit?.snippet).toContain("review");
    expect(longHit?.words).toContain("review");

    // Knowledge, brainstorm, title counts and scope filter work for approximate results.
    const multi = await find("reveiw");
    expect(multi.counts.title).toBeGreaterThanOrEqual(2);
    expect(multi.counts.knowledge).toBeGreaterThanOrEqual(1);
    expect(multi.counts.notes).toBeGreaterThanOrEqual(1);
    const knowledgeOnly = await find("reveiw", { scope: "knowledge" });
    expect(knowledgeOnly.approximate).toBe(true);
    expect(knowledgeOnly.results.every((r) => r.scope === "knowledge")).toBe(true);
    expect(knowledgeOnly.counts).toEqual(multi.counts);

    // Vietnamese swap: kime tra -> kiểm tra.
    const vn = await find("kime tra");
    expect(vn.approximate).toBe(true);
    expect(vn.results[0]).toMatchObject({ name: typoRun, file: "10-plan/overview.md" });
    expect(vn.results[0]?.words).toEqual(expect.arrayContaining(["kiem", "tra"]));

    // Two-word query requires both words.
    const both = await find("reveiw conifg");
    expect(both.approximate).toBe(true);
    expect(both.results.some((r) => r.file === "10-plan/T1.md")).toBe(false);
    expect(both.results.some((r) => r.file === "10-plan/overview.md")).toBe(true);

    // Quoted phrases, -word, and --flag do not trigger fallback.
    for (const q of ['"reveiw"', "reveiw -plan", "--reveiw"]) {
      const res = await find(q);
      expect(res.results).toEqual([]);
      expect(res.approximate).toBe(false);
    }

    // Words with digits do not match near numbers: one edit, then two swapped digits.
    expect((await find("20261229", { scope: "plan" })).results).toHaveLength(1);
    for (const q of ["20261299", "20262129"]) {
      const digits = await find(q);
      expect(digits.results).toEqual([]);
      expect(digits.approximate).toBe(false);
    }

    // Query with no near word returns no result and approximate: false.
    const none = await find("zzzzqqqq");
    expect(none.results).toEqual([]);
    expect(none.approximate).toBe(false);
  });

  it("shows every corrected word in an approximate snippet", async () => {
    const base = join(dir, ".agent-relay", "20261229-1798514001-snippet-groups");
    await mkdir(join(base, "10-plan"), { recursive: true });
    await writeFile(join(base, "run.json"), '{"title":"Snippet groups"}');
    await writeFile(
      join(base, "10-plan", "overview.md"),
      "The widget, widgets, and widgetry.\n\n## Widget cases\n\nCheck the gadget with a widget.\n",
    );
    const { approximate, results } = await find("gadgte widget");
    expect(approximate).toBe(true);
    expect(results.map((result) => result.snippet)).toEqual(["Check the gadget with a widget."]);
  });

  it("does not swap the letters of a very long word", async () => {
    const swapped = (length: number) => `${"ab".repeat(length / 2 - 1)}ba`;
    const base = join(dir, ".agent-relay", "20261229-1798514002-long-words");
    await mkdir(join(base, "10-plan"), { recursive: true });
    await writeFile(join(base, "run.json"), '{"title":"Long words"}');
    await writeFile(
      join(base, "10-plan", "overview.md"),
      `${"ab".repeat(32)}\n\n${"ab".repeat(33)}c\n`,
    );
    expect((await find(swapped(64))).total).toBe(1);
    expect((await find(`${swapped(66)}c`)).total).toBe(0);
  });
});
