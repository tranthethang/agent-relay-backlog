import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import {
  SEARCH_SCOPES,
  type SearchResponse,
  type SearchResult,
  type SearchScope,
} from "../shared/types.ts";
import { Alert, Highlight, Status } from "./common.tsx";
import { useData, useTitle, type PageProps } from "./data.ts";
import { FilterBar, FilterButtons, FilterInput, FilterSelect } from "./Filters.tsx";
import { Link, useFilters, useUrl } from "./router.tsx";
import { fileLabel, formatDate, groupBy, plainSnippet, plural, readableName } from "./text.ts";

const PAGE = 50;
/** The most results that the server returns. */
const MOST = 500;

const SCOPE_NAMES: Record<SearchScope, string> = {
  title: "Titles",
  plan: "Plans",
  report: "Reports",
  review: "Reviews",
  knowledge: "Knowledge",
  notes: "Brainstorm notes",
};

const SORT_OPTIONS = [
  { value: "", label: "Best match" },
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
];

export function searchPath(
  projectId: string,
  query: string,
  options: { in?: string; sort?: string; limit?: string } = {},
): string {
  const params = new URLSearchParams({ q: query });
  for (const [key, value] of Object.entries(options)) if (value) params.set(key, value);
  return `/api/projects/${projectId}/search?${params}`;
}

export function resultUrl(projectId: string, result: SearchResult): string {
  const folder = result.kind === "run" ? "runs" : "brainstorms";
  const anchor = result.file ? `#${result.file}` : "";
  return `/p/${projectId}/${folder}/${result.name}${anchor}`;
}

/** The text of the input. It goes to the address when the typing pauses. */
function useTyped(
  query: string,
  search: string,
  internal: { current: boolean },
  setQuery: (query: string) => void,
) {
  const [text, setText] = useState(query);
  const sent = useRef(query);
  const lastSearch = useRef(search);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const searchChanged = search !== lastSearch.current;
    lastSearch.current = search;
    if (internal.current) {
      internal.current = false;
      if (query === sent.current) return;
    } else if (!searchChanged && query === sent.current) {
      return;
    }
    // Another part of the app, such as the search dialog or Back, changed the address.
    clearTimeout(timer.current);
    sent.current = query;
    setText(query);
  }, [query, search, internal]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const type = (value: string) => {
    setText(value);
    clearTimeout(timer.current);
    const trimmed = value.trim();
    // Clearing (Escape or Clear button) takes effect at once.
    if (value === "") {
      sent.current = "";
      setQuery("");
      return;
    }
    timer.current = setTimeout(() => {
      sent.current = trimmed;
      setQuery(sent.current);
    }, 200);
  };
  return [text, type] as const;
}

function Results({ projectId, query, results }: { projectId: string; query: string; results: SearchResult[] }) {
  return groupBy(results, (result) => `${result.kind}/${result.name}`).map(([key, items]) => {
    const [first] = items as [SearchResult, ...SearchResult[]];
    const titleWords = items.find((item) => item.scope === "title")?.words ?? first.words;
    return (
      <section key={key}>
        <div className="relative flex flex-wrap items-baseline justify-between gap-x-4 border-b py-2 hover:bg-accent">
          <h2 className="text-base font-semibold">
            <Link to={resultUrl(projectId, { ...first, file: "" })} className="after:absolute after:inset-0">
              <Highlight
                text={readableName(first)}
                query={titleWords?.length ? titleWords.join(" ") : query}
              />
            </Link>
          </h2>
          <span className="text-muted-foreground tabular-nums">
            {first.kind === "run" ? "Run" : "Brainstorm"}, {formatDate(first.name.slice(0, 8))}
          </span>
        </div>
        <ul>
          {/* The heading is the link for a match in the title. */}
          {items.filter((result) => result.file).map((result) => (
            <li key={result.file} className="relative border-b py-2.5 hover:bg-accent">
              <Link
                to={resultUrl(projectId, result)}
                className="font-medium text-primary after:absolute after:inset-0"
              >
                {fileLabel(result.file)}
              </Link>
              <p className="max-w-[85ch] leading-relaxed text-muted-foreground wrap-anywhere">
                <Highlight
                  text={plainSnippet(result.snippet)}
                  query={result.words?.length ? result.words.join(" ") : query}
                />
              </p>
            </li>
          ))}
        </ul>
      </section>
    );
  });
}

