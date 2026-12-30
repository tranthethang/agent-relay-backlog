import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { matchesItem } from "../shared/query.ts";
import type { BrainstormResponse, BrainstormsResponse } from "../shared/types.ts";
import { Alert, Copyable, Problems, Questions, Status, useAnchor } from "./common.tsx";
import { useData, useTitle, type PageProps } from "./data.ts";
import { FilterInput, FilterSelect } from "./Filters.tsx";
import { Markdown } from "./Markdown.tsx";
import { Link, useFilters } from "./router.tsx";
import { formatDate, formatMonth, groupBy, plural, readableTitle, withoutTitle } from "./text.ts";

const SORT_OPTIONS = [
  { value: "", label: "Newest" },
  { value: "started", label: "Oldest" },
  { value: "title", label: "Title, A to Z" },
];

export function BrainstormList({ projectId, projectName, version }: PageProps) {
  useTitle("Brainstorms", projectName);
  const path = `/api/projects/${projectId}/brainstorms`;
  const { data, error } = useData<BrainstormsResponse>(path, version);
  const [filter, setFilters] = useFilters();
  if (!data) return <Status error={error} />;
  const all = data.brainstorms;
  const sort = filter("sort");
  const validSort = SORT_OPTIONS.some((option) => option.value === sort) ? sort : "";
  const items = all.filter((item) => matchesItem(item, filter("q")));
  if (sort === "started") items.reverse();
  if (sort === "title") items.sort((a, b) => readableTitle(a).localeCompare(readableTitle(b)));
  const groups =
    sort === "title" ? [["", items] as const] : groupBy(items, (item) => formatMonth(item.ymd));
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Brainstorms</h1>
        {all.length > 0 && (
          <div className="flex w-full gap-2 sm:w-auto">
            <FilterSelect
              label="Sort"
              value={validSort}
              onChange={(value) => setFilters({ sort: value })}
              options={SORT_OPTIONS}
            />
            <FilterInput
              label="Filter by title or slug"
              className="flex-1 sm:w-60"
              value={filter("q")}
              onChange={(q) => setFilters({ q })}
            />
          </div>
        )}
      </div>
      {error && <Alert>{error}</Alert>}
      <Problems problems={data.problems} />
      <p role="status" className="sr-only">
        {plural(items.length, "brainstorm")} shown
      </p>
      {all.length === 0 && (
        <Empty className="py-20">
          <EmptyHeader>
            <EmptyTitle className="text-base">This project has no brainstorms yet.</EmptyTitle>
            <EmptyDescription>
              Notes saved to <code>.agent-relay/brainstorms</code> appear here.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {all.length > 0 && items.length === 0 && (
        <Empty className="py-16">
          <EmptyHeader>
            <EmptyTitle className="text-base">No brainstorm matches this filter.</EmptyTitle>
          </EmptyHeader>
          <Button variant="outline" onClick={() => setFilters({ q: "" })}>
            Clear filter
          </Button>
        </Empty>
      )}
      {items.length > 0 &&
        groups.map(([month, items]) => (
          <section key={month}>
            {month && (
              <h2 className="border-b pb-2 pl-3 font-semibold">
                {month}{" "}
                <span className="font-normal text-muted-foreground tabular-nums">
                  {items.length}
                </span>
              </h2>
            )}
            <ul className={month ? undefined : "border-t"}>
              {items.map((item) => (
                <li key={item.name} className="relative border-b px-3 py-2.5 hover:bg-accent">
                  <div className="flex items-baseline justify-between gap-4">
                    <Link
                      to={`/p/${projectId}/brainstorms/${item.name}`}
                      className="font-medium text-pretty after:absolute after:inset-0"
                    >
                      {readableTitle(item)}
                    </Link>
                    <time className="whitespace-nowrap text-muted-foreground tabular-nums">
                      {formatDate(item.ymd)}
                    </time>
                  </div>
                  <Problems problems={item.problems} />
                </li>
              ))}
            </ul>
          </section>
        ))}
    </div>
  );
}

interface Heading {
  element: HTMLElement;
  text: string;
  level: number;
}

/** The headings of the notes. They come from the page, so they match what Markdown made. */
function useHeadings(notes: string | undefined) {
  const ref = useRef<HTMLDivElement>(null);
  const [headings, setHeadings] = useState<Heading[]>([]);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const read = () =>
      setHeadings(
        [...root.querySelectorAll<HTMLElement>(".markdown :is(h2, h3)")].map((element) => ({
          element,
          text: element.textContent ?? "",
          level: Number(element.tagName[1]),
        })),
      );
    read();
    // A translation changes the text of a heading later, and can replace its element.
    const observer = new MutationObserver(read);
    observer.observe(root, { childList: true, characterData: true, subtree: true });
    return () => observer.disconnect();
  }, [notes]);
  return { ref, headings };
}

export function BrainstormPage(props: PageProps & { name: string }) {
  const path = `/api/projects/${props.projectId}/brainstorms/${props.name}`;
  const { data, error } = useData<BrainstormResponse>(path, props.version);
  const { ref, headings } = useHeadings(data?.brainstorm.notes);
  useAnchor(data !== undefined);
  useTitle(data && readableTitle(data.brainstorm), props.projectName);
  if (!data) return <Status error={error} />;
  const { brainstorm } = data;
  const top = Math.min(...headings.map((heading) => heading.level));
  return (
    <article>
      <header className="grid gap-3 border-b pb-8">
        <h1 className="max-w-[40ch] text-2xl leading-tight font-bold sm:text-[1.75rem]">
          {readableTitle(brainstorm)}
        </h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <time className="text-muted-foreground tabular-nums">{formatDate(brainstorm.ymd)}</time>
          <Copyable value={`brainstorms/${brainstorm.name}`} label="Copy brainstorm path" />
        </div>
        {error && <Alert>{error}</Alert>}
        <Problems problems={brainstorm.problems} />
      </header>
      <div className="grid gap-10 pt-8 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-14">
        <nav
          aria-label="On this page"
          className="sticky top-[calc(var(--header)+1.5rem)] hidden max-h-[calc(100dvh-var(--header)-3rem)] self-start overflow-y-auto p-0.5 lg:block"
        >
          {headings.length > 1 && (
            <ul className="grid gap-0.5">
              {headings.map((heading, index) => (
                <li key={index}>
                  <button
                    type="button"
                    onClick={() => heading.element.scrollIntoView()}
                    className={
                      "w-full rounded-md py-1.5 pr-2 text-left leading-snug text-muted-foreground hover:bg-accent hover:text-foreground " +
                      (heading.level > top ? "pl-5" : "pl-2 font-medium")
                    }
                  >
                    {heading.text}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </nav>
        <div className="grid min-w-0 gap-12">
          {brainstorm.open.length > 0 && (
            <div id="open.json">
              <Questions open={brainstorm.open} />
            </div>
          )}
          <div id="notes.md" ref={ref}>
            <h2 className="sr-only">Notes</h2>
            <Markdown translate="ready">
              {withoutTitle(brainstorm.notes, brainstorm.title, readableTitle(brainstorm))}
            </Markdown>
          </div>
        </div>
      </div>
    </article>
  );
}
