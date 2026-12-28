import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ProjectReader } from "../src/server/reader.ts";
import { RESULT_LIMIT, search } from "../src/server/search.ts";
import { createAppServer } from "../src/server/server.ts";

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

const find = (query: string) => search(new ProjectReader(dir), query);

describe("search", () => {
  it("ignores case and Vietnamese marks", async () => {
    const { results } = await find("do thi");
    expect(results).toEqual([
      {
        kind: "run",
        name: RUN,
        title: "Đường dẫn",
        file: "10-plan/overview.md",
        snippet: "Vẽ Đồ Thị phụ thuộc.",
      },
      {
        kind: "brainstorm",
        name: "20260101-ideas",
        title: "Ideas",
        file: "notes.md",
        snippet: "thử đồ thị",
      },
    ]);
  });

  it("matches titles and slugs, and needs every word", async () => {
    expect((await find("duong dan")).results[0]).toMatchObject({ name: RUN, file: "" });
    expect((await find("graph view")).results).toHaveLength(1);
    expect((await find("do thi missing")).results).toEqual([]);
  });

  it.each(["", "   "])("returns nothing for %j", async (query) => {
    expect(await find(query)).toEqual({ results: [], truncated: false });
  });

  it("limits the number of results", async () => {
    const reports = join(dir, ".agent-relay", RUN, "20-implement");
    await mkdir(reports);
    for (let n = 0; n <= RESULT_LIMIT; n++) await writeFile(join(reports, `T${n}.md`), "many");
    const found = await find("many");
    expect(found.results).toHaveLength(RESULT_LIMIT);
    expect(found.truncated).toBe(true);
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
  });
});
