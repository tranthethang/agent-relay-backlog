import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import type { SearchResponse, SearchResult } from "../shared/types.ts";
import { Highlight, Status } from "./common.tsx";
import { useData } from "./data.ts";
import { Link } from "./router.tsx";
import { fileLabel, formatDate, groupBy, plainSnippet } from "./text.ts";

export const searchPath = (projectId: string, query: string): string =>
  `/api/projects/${projectId}/search?q=${encodeURIComponent(query)}`;

export function resultUrl(projectId: string, result: SearchResult): string {
  const folder = result.kind === "run" ? "runs" : "brainstorms";
  const anchor = result.file ? `#${result.file}` : "";
  return `/p/${projectId}/${folder}/${result.name}${anchor}`;
}

export function SearchPage(props: { projectId: string; query: string; version: number }) {
  const path = searchPath(props.projectId, props.query);
  const { data, error } = useData<SearchResponse>(path, props.version);
  if (!data) return <Status error={error} />;
  const { results } = data;
  return (
    <div className="grid gap-8">
      <header>
        <h1 className="text-2xl font-bold wrap-anywhere">Results for “{props.query}”</h1>
        {results.length > 0 && (
          <p className="mt-1 text-muted-foreground">
            {data.truncated
              ? `Only the first ${results.length} matches are shown. Add a word to narrow them.`
              : `${results.length} ${results.length === 1 ? "match" : "matches"}`}
          </p>
        )}
      </header>
      {results.length === 0 && (
        <Empty className="py-16">
          <EmptyHeader>
            <EmptyTitle className="text-base">No results.</EmptyTitle>
            <EmptyDescription>
              Search reads the titles and Markdown files of runs and brainstorms. It ignores case
              and Vietnamese marks.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {groupBy(results, (result) => `${result.kind}/${result.name}`).map(([key, items]) => (
        <section key={key}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b pb-2">
            <h2 className="text-base font-semibold">
              <Highlight text={items[0]!.title} query={props.query} />
            </h2>
            <span className="text-muted-foreground tabular-nums">
              {items[0]!.kind === "run" ? "Run" : "Brainstorm"},{" "}
              {formatDate(items[0]!.name.slice(0, 8))}
            </span>
          </div>
          <ul>
            {items.map((result) => (
              <li key={result.file} className="relative border-b py-2.5 hover:bg-accent">
                <Link
                  to={resultUrl(props.projectId, result)}
                  className="font-medium text-primary after:absolute after:inset-0"
                >
                  {result.file ? fileLabel(result.file) : `Open ${result.kind}`}
                </Link>
                <p className="max-w-[85ch] leading-relaxed text-muted-foreground wrap-anywhere">
                  <Highlight text={plainSnippet(result.snippet)} query={props.query} />
                </p>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
