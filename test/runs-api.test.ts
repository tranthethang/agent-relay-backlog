import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink } from "node:fs/promises";
import { request, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAppServer } from "../src/server/server.ts";

const FIXTURES = fileURLToPath(new URL("./fixtures/agent-relay", import.meta.url));

let dir: string;
let server: Server;
let port: number;

/** Send the path as it is. fetch would normalize "..". */
function get(path: string): Promise<{ status: number; body: any }> {
  return new Promise((done, fail) => {
    request({ host: "127.0.0.1", port, path: `/api/projects/demo${path}` }, (res) => {
      let body = "";
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => done({ status: res.statusCode ?? 0, body: JSON.parse(body) }));
    })
      .on("error", fail)
      .end();
  });
}

async function snapshot(): Promise<string[]> {
  const names = (await readdir(FIXTURES, { recursive: true })).sort();
  return Promise.all(
    names.map(async (name) => {
      const info = await stat(join(FIXTURES, name));
      const content = info.isFile() ? await readFile(join(FIXTURES, name), "base64") : "";
      return `${name} ${info.mtimeMs} ${content}`;
    }),
  );
}

let before: string[];

beforeAll(async () => {
  before = await snapshot();
  dir = await mkdtemp(join(tmpdir(), "atry-runs-"));
  await mkdir(join(dir, "demo"));
  await symlink(FIXTURES, join(dir, "demo", ".agent-relay"));
  server = createAppServer({ webRoot: dir, registryPath: join(dir, "projects.json") });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  port = (server.address() as { port: number }).port;
  await fetch(`http://127.0.0.1:${port}/api/projects`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Demo", path: join(dir, "demo") }),
  });
});

afterAll(async () => {
  // Every request above must leave the fixtures as they were.
  expect(await snapshot()).toEqual(before);
  server.close();
  await rm(dir, { recursive: true, force: true });
});

describe("runs API", () => {
  it("lists runs newest first, with a broken one", async () => {
    const { body } = await get("/runs");
    expect(body.runs.map((run: { title: string }) => run.title)).toEqual([
      "Add search",
      "Plan only",
      "broken-run",
    ]);
    expect(body.runs[0]).toMatchObject({
      lifecycle: "closed",
      stage: "cross-review",
      tasks: [{ id: "T1", status: "done" }],
      problems: [],
    });
    expect(body.runs[2].problems[0].file).toBe("20251231-1767139200-broken-run/run.json");
  });

  it("returns a run with its plan, reports, and reviews", async () => {
    const { body } = await get("/runs/20260102-1767312000-add-search");
    expect(body.run.planTasks).toMatchObject([
      { id: "T1", title: "Build search", status: "done", report: "# T1 report\n" },
    ]);
    expect(body.run.reviews).toMatchObject([
      { kind: "self", round: "01", findings: [{ id: "F1", line: 3 }] },
    ]);
  });

  it("returns the timing of a run", async () => {
    const { body } = await get("/runs/20260102-1767312000-add-search");
    expect(body.run.timing).toMatchObject({
      stageTime: 540_000,
      first: "2026-01-02T00:00:00.000Z",
      last: "2026-01-02T00:10:00.000Z",
      tasks: [{ id: "T1", total: 120_000, extra: [] }],
    });
  });

  it("returns a plan-only run with empty reports and reviews", async () => {
    const { body } = await get("/runs/20260101-1767225600-plan-only");
    expect(body.run).toMatchObject({ planTasks: [], reviews: [], problems: [] });
  });

  it("returns brainstorms", async () => {
    expect((await get("/brainstorms")).body.brainstorms).toMatchObject([
      { name: "20260101-search-ideas", title: "Search ideas" },
    ]);
    const { body } = await get("/brainstorms/20260101-search-ideas");
    expect(body.brainstorm.open).toMatchObject([{ q: "Which index?", a: "None" }]);
  });

  it.each(["/runs/..", "/runs/%2e%2e", "/runs/..%2fx", "/runs/a/b", "/brainstorms/..%2f.."])(
    "returns 404 for %s",
    async (path) => {
      expect((await get(path)).status).toBe(404);
    },
  );
});
