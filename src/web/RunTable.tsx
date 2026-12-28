import { SearchIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { RunsResponse, RunSummary } from "../shared/types.ts";
import { LifecycleTag, Problems, Status } from "./common.tsx";
import { useData } from "./data.ts";
import { isActive, STAGES, Track } from "./relay.tsx";
import { Link, navigate, useUrl } from "./router.tsx";
import { fold, formatDate, formatMonth, groupBy, plural, sentence } from "./text.ts";

/** A lifecycle filter that matches every run that still needs work. */
const ACTIVE = "active";
/** The value of the "All" button. The address has no lifecycle then. */
const ALL = "all";

const matches = (run: RunSummary, lifecycle: string): boolean =>
  !lifecycle || (lifecycle === ACTIVE ? isActive(run) : run.lifecycle === lifecycle);

function Progress({ run }: { run: RunSummary }) {
  if (run.tasks.length === 0) return <span className="text-muted-foreground">None</span>;
  const count = (status: string) => run.tasks.filter((task) => task.status === status).length;
  const skipped = count("skipped");
  return (
    <>
      {count("done")}/{run.tasks.length}
      {skipped > 0 && <span className="text-muted-foreground">, {skipped} skipped</span>}
    </>
  );
}

function Row({ run, projectId }: { run: RunSummary; projectId: string }) {
  const working = isActive(run) ? run.tasks.filter((task) => task.status === "in-progress") : [];
  return (
    <tr className="relative border-b hover:bg-accent">
      <td className="py-2.5 pr-4 pl-3">
        <Link
          to={`/p/${projectId}/runs/${run.name}`}
          className="font-medium text-pretty after:absolute after:inset-0"
        >
          {run.title}
        </Link>
        {working.length > 0 && (
          <span className="ml-2 text-xs text-muted-foreground">
            {working.map((task) => task.id).join(", ")} in progress
          </span>
        )}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground md:hidden">
          <Track run={run} />
          <span>{sentence(run.stage) || "No stage"}</span>
          {run.tasks.length > 0 && (
            <span className="tabular-nums sm:hidden">
              <Progress run={run} /> tasks
            </span>
          )}
          <time className="tabular-nums">{formatDate(run.ymd)}</time>
        </div>
        {run.problems.map((problem) => (
          <div key={problem.file} className="mt-1 text-xs text-destructive wrap-anywhere">
            <code>{problem.file}</code>: {problem.reason}
          </div>
        ))}
      </td>
      <td className="hidden py-2.5 pr-4 align-top whitespace-nowrap md:table-cell">
        <span className="flex h-5 items-center gap-3">
          <Track run={run} />
          {sentence(run.stage) || <span className="text-muted-foreground">No stage</span>}
        </span>
      </td>
      <td className="hidden py-2.5 pr-4 align-top whitespace-nowrap tabular-nums sm:table-cell">
        <Progress run={run} />
      </td>
      <td className="py-2.5 pr-3 align-top">
        <LifecycleTag lifecycle={run.lifecycle} />
      </td>
      <td className="hidden py-2.5 pr-3 text-right align-top whitespace-nowrap text-muted-foreground tabular-nums md:table-cell">
        <time>{formatDate(run.ymd)}</time>
      </td>
    </tr>
  );
}

export function RunTable({ projectId, version }: { projectId: string; version: number }) {
  const { data, error } = useData<RunsResponse>(`/api/projects/${projectId}/runs`, version);
  const search = useRef<HTMLInputElement>(null);
  // The filters are in the URL, so that Back and reload keep them.
  const url = useUrl();
  const filter = (key: string) => url.searchParams.get(key) ?? "";
  const setFilter = (key: string, value: string) => {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
    navigate(url.pathname + url.search, { replace: true });
  };

  // "/" goes to the filter, as in other developer tools.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const typing = (event.target as Element).closest?.("input, select, textarea, [role=dialog]");
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || typing) return;
      if (!search.current) return;
      event.preventDefault();
      search.current.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (!data) return <Status error={error} />;
  if (data.runs.length === 0) {
    return (
      <>
        <Problems problems={data.problems} />
        <Empty className="py-20">
          <EmptyHeader>
            <EmptyTitle className="text-base">This project has no runs yet.</EmptyTitle>
            <EmptyDescription>
              A run appears here as soon as <code>atry</code> writes one to{" "}
              <code>.agent-relay</code>.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </>
    );
  }

  const lifecycle = filter("lifecycle");
  const stage = filter("stage");
  const text = fold(filter("q"));
  // Everything but the lifecycle, so that its buttons can show how many runs each one gives.
  const candidates = data.runs.filter(
    (run) => (!stage || run.stage === stage) && fold(`${run.title} ${run.slug}`).includes(text),
  );
  const runs = candidates.filter((run) => matches(run, lifecycle));
  const lifecycles = ["", ACTIVE, "closed", "abandoned"];
  // An address can name another lifecycle, such as "planned".
  if (!lifecycles.includes(lifecycle)) lifecycles.push(lifecycle);
  const known: string[] = [...STAGES];
  const stages = [...new Set([...known, ...data.runs.map((run) => run.stage)])].filter(
    (value) => value && (value === stage || data.runs.some((run) => run.stage === value)),
  );
  const groups = [
    ["In progress", runs.filter(isActive)] as [string, RunSummary[]],
    ...groupBy(
      runs.filter((run) => !isActive(run)),
      (run) => formatMonth(run.ymd),
    ),
  ].filter(([, items]) => items.length > 0);

  return (
    <div className="grid gap-4">
      <Problems problems={data.problems} />
      <div className="flex flex-wrap items-center gap-3">
        <ToggleGroup
          aria-label="Lifecycle"
          spacing={1}
          value={[lifecycle || ALL]}
          onValueChange={([value]) => setFilter("lifecycle", !value || value === ALL ? "" : value)}
          className="max-w-full flex-wrap"
        >
          {lifecycles.map((value) => (
            <ToggleGroupItem key={value} value={value || ALL} className="aria-pressed:bg-secondary">
              {value === "" ? "All" : value === ACTIVE ? "In progress" : sentence(value)}
              <span className="font-normal text-muted-foreground tabular-nums">
                {candidates.filter((run) => matches(run, value)).length}
              </span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="flex w-full gap-2 sm:ml-auto sm:w-auto">
          <NativeSelect
            aria-label="Stage"
            value={stage}
            onChange={(event) => setFilter("stage", event.target.value)}
          >
            <NativeSelectOption value="">All stages</NativeSelectOption>
            {stages.map((value) => (
              <NativeSelectOption key={value} value={value}>
                {sentence(value)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <div className="relative min-w-0 flex-1 sm:w-60">
            <SearchIcon
              aria-hidden="true"
              className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground"
            />
            <Input
              ref={search}
              aria-label="Filter by title or slug"
              aria-keyshortcuts="/"
              placeholder="Filter by title or slug"
              className="pl-8"
              value={filter("q")}
              onChange={(event) => setFilter("q", event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setFilter("q", "");
              }}
            />
          </div>
        </div>
      </div>
      <p role="status" className="sr-only">
        {plural(runs.length, "run")} shown
      </p>
      {runs.length === 0 ? (
        <Empty className="py-16">
          <EmptyHeader>
            <EmptyTitle className="text-base">No run matches these filters.</EmptyTitle>
          </EmptyHeader>
          <Button variant="outline" onClick={() => navigate(url.pathname, { replace: true })}>
            Clear filters
          </Button>
        </Empty>
      ) : (
        <table className="w-full border-collapse text-left">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="py-2 pr-4 pl-3 font-medium">Run</th>
              <th className="hidden w-48 py-2 pr-4 font-medium md:table-cell">Stage</th>
              <th className="hidden w-20 py-2 pr-4 font-medium sm:table-cell">Tasks</th>
              <th className="w-28 py-2 pr-3 font-medium sm:w-32">Status</th>
              <th className="hidden w-28 py-2 pr-3 text-right font-medium md:table-cell">
                Started
              </th>
            </tr>
          </thead>
          {groups.map(([name, items]) => (
            <tbody key={name}>
              <tr>
                <th
                  colSpan={5}
                  scope="rowgroup"
                  className="sticky top-(--header) z-10 border-b bg-background pt-6 pb-2 pl-3 text-sm font-semibold"
                >
                  {name}{" "}
                  <span className="font-normal text-muted-foreground tabular-nums">
                    {items.length}
                  </span>
                </th>
              </tr>
              {items.map((run) => (
                <Row key={run.name} run={run} projectId={projectId} />
              ))}
            </tbody>
          ))}
        </table>
      )}
    </div>
  );
}
