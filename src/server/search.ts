import type { Problem, SearchResponse, SearchResult } from "../shared/types.ts";
import { ProjectReader } from "./reader.ts";
import { RegistryError, type Registry } from "./registry.ts";
import type { ApiResult } from "./runs-api.ts";

export const RESULT_LIMIT = 50;
const SNIPPET_LENGTH = 160;
const RUN_FOLDERS = ["10-plan", "20-implement", "30-self-review", "40-cross-review"];

/** Lower case without Vietnamese marks. Decomposition does not turn đ into d. */
export function fold(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/đ/g, "d");
}

/** The part of the first matching line around the match. */
function snippet(content: string, words: string[]): string {
  for (const line of content.normalize("NFC").split("\n")) {
    const folded = fold(line);
    const at = words.map((word) => folded.indexOf(word)).find((index) => index >= 0);
    if (at === undefined) continue;
    const start = Math.max(0, at - SNIPPET_LENGTH / 4);
    const part = line.slice(start, start + SNIPPET_LENGTH).trim();
    return `${start > 0 ? "…" : ""}${part}${line.length > start + SNIPPET_LENGTH ? "…" : ""}`;
  }
  return "";
}

export async function search(reader: ProjectReader, query: string): Promise<SearchResponse> {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const results: SearchResult[] = [];
  if (words.length === 0) return { results, truncated: false };
  const matches = (value: string): boolean => {
    const folded = fold(value);
    return words.every((word) => folded.includes(word));
  };
  const problems: Problem[] = [];
  const full = (): boolean => results.length > RESULT_LIMIT;

  async function searchFiles(
    base: Omit<SearchResult, "file" | "snippet">,
    root: string,
    folder: string,
  ): Promise<void> {
    const path = folder ? `${root}/${folder}` : root;
    for (const file of await reader.list(path, problems)) {
      if (full()) return;
      if (!file.endsWith(".md")) continue;
      const content = await reader.readText(`${path}/${file}`, problems);
      if (!matches(content)) continue;
      const relative = folder ? `${folder}/${file}` : file;
      results.push({ ...base, file: relative, snippet: snippet(content, words) });
    }
  }

  for (const run of (await reader.runs()).runs) {
    if (full()) break;
    const base = { kind: "run", name: run.name, title: run.title } as const;
    if (matches(`${run.title} ${run.slug}`)) results.push({ ...base, file: "", snippet: run.title });
    for (const folder of RUN_FOLDERS) await searchFiles(base, run.name, folder);
  }
  for (const item of (await reader.brainstorms()).brainstorms) {
    if (full()) break;
    const base = { kind: "brainstorm", name: item.name, title: item.title } as const;
    if (matches(`${item.title} ${item.slug}`)) {
      results.push({ ...base, file: "", snippet: item.title });
    }
    await searchFiles(base, `brainstorms/${item.name}`, "");
  }
  return { results: results.slice(0, RESULT_LIMIT), truncated: results.length > RESULT_LIMIT };
}

/** Serve GET /api/projects/<id>/search. Returns undefined for another path. */
export async function handleSearch(
  registry: Registry,
  method: string,
  pathname: string,
  query: string,
): Promise<ApiResult | undefined> {
  const id = /^\/api\/projects\/([a-z0-9-]+)\/search$/.exec(pathname)?.[1];
  if (id === undefined) return undefined;
  if (method !== "GET" && method !== "HEAD") {
    return { status: 405, body: { error: "Method not allowed" } };
  }
  try {
    const reader = new ProjectReader((await registry.get(id)).path);
    return { status: 200, body: await search(reader, query) };
  } catch (error) {
    if (!(error instanceof RegistryError)) throw error;
    return { status: error.status, body: { error: error.message } };
  }
}
