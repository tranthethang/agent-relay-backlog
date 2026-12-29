import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAppServer } from "../src/server/server.ts";
import { WatchHub } from "../src/server/watch.ts";

let dir: string;
let project: string;
let data: string;
let hub: WatchHub;
let server: Server;
let url: string;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "atry-watch-"));
  project = join(dir, "project");
  data = join(project, ".agent-relay");
  await mkdir(project);
  hub = new WatchHub(100);
  server = createServer((_req, res) => void hub.add(project, res));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  server.close();
  await rm(dir, { recursive: true, force: true });
});

async function connect(target = url) {
  const abort = new AbortController();
  const res = await fetch(target, { signal: abort.signal });
  const state = { events: 0, ended: false, status: res.status, close: () => abort.abort() };
  void (async () => {
    const decoder = new TextDecoder();
    try {
      for await (const chunk of res.body!) {
        state.events += decoder.decode(chunk).split("event: changed").length - 1;
      }
      state.ended = true;
    } catch {
      // The test closed the stream.
    }
  })();
  return state;
}

describe("WatchHub", () => {
  it("sends one event for several writes in a short time", async () => {
    await mkdir(data);
    const client = await connect();
    await sleep(300);
    client.events = 0;
    for (const name of ["a", "b", "c"]) await writeFile(join(data, name), name);
    await expect.poll(() => client.events).toBe(1);
    await sleep(300);
    expect(client.events).toBe(1);
  });

  it("sees a file that is replaced more than once", async () => {
    await mkdir(join(data, "run"), { recursive: true });
    await writeFile(join(data, "run", "run.json"), "0");
    const client = await connect();
    await sleep(300);
    for (const value of ["1", "2", "3"]) {
      client.events = 0;
      await writeFile(join(data, "run", "run.json.tmp"), value);
      await rename(join(data, "run", "run.json.tmp"), join(data, "run", "run.json"));
      await expect.poll(() => client.events).toBeGreaterThan(0);
      await sleep(200);
    }
  });

  it("sees a file in a new directory", async () => {
    await mkdir(data);
    const client = await connect();
    await sleep(300);
    await mkdir(join(data, "run", "10-plan"), { recursive: true });
    await sleep(300);
    client.events = 0;
    await writeFile(join(data, "run", "10-plan", "T1.md"), "x");
    await expect.poll(() => client.events).toBeGreaterThan(0);
  });

  it("sends an event when .agent-relay appears and when it goes", async () => {
    const client = await connect();
    await sleep(200);
    expect(client.events).toBe(0);
    await mkdir(data);
    await expect.poll(() => client.events).toBeGreaterThan(0);
    await sleep(300);
    client.events = 0;
    await rm(data, { recursive: true });
    await expect.poll(() => client.events).toBeGreaterThan(0);
  });

  it("closes the watcher and timers after the last client", async () => {
    await mkdir(data);
    const open = () =>
      process.getActiveResourcesInfo().filter((name) => /FSEvent|FSWatch|StatWatch/i.test(name))
        .length;
    const before = open();
    const first = await connect();
    const second = await connect();
    await expect.poll(() => hub.size).toBe(1);
    first.close();
    await sleep(100);
    expect(hub.size).toBe(1);
    second.close();
    await expect.poll(() => hub.size).toBe(0);
    await expect.poll(open).toBe(before);
  });

  it("does not keep a client that left before it was added", async () => {
    const late = createServer((_req, res) => {
      res.on("close", () => void hub.add(project, res));
    });
    await new Promise<void>((done) => late.listen(0, "127.0.0.1", done));
    const abort = new AbortController();
    const target = `http://127.0.0.1:${(late.address() as { port: number }).port}`;
    const pending = fetch(target, { signal: abort.signal }).catch(() => {});
    const added = new Promise((done) => late.once("request", (_req, res) => res.on("close", done)));
    await new Promise((done) => late.once("request", done));
    abort.abort();
    await Promise.all([pending, added]);
    await sleep(50);
    expect(hub.size).toBe(0);
    late.close();
  });

  it("ends the stream when the project directory is deleted", async () => {
    await mkdir(data);
    const client = await connect();
    await sleep(200);
    await rm(project, { recursive: true });
    await expect.poll(() => client.ended).toBe(true);
    await expect.poll(() => hub.size).toBe(0);
  });

  it("closes all clients, watchers, and timers on hub.close()", async () => {
    await mkdir(data);
    const open = () =>
      process.getActiveResourcesInfo().filter((name) => /FSEvent|FSWatch|StatWatch/i.test(name))
        .length;
    const before = open();
    const first = await connect();
    const second = await connect();
    await expect.poll(() => hub.size).toBe(1);
    hub.close();
    expect(hub.size).toBe(0);
    await expect.poll(() => first.ended).toBe(true);
    await expect.poll(() => second.ended).toBe(true);
    await expect.poll(open).toBe(before);
  });
});

describe("/api/projects/<id>/events", () => {
  it("streams events for a registered project, and 404 otherwise", async () => {
    const app = createAppServer({ webRoot: dir, registryPath: join(dir, "projects.json") });
    await new Promise<void>((done) => app.listen(0, "127.0.0.1", done));
    const base = `http://127.0.0.1:${(app.address() as { port: number }).port}/api/projects`;
    await fetch(base, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "p", path: project }),
    });
    const client = await connect(`${base}/p/events`);
    expect(client.status).toBe(200);
    await mkdir(data);
    await expect.poll(() => client.events, { timeout: 3000 }).toBeGreaterThan(0);
    client.close();
    expect((await fetch(`${base}/none/events`)).status).toBe(404);
    await rm(project, { recursive: true });
    expect((await fetch(`${base}/p/events`)).status).toBe(404);
    app.closeAllConnections();
    app.close();
  });
});
