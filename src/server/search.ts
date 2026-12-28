import { fold, holds, matchesItem, parseQuery, type Query } from "../shared/query.ts";
import {
  SEARCH_SCOPES,
  SEARCH_SORTS,
  type BrainstormDetail,
  type OpenQuestion,
  type RunDetail,
  type SearchResponse,
  type SearchResult,
  type SearchScope,
  type SearchSort,
} from "../shared/types.ts";
import { ProjectReader } from "./reader.ts";
import { RegistryError, type Registry } from "./registry.ts";
import type { ApiResult } from "./runs-api.ts";

export const RESULT_LIMIT = 50;
const MAX_LIMIT = 500;
const SNIPPET_LENGTH = 200;
/** Runs to read at the same time. More would hold too many files open. */
const PARALLEL = 16;

/** A searchable section of a page. Each passage is one paragraph, list item, or JSON value. */
interface Section {
  scope: SearchScope;
  file: string;
  passages: string[];
}

export interface SearchOptions {
  scope?: SearchScope;
  sort?: SearchSort;
  limit?: number;
}

type Scored = SearchResult & { score: number };

const HEADING = /^\s{0,3}#{1,6}\s/;
const BLOCK_START = /^\s*(?:[-*+]|\d+\.|\||```)/;

/** Join the lines of each paragraph, so that a phrase matches across a line break. */
function passages(markdown: string): string[] {
  const found: string[] = [];
  let open = false;
  for (const line of markdown.normalize("NFC").split("\n")) {
    const text = line.replace(/\s+/g, " ").trim();
    const heading = HEADING.test(line);
    if (open && text && !heading && !BLOCK_START.test(line)) found[found.length - 1] += ` ${text}`;
    else if (text) found.push(text);
    open = text !== "" && !heading;
  }
  return found;
}

const values = (...parts: string[]): string[] =>
  parts.map((part) => part.normalize("NFC").replace(/\s+/g, " ").trim()).filter(Boolean);

const questions = (open: OpenQuestion[]): string[] =>
  open.flatMap((item) => values(item.q, item.a, item.b, item.need));

function runSections(run: RunDetail): Section[] {
  return [
    { scope: "plan", file: "10-plan/overview.md", passages: passages(run.overview) },
    ...run.planTasks.flatMap((task): Section[] => [
      {
        scope: "plan",
        file: `10-plan/${task.id}.md`,
        passages: [...values(task.title), ...passages(task.plan), ...values(...task.files)],
      },
      { scope: "report", file: `20-implement/${task.id}.md`, passages: passages(task.report) },
    ]),
    ...run.reviews.map(
      (review): Section => ({
        scope: "review",
        file: `${review.kind === "self" ? "30-self-review" : "40-cross-review"}/${review.round}.md`,
        passages: [
          ...review.findings.flatMap((item) => values(item.evidence, item.file)),
          ...review.unverified.flatMap((item) => values(item.claim, item.evidence)),
          ...questions(review.open),
          ...passages(review.markdown),
        ],
      }),
    ),
  ];
}

const brainstormSections = (item: BrainstormDetail): Section[] => [
  { scope: "notes", file: "notes.md", passages: passages(item.notes) },
  { scope: "notes", file: "open.json", passages: questions(item.open) },
];

/** The part of a passage around its first match. */
function snippet(passage: string, terms: string[]): string {
  const folded = fold(passage);
  const at = Math.min(...terms.map((term) => folded.indexOf(term)).filter((index) => index >= 0));
  let start = Math.max(0, at - SNIPPET_LENGTH / 4);
  // Start at a word.
  if (start > 0) start = Math.min(at, passage.indexOf(" ", start) + 1 || at);
  const part = passage.slice(start, start + SNIPPET_LENGTH).trim();
  return `${start > 0 ? "…" : ""}${part}${passage.length > start + SNIPPET_LENGTH ? "…" : ""}`;
}

const startsWord = (folded: string, term: string): boolean =>
  ` ${folded}`.replace(/[^\p{L}\p{N}]/gu, " ").includes(` ${term.replace(/[^\p{L}\p{N}]/gu, " ").trim()}`);

/**
 * The best passage of a section, or undefined when the section does not match.
 * Terms that are close together count more than terms spread over the file. A heading and the start
 * of a word also count.
 */
function best(section: Section, query: Query): { score: number; snippet: string } | undefined {
  const folded = section.passages.map(fold);
  if (!holds(folded.join("\n"), query)) return undefined;
  let top = 0;
  let score = -1;
  folded.forEach((passage, index) => {
    const found = query.terms.filter((term) => passage.includes(term));
    if (found.length === 0) return;
    const value =
      found.length / query.terms.length +
      (found.length === query.terms.length ? 1 : 0) +
      (HEADING.test(section.passages[index]!) ? 0.5 : 0) +
      (found.every((term) => startsWord(passage, term)) ? 0.25 : 0);
    if (value <= score) return;
    score = value;
    top = index;
  });
  return { score, snippet: snippet(section.passages[top]!, query.terms) };
}

function searchItem(
  kind: SearchResult["kind"],
  item: RunDetail | BrainstormDetail,
  sections: Section[],
  text: string,
  query: Query,
): Scored[] {
  const base = { kind, name: item.name, title: item.title };
  const results: Scored[] = [];
  // A title says what the whole run is about, so it comes before any file.
  if (matchesItem(item, text)) {
    results.push({ ...base, scope: "title", file: "", snippet: item.title, score: 10 });
  }
  const title = fold(item.title);
  for (const section of sections) {
    // A heading that only repeats the title is not another match.
    const own = section.passages.filter((passage) => fold(passage.replace(HEADING, "").trim()) !== title);
    const match = best({ ...section, passages: own }, query);
    if (match) results.push({ ...base, scope: section.scope, file: section.file, ...match });
  }
  return results;
}

/** Map a list with a few calls at a time. The results keep the order of the list. */
async function mapSome<T, R>(items: T[], map: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const work = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await map(items[index]!);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, work));
  return results;
}

export async function search(
  reader: ProjectReader,
  text: string,
  { scope, sort = "best", limit = RESULT_LIMIT }: SearchOptions = {},
): Promise<SearchResponse> {
  const counts = Object.fromEntries(SEARCH_SCOPES.map((key) => [key, 0])) as Record<SearchScope, number>;
  const query = parseQuery(text);
  if (query.terms.length === 0) return { results: [], total: 0, counts };

  const [{ runs }, { brainstorms }] = await Promise.all([reader.runs(), reader.brainstorms()]);
  const inRuns = await mapSome(runs, async ({ name }) => {
    const run = await reader.run(name);
    return run ? searchItem("run", run, runSections(run), text, query) : [];
  });
  const inBrainstorms = await mapSome(brainstorms, async ({ name }) => {
    const item = await reader.brainstorm(name);
    return item ? searchItem("brainstorm", item, brainstormSections(item), text, query) : [];
  });
  const all = [...inRuns, ...inBrainstorms].flat();
  // The counts are for every scope, so that the page can show what each filter gives.
  for (const result of all) counts[result.scope]++;
  const found = scope ? all.filter((result) => result.scope === scope) : all;
  // Both kinds of names start with the date. The sort is stable, so equal results stay in file order.
  const age = (a: Scored, b: Scored) => a.name.slice(0, 8).localeCompare(b.name.slice(0, 8));
  if (sort === "oldest") found.sort(age);
  else if (sort === "newest") found.sort((a, b) => age(b, a));
  else found.sort((a, b) => b.score - a.score || age(b, a));
  return {
    results: found.slice(0, limit).map(({ score: _score, ...result }) => result),
    total: found.length,
    counts,
  };
}

const oneOf = <T extends string>(options: readonly T[], value: string | null): T | undefined =>
  options.find((option) => option === value);

/** Serve GET /api/projects/<id>/search. Returns undefined for another path. */
export async function handleSearch(
  registry: Registry,
  method: string,
  pathname: string,
  params: URLSearchParams,
): Promise<ApiResult | undefined> {
  const id = /^\/api\/projects\/([a-z0-9-]+)\/search$/.exec(pathname)?.[1];
  if (id === undefined) return undefined;
  if (method !== "GET" && method !== "HEAD") {
    return { status: 405, body: { error: "Method not allowed" } };
  }
  try {
    const reader = new ProjectReader((await registry.get(id)).path);
    const limit = Math.trunc(Number(params.get("limit"))) || RESULT_LIMIT;
    // An unknown filter is ignored, as an address can come from another version.
    const options: SearchOptions = {
      scope: oneOf(SEARCH_SCOPES, params.get("in")),
      sort: oneOf(SEARCH_SORTS, params.get("sort")),
      limit: Math.min(Math.max(limit, 1), MAX_LIMIT),
    };
    return { status: 200, body: await search(reader, params.get("q") ?? "", options) };
  } catch (error) {
    if (!(error instanceof RegistryError)) throw error;
    return { status: error.status, body: { error: error.message } };
  }
}
