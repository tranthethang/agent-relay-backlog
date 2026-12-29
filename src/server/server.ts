import { readFile, realpath, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { handleProjects } from "./projects-api.ts";
import { defaultRegistryPath, Registry } from "./registry.ts";
import { handleRuns } from "./runs-api.ts";
import { handleSearch } from "./search.ts";
import { handleEvents, WatchHub } from "./watch.ts";

export const HOST = "127.0.0.1";
export const DEFAULT_PORT = 4747;
export const PORT_ATTEMPTS = 20;

const ALLOWED_HOSTS = new Set(["127.0.0.1", "localhost"]);

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

export interface ServerOptions {
  /** Directory with the built web app. */
  webRoot: string;
  /** Project list file. Default: ~/.agent-relay/projects.json. */
  registryPath?: string;
}

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body));
}

function isLocalRequest(req: IncomingMessage): boolean {
  const host = req.headers.host;
  if (!host) return false;
  const match = /^([^:]+)(?::\d+)?$/.exec(host);
  if (!match || !ALLOWED_HOSTS.has(match[1]!.toLowerCase())) return false;
  const origin = req.headers.origin;
  return origin === undefined || origin === `http://${host}`;
}

async function readInside(root: string, path: string): Promise<Buffer | undefined> {
  try {
    const realRoot = await realpath(root);
    const real = await realpath(path);
    if (!real.startsWith(realRoot + sep)) return undefined;
    if (!(await stat(real)).isFile()) return undefined;
    return await readFile(real);
  } catch {
    return undefined;
  }
}

async function serveStatic(webRoot: string, pathname: string, res: ServerResponse): Promise<void> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    sendJson(res, 400, { error: "Bad path" });
    return;
  }
  const root = resolve(webRoot);
  // A path without an extension is a page of the web app.
  const file = extname(decoded) === "" ? join(root, "index.html") : join(root, decoded);
  const body = decoded.includes("\0") ? undefined : await readInside(root, file);
  if (!body) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }
  res.writeHead(200, {
    "content-type": TYPES[extname(file)] ?? "application/octet-stream",
    "x-content-type-options": "nosniff",
  });
  res.end(body);
}

export function createAppServer(options: ServerOptions): Server {
  const registry = new Registry(options.registryPath ?? defaultRegistryPath());
  const hub = new WatchHub();
  const server = createServer((req, res) => {
    const handle = async (): Promise<void> => {
      if (!isLocalRequest(req)) {
        sendJson(res, 403, { error: "Forbidden" });
        return;
      }
      // Join by hand so that a path such as "//x" is not read as a host.
      const { pathname, searchParams } = new URL(`http://${HOST}${req.url?.startsWith("/") ? req.url : "/"}`);
      if (pathname === "/api" || pathname.startsWith("/api/")) {
        if (await handleProjects(registry, req, res, pathname)) return;
        if (await handleEvents(registry, hub, req, res, pathname)) return;
        const method = req.method ?? "GET";
        const result =
          (await handleRuns(registry, method, pathname)) ??
          (await handleSearch(registry, method, pathname, searchParams));
        if (result) sendJson(res, result.status, result.body);
        else sendJson(res, 404, { error: "Not found" });
        return;
      }
      if (req.method !== "GET" && req.method !== "HEAD") {
        sendJson(res, 405, { error: "Method not allowed" });
        return;
      }
      await serveStatic(options.webRoot, pathname, res);
    };
    handle().catch((error: unknown) => {
      console.error(error);
      if (res.headersSent) res.end();
      else sendJson(res, 500, { error: "Internal error" });
    });
  });
  server.on("close", () => hub.close());
  return server;
}

function listenOnce(server: Server, port: number): Promise<void> {
  return new Promise((done, fail) => {
    const onError = (error: Error): void => {
      server.off("listening", onListening);
      fail(error);
    };
    const onListening = (): void => {
      server.off("error", onError);
      done();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, HOST);
  });
}

/**
 * Listen on the given port, or fail. Without a port, try the default port and the next ones.
 * Returns the port in use.
 */
export async function listen(server: Server, port?: number): Promise<number> {
  const first = port ?? DEFAULT_PORT;
  const last = port ?? DEFAULT_PORT + PORT_ATTEMPTS - 1;
  for (let candidate = first; candidate <= last; candidate++) {
    try {
      await listenOnce(server, candidate);
      return candidate;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
    }
  }
  throw new Error(
    port === undefined ? `Ports ${first} to ${last} are all in use` : `Port ${port} is in use`,
  );
}