export function SearchPage({ projectId, projectName, version }: PageProps) {
  const url = useUrl();
  const [filter, setFilters] = useFilters();
  const internal = useRef(false);
  const updateFilters = (changes: Record<string, string>) => {
    internal.current = true;
    setFilters(changes);
  };
  const query = filter("q");
  const scope = filter("in");
  const sort = filter("sort");
  const validSort = SORT_OPTIONS.some((option) => option.value === sort) ? sort : "";
  const rawLimit = Math.trunc(Number(filter("limit")));
  const limit = rawLimit > 0 ? Math.min(rawLimit, MOST) : PAGE;
  // Another query starts at its first page of results.
  const [text, setText] = useTyped(query, url.search, internal, (q) =>
    updateFilters({ q, limit: "" }),
  );
  const path = query
    ? searchPath(projectId, query, { in: scope, sort, limit: filter("limit") })
    : undefined;
  const { data, error, loading } = useData<SearchResponse>(path, version, true);
  useTitle(query ? `“${query}”` : "Search", projectName);

  const all = data ? Object.values(data.counts).reduce((sum, count) => sum + count, 0) : 0;
  const { results = [], total = 0 } = data ?? {};
  const inScope = SCOPE_NAMES[scope as SearchScope];
  return (
    <div className="grid gap-6">
      <h1 className="text-2xl font-bold">Search</h1>
      <div className="grid gap-3">
        <FilterInput
          label="Search runs, reviews, and brainstorms"
          className="h-10 max-w-3xl"
          autoFocus={!query}
          value={text}
          onChange={setText}
        />
        {query && data && all > 0 && (
          <FilterBar>
            <FilterButtons
              label="Search in"
              value={inScope ? scope : ""}
              onChange={(value) => updateFilters({ in: value, limit: "" })}
              options={[
                { value: "", label: "All", count: all },
                ...SEARCH_SCOPES.map((value) => ({
                  value,
                  label: SCOPE_NAMES[value],
                  count: data.counts[value],
                })),
              ]}
            />
            <FilterSelect
              label="Sort"
              className="sm:ml-auto"
              value={validSort}
              onChange={(value) => updateFilters({ sort: value })}
              options={SORT_OPTIONS}
            />
          </FilterBar>
        )}
      </div>
      <p role="status" className="sr-only">
        {query &&
          data &&
          !loading &&
          (data.approximate
            ? `${plural(total, "approximate result")}, no exact match`
            : plural(total, "result"))}
      </p>
      {error && <Alert>{error}</Alert>}
      {query && (!data || (loading && results.length === 0)) && !error && <Status />}
      {query && !loading && data && all > 0 && data.approximate && (
        <p className="text-sm text-muted-foreground">
          No exact match for “{query}”. These results have similar words.
        </p>
      )}
      {(!query || (!loading && data && all === 0)) && (
        <Empty className="py-16">
          <EmptyHeader>
            <EmptyTitle className="text-base">
              {query ? `No result for “${query}”.` : "Type a word to search this project."}
            </EmptyTitle>
            <EmptyDescription>
              Search reads titles, plans, task reports, review findings, distilled knowledge, and
              brainstorm notes. Put an exact phrase in quotes, as in{" "}
              <code className="whitespace-nowrap">"close gate"</code>. Put a minus before a word
              to leave it out, as in{" "}
              <code className="whitespace-nowrap">-test</code>.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {query && !loading && data && all > 0 && total === 0 && (
        <Empty className="py-16">
          <EmptyHeader>
            <EmptyTitle className="text-base">No result in {inScope?.toLowerCase()}.</EmptyTitle>
          </EmptyHeader>
          <Button variant="outline" onClick={() => updateFilters({ in: "", limit: "" })}>
            Show all results
          </Button>
        </Empty>
      )}
      {query && results.length > 0 && (
        <div className="grid gap-6">
          <Results projectId={projectId} query={query} results={results} />
          {total > results.length && (
            <div className="flex flex-wrap items-center gap-3">
              {results.length < MOST && (
                <Button
                  variant="outline"
                  onClick={() => updateFilters({ limit: String(Math.min(limit + PAGE, MOST)) })}
                >
                  Show more results
                </Button>
              )}
              <span className="text-muted-foreground tabular-nums">
                {results.length} of {total} shown
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
