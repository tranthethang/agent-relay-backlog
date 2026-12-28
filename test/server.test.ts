import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { createServer, request, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAppServer, listen } from "../src/server/server.ts";

let dir: string;
let server: Server;
let port: number;

function get(path: string, headers: Record<string, string> = {}, method = "GET") {
  return new Promise<{ status: number; body: string }>((done, fail) => {
    const req = request({ host: "127.0.0.1", port, path, method, headers }, (res) => {
      let body = "";
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => done({ status: res.statusCode ?? 0, body }));
    });
    req.on("error", fail);
    req.end();
  });
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "atry-server-"));
  const web = join(dir, "web");
  await mkdir(web);
  await writeFile(join(web, "index.html"), "<p>app</p>");
  await writeFile(join(web, "app.js"), "1;");
  await writeFile(join(dir, "secret.txt"), "secret");
  await symlink(join(dir, "secret.txt"), join(web, "link.txt"));
  server = createAppServer({ webRoot: web });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  port = (server.address() as { port: number }).port;
});

afterAll(async () => {
  server.close();
  await rm(dir, { recursive: true, force: true });
});

describe("server", () => {
  it("serves files and returns index.html for page paths", async () => {
    expect((await get("/app.js")).body).toBe("1;");
    expect((await get("/")).body).toBe("<p>app</p>");
    expect((await get("/p/my-project")).body).toBe("<p>app</p>");
    expect((await get("/missing.js")).status).toBe(404);
  });

  it("rejects a foreign Host or Origin", async () => {
    expect((await get("/", { host: "evil.example" })).status).toBe(403);
    expect((await get("/", { origin: "http://evil.example" })).status).toBe(403);
    expect((await get("/", { origin: "null" })).status).toBe(403);
    expect((await get("/", { host: `localhost:${port}` })).status).toBe(200);
    expect((await get("/", { origin: `http://127.0.0.1:${port}` })).status).toBe(200);
  });

  it.each([
    "/../secret.txt",
    "/%2e%2e/secret.txt",
    "/..%2fsecret.txt",
    "/%2e%2e%2fsecret.txt",
    "//..%2fsecret.txt",
    "/link.txt",
  ])("does not serve a file outside the web root: %s", async (path) => {
    const res = await get(path);
    expect(res.body).not.toContain("secret");
    expect(res.status).toBe(404);
  });

  it("returns a JSON 404 for an unknown API path", async () => {
    const res = await get("/api/nothing");
    expect(res.status).toBe(404);
    expect(JSON.parse(res.body)).toEqual({ error: "Not found" });
  });
});

describe("listen", () => {
  it("fails when the requested port is in use", async () => {
    await expect(listen(createServer(), port)).rejects.toThrow(`Port ${port} is in use`);
  });
});
