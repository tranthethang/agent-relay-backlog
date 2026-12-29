import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAppServer } from "../src/server/server.ts";

let dir: string;
let server: Server;
let base: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "atry-api-"));
  await mkdir(join(dir, "app", ".agent-relay"), { recursive: true });
  server = createAppServer({ webRoot: dir, registryPath: join(dir, "projects.json") });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/projects`;
});

afterEach(async () => {
  server.close();
  await rm(dir, { recursive: true, force: true });
});

const send = (method: string, url: string, body?: string, type = "application/json") =>
  fetch(url, { method, body, headers: { "content-type": type } });

describe("/api/projects", () => {
  it("adds, lists, edits, and removes", async () => {
    const input = JSON.stringify({ name: "App", path: join(dir, "app") });
    const created = await send("POST", base, input);
    expect(created.status).toBe(201);
    const status = { id: "app", exists: true, hasAgentRelay: true };
    expect(await created.json()).toMatchObject({ project: status });
    expect(await (await fetch(base)).json()).toMatchObject({ projects: [status] });

    const edited = await send("PATCH", `${base}/app`, JSON.stringify({ name: "New" }));
    expect(await edited.json()).toMatchObject({ project: { id: "app", name: "New" } });

    await rm(join(dir, "app"), { recursive: true });
    expect(await (await fetch(base)).json()).toMatchObject({
      projects: [{ exists: false, hasAgentRelay: false }],
    });

    expect((await send("DELETE", `${base}/app`)).status).toBe(204);
    expect(await (await fetch(base)).json()).toEqual({ projects: [] });
  });

  it("rejects bad requests", async () => {
    expect((await send("POST", base, "{}", "text/plain")).status).toBe(415);
    expect((await send("POST", base, "{")).status).toBe(400);
    expect((await send("POST", base, "[]")).status).toBe(400);
    expect((await send("POST", base, " ".repeat(70_000))).status).toBe(413);
    expect((await send("DELETE", `${base}/none`)).status).toBe(404);
    expect((await send("DELETE", base)).status).toBe(405);
    const relative = await send("POST", base, JSON.stringify({ name: "x", path: "a" }));
    expect(await relative.json()).toEqual({ error: "Path must be absolute: a" });
  });

  it("names a broken registry file", async () => {
    await writeFile(join(dir, "projects.json"), "{");
    const res = await fetch(base);
    expect(res.status).toBe(500);
    expect(((await res.json()) as { error: string }).error).toContain("projects.json");
  });
});
