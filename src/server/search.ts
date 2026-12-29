import { fold, holds, matchesItem, parseQuery, type Query } from "../shared/query.ts";
import {
  SEARCH_SCOPES,
  SEARCH_SORTS,
  type BrainstormDetail,
  type OpenQuestion,
  type SearchResponse,
  type SearchResult,
  type SearchScope,
  type SearchSort,
} from "../shared/types.ts";
import { fuzzySearch } from "./fuzzy.ts";
import { ProjectReader, type RunContent } from "./reader.ts";
import { RegistryError, type Registry } from "./registry.ts";
import type { ApiResult } from "./runs-api.ts";

export const RESULT_LIMIT = 50;
const MAX_LIMIT = 500;
const SNIPPET_LENGTH = 200;
/** Runs to read at the same time. More would hold too many files open. */
const PARALLEL = 16;

/** A searchable section of a page. Each passage is one paragraph, list item, or JSON value. */
export interface Section {
  scope: SearchScope;
  file: string;
  passages: string[];
}

export interface SearchItem {
  kind: SearchResult["kind"];
  name: string;
  title: string;
  slug: string;
  sections: Section[];
}

export interface SearchOptions {
  scope?: SearchScope;
  sort?: SearchSort;
  limit?: number;
}

export type Scored = SearchResult & { score: number };

