import { ProjectReader } from "./reader.ts";
import { RegistryError, type Registry } from "./registry.ts";
import { readStats } from "./stats.ts";

export interface ApiResult {
  status: number;
  body: unknown;
}

const notFound: ApiResult = { status: 404, body: { error: "Not found" } };

/**
 * Serve runs, brainstorms, and stats under /api/projects/<id>.
 * Returns undefined when the path is not one of these.
 */
export async function handleRuns(
  registry: Registry,
  method: string,
  pathname: string,
): Promise<ApiResult | undefined> {
  const match = /^\/api\/projects\/([a-z0-9-]+)\/(runs|brainstorms|stats)(?:\/([^/]+))?$/.exec(pathname);
  if (!match) return undefined;
  const [, id = "", kind, name] = match;
  if (method !== "GET" && method !== "HEAD") {
    return { status: 405, body: { error: "Method not allowed" } };
  }
  try {
    const reader = new ProjectReader((await registry.get(id)).path);
    if (kind === "stats") {
      return name === undefined ? { status: 200, body: await readStats(reader) } : notFound;
    }
    if (name === undefined) {
      return { status: 200, body: await (kind === "runs" ? reader.runs() : reader.brainstorms()) };
    }
    if (kind === "runs") {
      const run = await reader.run(name);
      return run ? { status: 200, body: { run } } : notFound;
    }
    const brainstorm = await reader.brainstorm(name);
    return brainstorm ? { status: 200, body: { brainstorm } } : notFound;
  } catch (error) {
    if (!(error instanceof RegistryError)) throw error;
    return { status: error.status, body: { error: error.message } };
  }
}
