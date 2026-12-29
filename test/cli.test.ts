import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const CLI = fileURLToPath(new URL("../dist/cli.js", import.meta.url));

let dir: string;
let marker: string;
let env: NodeJS.ProcessEnv;
const children: ChildProcess[] = [];
const blockers: Server[] = [];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "atry-cli-"));
  marker = join(dir, "opened");
  // Fake openers record that the CLI tried to open a browser.
  for (const name of ["open", "xdg-open"]) {
    await writeFile(join(dir, name), `#!/bin/sh\necho "$1" > "${marker}"\n`);
    await chmod(join(dir, name), 0o755);
  }
  env = { ...process.env, HOME: dir, PATH: `${dir}${delimiter}${process.env.PATH}` };
});

afterEach(async () => {
  for (const child of children.splice(0)) child.kill();
  for (const server of blockers.splice(0)) server.close();
  await rm(dir, { recursive: true, force: true });
});

function start(args: string[]): Promise<string> {
  const child = spawn(process.execPath, [CLI, ...args], { env });
  children.push(child);
  return new Promise((done, fail) => {
    child.stdout.on("data", (chunk) => {
      const url = /http:\/\/\S+/.exec(String(chunk))?.[0];
      if (url) done(url);
    });
    child.on("exit", (code) => fail(new Error(`exit ${code}`)));
  });
}

/** Occupy a port. A port that is already busy stays busy. */
function occupy(port: number): Promise<number> {
  const server = createServer();
  return new Promise((done) => {
    server.once("error", () => done(port));
    server.listen(port, "127.0.0.1", () => {
      blockers.push(server);
      done((server.address() as { port: number }).port);
    });
  });
}

const run = (args: string[]) => spawnSync(process.execPath, [CLI, ...args], { env, encoding: "utf8" });

describe("atry-backlog", () => {
  it("takes a later port when the default port is in use", async () => {
    await occupy(4747);
    const url = new URL(await start(["--no-open"]));
    expect(Number(url.port)).toBeGreaterThan(4747);
    expect((await fetch(new URL("/api/x", url))).status).toBe(404);
  });

  it("fails and names the port when --port is in use", async () => {
    const port = await occupy(0);
    const result = run(["--port", String(port), "--no-open"]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(String(port));
  });

  it.each(["0", "65536", "1.5", "abc", ""])("rejects --port %j", (value) => {
    const result = run([`--port=${value}`, "--no-open"]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("--port must be an integer");
  });

  it.skipIf(process.platform === "win32")("opens the browser unless --no-open is set", async () => {
    await start(["--no-open"]);
    await new Promise((done) => setTimeout(done, 500));
    expect(existsSync(marker)).toBe(false);
    await start([]);
    await expect.poll(() => existsSync(marker)).toBe(true);
  });

  it("prints help and version", () => {
    const help = run(["--help"]);
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("--no-open");
    expect(help.stdout).toContain("service");
    expect(run(["--version"]).stdout.trim()).toBe("0.0.0");
  });

  it("prints service help and exits 0", () => {
    const result = run(["service", "--help"]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("atry-backlog service <action>");
    expect(result.stdout).toContain("install");
    expect(result.stdout).toContain("uninstall");
    expect(result.stdout).toContain("status");
  });

  it("rejects unknown commands and invalid service actions", () => {
    const unknownCmd = run(["bogus"]);
    expect(unknownCmd.status).not.toBe(0);
    expect(unknownCmd.stderr).toContain('Unknown command "bogus"');

    const missingAction = run(["service"]);
    expect(missingAction.status).not.toBe(0);
    expect(missingAction.stderr).toContain("missing service action");

    const unknownAction = run(["service", "bogus"]);
    expect(unknownAction.status).not.toBe(0);
    expect(unknownAction.stderr).toContain('unknown service action "bogus"');
  });

  it("rejects invalid --port on service install", () => {
    const result = run(["service", "install", "--port", "99999"]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("--port must be an integer");
  });

  it.skipIf(process.platform === "win32")("rejects service install when run from an _npx cache path", async () => {
    const npxDir = join(dir, "_npx", "cache");
    await mkdir(npxDir, { recursive: true });
    const npxCli = join(npxDir, "cli.mjs");
    await copyFile(CLI, npxCli);
    const result = spawnSync(process.execPath, [npxCli, "service", "install"], { env, encoding: "utf8" });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("npm install -g @tranthethang/agent-relay-backlog");
  });

  it.skipIf(process.platform === "win32")("exits cleanly on SIGTERM with an open SSE stream", async () => {
    const project = join(dir, "proj");
    await mkdir(join(project, ".agent-relay"), { recursive: true });
    const child = spawn(process.execPath, [CLI, "--no-open"], { env });
    children.push(child);
    const url = await new Promise<string>((done, fail) => {
      child.stdout.on("data", (chunk) => {
        const match = /http:\/\/\S+/.exec(String(chunk))?.[0];
        if (match) done(match);
      });
      child.on("exit", (code) => fail(new Error(`exit ${code}`)));
    });

    const add = await fetch(new URL("/api/projects", url), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "p", path: project }),
    });
    expect(add.status).toBe(201);

    const abort = new AbortController();
    const sse = await fetch(new URL("/api/projects/p/events", url), { signal: abort.signal });
    expect(sse.status).toBe(200);
    const reader = sse.body!.getReader();
    await reader.read();

    const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((done) => {
      child.once("exit", (code, signal) => done({ code, signal }));
    });
    const started = Date.now();
    child.kill("SIGTERM");
    const result = await exited;
    expect(Date.now() - started).toBeLessThan(2000);
    expect(result).toEqual({ code: 0, signal: null });
    abort.abort();
  });
});
