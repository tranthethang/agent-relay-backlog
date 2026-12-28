import { stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import type { Project, ProjectStatus } from "../shared/types.ts";
import { RegistryError, type ProjectInput, type Registry } from "./registry.ts";

const BODY_LIMIT = 64 * 1024;

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

async function withStatus(project: Project): Promise<ProjectStatus> {
  const { id, name, path } = project;
  return {
    id,
    name,
    path,
    exists: await isDirectory(path),
    hasAgentRelay: await isDirectory(join(path, ".agent-relay")),
  };
}

async function readJson(req: IncomingMessage): Promise<ProjectInput> {
  const type = req.headers["content-type"]?.split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") {
    throw new RegistryError(415, "Content-Type must be application/json");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  // Read the whole body even when it is too large, so the client gets the response.
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size <= BODY_LIMIT) chunks.push(chunk);
  }
  if (size > BODY_LIMIT) throw new RegistryError(413, "Request body is too large");
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new RegistryError(400, "Request body is not valid JSON");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new RegistryError(400, "Request body must be a JSON object");
  }
  return body as ProjectInput;
}

/**
 * Serve /api/projects and /api/projects/<id>.
 * Returns false when the path is not one of these.
 */
export async function handleProjects(
  registry: Registry,
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
): Promise<boolean> {
  const match = /^\/api\/projects(?:\/([a-z0-9-]+))?$/.exec(pathname);
  if (!match) return false;
  const id = match[1];
  const send = (status: number, body?: unknown): void => {
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  };
  try {
    if (id === undefined && req.method === "GET") {
      send(200, { projects: await Promise.all((await registry.list()).map(withStatus)) });
    } else if (id === undefined && req.method === "POST") {
      send(201, { project: await withStatus(await registry.add(await readJson(req))) });
    } else if (id !== undefined && req.method === "PATCH") {
      send(200, { project: await withStatus(await registry.update(id, await readJson(req))) });
    } else if (id !== undefined && req.method === "DELETE") {
      await registry.remove(id);
      send(204);
    } else {
      send(405, { error: "Method not allowed" });
    }
  } catch (error) {
    if (!(error instanceof RegistryError)) throw error;
    send(error.status, { error: error.message });
  }
  return true;
}
