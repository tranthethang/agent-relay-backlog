import { useEffect, useRef, useState } from "react";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import type { BrainstormResponse, BrainstormsResponse } from "../shared/types.ts";
import { Copyable, Problems, Questions, Status, useAnchor } from "./common.tsx";
import { useData } from "./data.ts";
import { Markdown } from "./Markdown.tsx";
import { Link } from "./router.tsx";
import { formatDate, formatMonth, groupBy, readableTitle, withoutTitle } from "./text.ts";

export function BrainstormList({ projectId, version }: { projectId: string; version: number }) {
  const path = `/api/projects/${projectId}/brainstorms`;
  const { data, error } = useData<BrainstormsResponse>(path, version);
  if (!data) return <Status error={error} />;
  return (
    <div className="grid gap-8">
      <h1 className="text-2xl font-bold">Brainstorms</h1>
      <Problems problems={data.problems} />
      {data.brainstorms.length === 0 && (
        <Empty className="py-20">
          <EmptyHeader>
            <EmptyTitle className="text-base">This project has no brainstorms yet.</EmptyTitle>
            <EmptyDescription>
              Notes saved to <code>.agent-relay/brainstorms</code> appear here.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {groupBy(data.brainstorms, (item) => formatMonth(item.ymd)).map(([month, items]) => (
        <section key={month}>
          <h2 className="border-b pb-2 pl-3 font-semibold">
            {month}{" "}
            <span className="font-normal text-muted-foreground tabular-nums">{items.length}</span>
          </h2>
          <ul>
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
    const found = ref.current?.querySelectorAll<HTMLElement>(".markdown :is(h2, h3)") ?? [];
    setHeadings(
      [...found].map((element) => ({
        element,
        text: element.textContent ?? "",
        level: Number(element.tagName[1]),
      })),
    );
  }, [notes]);
  return { ref, headings };
}

export function BrainstormPage(props: { projectId: string; name: string; version: number }) {
  const path = `/api/projects/${props.projectId}/brainstorms/${props.name}`;
  const { data, error } = useData<BrainstormResponse>(path, props.version);
  const { ref, headings } = useHeadings(data?.brainstorm.notes);
  useAnchor(data !== undefined);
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
          {brainstorm.open.length > 0 && <Questions open={brainstorm.open} />}
          <div id="notes.md" ref={ref}>
            <h2 className="sr-only">Notes</h2>
            <Markdown>{withoutTitle(brainstorm.notes, brainstorm.title, readableTitle(brainstorm))}</Markdown>
          </div>
        </div>
      </div>
    </article>
  );
}