const HEADING = /^\s{0,3}#{1,6}\s/;
const BLOCK_START = /^\s*(?:[-*+]\s|\d+\.\s|\|)/;
const FENCE = /^\s*(```+|~~~+)/;
const QUOTE = /^\s*>\s?/;
const TABLE_SEP = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/;

/** Join the lines of each paragraph, so that a phrase matches across a line break. */
function passages(markdown: string): string[] {
  const found: string[] = [];
  let open = false;
  let fence = "";
  let inQuote = false;
  for (const raw of markdown.normalize("NFC").split("\n")) {
    const fenceMatch = FENCE.exec(raw);
    if (fenceMatch) {
      const marker = fenceMatch[1]![0]!;
      if (!fence) fence = marker;
      else if (fence === marker) fence = "";
      open = false;
      inQuote = false;
      continue;
    }
    if (fence) {
      const code = raw.replace(/\s+/g, " ").trim();
      if (code) found.push(code);
      continue;
    }
    if (TABLE_SEP.test(raw)) {
      open = false;
      inQuote = false;
      continue;
    }
    const quoted = QUOTE.test(raw);
    const line = quoted ? raw.replace(QUOTE, "") : raw;
    const text = line.replace(/\s+/g, " ").trim();
    const heading = HEADING.test(line);
    if (open && text && quoted === inQuote && !heading && !BLOCK_START.test(line)) {
      found[found.length - 1] += ` ${text}`;
    } else if (text) {
      found.push(text);
    }
    open = text !== "" && !heading;
    inQuote = open && quoted;
  }
  return found;
}

const values = (...parts: string[]): string[] =>
  parts.map((part) => part.normalize("NFC").replace(/\s+/g, " ").trim()).filter(Boolean);

const questions = (open: OpenQuestion[]): string[] =>
  open.flatMap((item) => values(item.q, item.a, item.b, item.need));

function runSections(run: RunContent): Section[] {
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
    // An item without a valid file has no place on the run page to link to.
    ...run.knowledge
      .filter((item) => item.file)
      .map(
        (item): Section => ({
          scope: "knowledge",
          file: `90-distill/knowledge/${item.file}`,
          passages: [
            ...values(item.title, item.type, item.origin, ...item.scope, ...item.evidence),
            ...passages(item.markdown),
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
  const chars = [...passage];
  let folded = "";
  const origin: number[] = [];
  chars.forEach((char, index) => {
    const part = fold(char);
    folded += part;
    for (let unit = 0; unit < part.length; unit++) origin.push(index);
  });
  const foldedAt = Math.min(
    ...terms.map((term) => folded.indexOf(term)).filter((index) => index >= 0),
  );
  const at = origin[foldedAt] ?? 0;
  let start = Math.max(0, at - SNIPPET_LENGTH / 4);
  // Start at a word.
  if (start > 0) {
    const space = chars.indexOf(" ", start);
    start = space >= 0 && space + 1 <= at ? space + 1 : at;
  }
  const part = chars.slice(start, start + SNIPPET_LENGTH).join("").trim();
  return `${start > 0 ? "…" : ""}${part}${chars.length > start + SNIPPET_LENGTH ? "…" : ""}`;
}

const startsWord = (folded: string, term: string): boolean => {
  const clean = term.replace(/[^\p{L}\p{N}]/gu, " ").trim();
  return clean !== "" && ` ${folded}`.replace(/[^\p{L}\p{N}]/gu, " ").includes(` ${clean}`);
};

/**
 * The best passage of a section, or undefined when the section does not match.
 * Terms that are close together count more than terms spread over the file. A heading and the start
 * of a word also count. A group holds the terms that stand for one word of the query. An approximate
 * search finds several terms for a word, and they must not count as several words.
 */
export function best(
  section: Section,
  query: Query,
  groups: string[][] = query.terms.map((term) => [term]),
): { score: number; snippet: string } | undefined {
  const folded = section.passages.map(fold);
  if (!holds(folded.join("\n"), query)) return undefined;
  let top = 0;
  let score = -1;
  folded.forEach((passage, index) => {
    const found = groups
      .map((group) => group.filter((term) => passage.includes(term)))
      .filter((group) => group.length > 0);
    if (found.length === 0) return;
    const value =
      found.length / groups.length +
      (found.length === groups.length ? 1 : 0) +
      (HEADING.test(section.passages[index]!) ? 0.5 : 0) +
      (found.every((group) => group.some((term) => startsWord(passage, term))) ? 0.25 : 0);
    if (value <= score) return;
    score = value;
    top = index;
  });
  return { score, snippet: snippet(section.passages[top]!, query.terms) };
}

function ownSections(title: string, sections: Section[]): Section[] {
  const folded = fold(title);
  return sections.map((section) => ({
    ...section,
    // A heading that only repeats the title is not another match.
    passages: section.passages.filter(
      (passage) => !(HEADING.test(passage) && fold(passage.replace(HEADING, "").trim()) === folded),
    ),
  }));
}

function searchItem(item: SearchItem, text: string, query: Query): Scored[] {
  const base = { kind: item.kind, name: item.name, title: item.title };
  const results: Scored[] = [];
  // A title says what the whole run is about, so it comes before any file.
  if (matchesItem(item, text)) {
    results.push({ ...base, scope: "title", file: "", snippet: item.title, score: 10 });
  }
  for (const section of item.sections) {
    const match = best(section, query);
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
  if (query.terms.length === 0) return { results: [], total: 0, counts, approximate: false };

  const [runNames, brainstormNames] = await Promise.all([
    reader.runNames(),
    reader.brainstormNames(),
  ]);
  const runs = await mapSome(runNames, async (name): Promise<SearchItem | undefined> => {
    const run = await reader.runContent(name);
    if (!run) return undefined;
    return {
      kind: "run",
      name: run.name,
      title: run.title,
      slug: run.slug,
      sections: ownSections(run.title, runSections(run)),
    };
  });
  const brainstorms = await mapSome(
    brainstormNames,
    async (name): Promise<SearchItem | undefined> => {
      const item = await reader.brainstorm(name);
      if (!item) return undefined;
      return {
        kind: "brainstorm",
        name: item.name,
        title: item.title,
        slug: item.slug,
        sections: ownSections(item.title, brainstormSections(item)),
      };
    },
  );
  const items = [...runs, ...brainstorms].filter((item): item is SearchItem => item !== undefined);
  let all = items.flatMap((item) => searchItem(item, text, query));
  let approximate = false;
  if (all.length === 0) {
    all = fuzzySearch(items, text);
    approximate = all.length > 0;
  }
  // The counts are for every scope, so that the page can show what each filter gives.
  for (const result of all) counts[result.scope]++;
  const found = scope ? all.filter((result) => result.scope === scope) : all;
  // Both kinds of names start with the date; runs also have a timestamp id.
  // The sort is stable, so equal results (such as files in one run) stay in file order.
  const age = (a: Scored, b: Scored) => {
    const day = a.name.slice(0, 8).localeCompare(b.name.slice(0, 8));
    if (day !== 0) return day;
    if (a.kind === "run" && b.kind === "run" && a.name !== b.name) {
      return a.name.slice(9, 20).localeCompare(b.name.slice(9, 20));
    }
    return 0;
  };
  if (sort === "oldest") found.sort(age);
  else if (sort === "newest") found.sort((a, b) => age(b, a));
  else found.sort((a, b) => b.score - a.score || age(b, a));
  return {
    results: found.slice(0, limit).map(({ score: _score, ...result }) => result),
    total: found.length,
    counts,
    approximate,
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
    const rawLimit = Math.trunc(Number(params.get("limit")));
    const limit = rawLimit > 0 ? Math.min(rawLimit, MAX_LIMIT) : RESULT_LIMIT;
    // An unknown filter is ignored, as an address can come from another version.
    const options: SearchOptions = {
      scope: oneOf(SEARCH_SCOPES, params.get("in")),
      sort: oneOf(SEARCH_SORTS, params.get("sort")),
      limit,
    };
    return { status: 200, body: await search(reader, params.get("q") ?? "", options) };
  } catch (error) {
    if (!(error instanceof RegistryError)) throw error;
    return { status: error.status, body: { error: error.message } };
  }
}
