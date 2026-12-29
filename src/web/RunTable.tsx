import { ArrowDownIcon, ArrowUpIcon, ChevronsUpDownIcon } from "lucide-react";
import { cn } from "cn";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { matchesItem } from "../shared/query.ts";
import type { RunsResponse, RunSummary } from "../shared/types.ts";
import { Alert, LifecycleTag, Problems, Status } from "./common.tsx";
import { useData, useTitle, type PageProps } from "./data.ts";
import { FilterBar, FilterButtons, FilterInput, FilterSelect } from "./Filters.tsx";
import { isActive, Rounds, roundsOf, shownStage, STAGES, Track, type Stage } from "./relay.tsx";
import { Link, useFilters } from "./router.tsx";
import { formatDate, formatMonth, groupBy, plural, sentence } from "./text.ts";

/** A lifecycle filter that matches every run that still needs work. */
const ACTIVE = "active";

const matches = (run: RunSummary, lifecycle: string): boolean =>
  !lifecycle || (lifecycle === ACTIVE ? isActive(run) : run.lifecycle === lifecycle);

const LIFECYCLES = ["planned", "implementing", "reviewing", "closed", "abandoned"];
/** The place in a list. An unknown value goes last. */
const place = (list: readonly string[], value: string): number =>
  list.includes(value) ? list.indexOf(value) : list.length;

const COLUMNS = {
  title: (a, b) => a.title.localeCompare(b.title),
  stage: (a, b) =>
    place(STAGES, shownStage(a) as Stage) - place(STAGES, shownStage(b) as Stage),
  tasks: (a, b) => a.tasks.length - b.tasks.length,
  status: (a, b) => place(LIFECYCLES, a.lifecycle) - place(LIFECYCLES, b.lifecycle),
  started: (a, b) => a.name.localeCompare(b.name),
} satisfies Record<string, (a: RunSummary, b: RunSummary) => number>;
type Column = keyof typeof COLUMNS;

/** The first click on these columns puts the highest value first. */
const DOWN_FIRST: Column[] = ["tasks", "started"];

/** A sort in the address: "title", or "-title" for the other direction. */
function parseSort(value: string): { column: Column; down: boolean } | undefined {
  const column = value.replace(/^-/, "");
  return Object.hasOwn(COLUMNS, column)
    ? { column: column as Column, down: value.startsWith("-") }
    : undefined;
}

/** The same sorts as the column heads, for a narrow window that hides most columns. */
const SORT_OPTIONS = [
  { value: "", label: "In progress first" },
  { value: "-started", label: "Newest" },
  { value: "started", label: "Oldest" },
  { value: "title", label: "Title, A to Z" },
  { value: "-title", label: "Title, Z to A" },
  { value: "-tasks", label: "Most tasks" },
  { value: "tasks", label: "Fewest tasks" },
  { value: "stage", label: "First stage first" },
  { value: "-stage", label: "Last stage first" },
  { value: "status", label: "Planned first" },
  { value: "-status", label: "Abandoned first" },
];

interface SortHeadProps {
  column: Column;
  sort: string;
  onSort: (sort: string) => void;
  className: string;
  children: ReactNode;
}

/** A column head. Each click goes on: one direction, the other direction, the usual order. */
function SortHead({ column, sort, onSort, className, children }: SortHeadProps) {
  const first = DOWN_FIRST.includes(column) ? `-${column}` : column;
  const second = first === column ? `-${column}` : column;
  const active = sort === first || sort === second;
  const down = sort === `-${column}`;
  const Icon = !active ? ChevronsUpDownIcon : down ? ArrowDownIcon : ArrowUpIcon;
  return (
    <th
      aria-sort={active ? (down ? "descending" : "ascending") : undefined}
      className={cn("py-1 pr-4 font-medium", className)}
    >
      <button
        type="button"
        onClick={() => onSort(sort === first ? second : sort === second ? "" : first)}
        className={cn(
          "-ml-1.5 inline-flex h-7 items-center gap-1 rounded-md px-1.5 hover:bg-accent hover:text-foreground",
          active && "text-foreground",
        )}
      >
        {children}
        <Icon aria-hidden="true" className={cn("size-3.5", !active && "opacity-60")} />
      </button>
    </th>
  );
}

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
          <span>
            {sentence(shownStage(run)) || "No stage"}
            <Rounds count={roundsOf(run, shownStage(run))} />
          </span>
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
          <span>
            {sentence(shownStage(run)) || <span className="text-muted-foreground">No stage</span>}
            <Rounds count={roundsOf(run, shownStage(run))} />
          </span>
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

export function RunTable({ projectId, projectName, version }: PageProps) {
  useTitle(projectName);
  const { data, error } = useData<RunsResponse>(`/api/projects/${projectId}/runs`, version);
  const [filter, setFilters] = useFilters();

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
  const sort = filter("sort");
  const sorted = parseSort(sort);
  // Everything but the lifecycle, so that its buttons can show how many runs each one gives.
  const candidates = data.runs.filter(
    (run) => (!stage || shownStage(run) === stage) && matchesItem(run, filter("q")),
  );
  const runs = candidates.filter((run) => matches(run, lifecycle));
  const lifecycles = ["", ACTIVE, "closed", "abandoned"];
  // An address can name another lifecycle, such as "planned".
  if (!lifecycles.includes(lifecycle)) lifecycles.push(lifecycle);
  const stages = [...new Set([...STAGES, ...data.runs.map(shownStage), stage])].filter(
    (value) => value && (value === stage || data.runs.some((run) => shownStage(run) === value)),
  );
  if (sorted) {
    const compare = COLUMNS[sorted.column];
    runs.sort((a, b) => (sorted.down ? compare(b, a) : compare(a, b)));
  }
  // A sorted list is one group without a name.
  const groups: [string, RunSummary[]][] = sorted
    ? [["", runs]]
    : [
        ["In progress", runs.filter(isActive)] as [string, RunSummary[]],
        ...groupBy(
          runs.filter((run) => !isActive(run)),
          (run) => formatMonth(run.ymd),
        ),
      ].filter(([, items]) => items.length > 0);
  const head = { sort, onSort: (value: string) => setFilters({ sort: value }) };

  return (
    <div className="grid gap-4">
      {error && <Alert>{error}</Alert>}
      <Problems problems={data.problems} />
      <FilterBar>
        <FilterButtons
          label="Lifecycle"
          value={lifecycle}
          onChange={(value) => setFilters({ lifecycle: value })}
          options={lifecycles.map((value) => ({
            value,
            label: value === "" ? "All" : value === ACTIVE ? "In progress" : sentence(value),
            count: candidates.filter((run) => matches(run, value)).length,
          }))}
        />
        <div className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto">
          <FilterSelect
            label="Stage"
            className="max-sm:flex-1"
            value={stage}
            onChange={(value) => setFilters({ stage: value })}
            options={[
              { value: "", label: "All stages" },
              ...stages.map((value) => ({ value, label: sentence(value) })),
            ]}
          />
          <FilterSelect
            label="Sort"
            className="max-sm:flex-1 md:hidden"
            value={sorted ? sort : ""}
            onChange={head.onSort}
            options={SORT_OPTIONS}
          />
          <FilterInput
            label="Filter by title or slug"
            className="sm:w-60"
            value={filter("q")}
            onChange={(q) => setFilters({ q })}
          />
        </div>
      </FilterBar>
      <p role="status" className="sr-only">
        {plural(runs.length, "run")} shown
      </p>
      {runs.length === 0 ? (
        <Empty className="py-16">
          <EmptyHeader>
            <EmptyTitle className="text-base">No run matches these filters.</EmptyTitle>
          </EmptyHeader>
          <Button
            variant="outline"
            onClick={() => setFilters({ lifecycle: "", stage: "", q: "" })}
          >
            Clear filters
          </Button>
        </Empty>
      ) : (
        <table className="w-full border-collapse text-left">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b">
              <SortHead {...head} column="title" className="pl-3">
                Run
              </SortHead>
              <SortHead {...head} column="stage" className="hidden w-48 md:table-cell">
                Stage
              </SortHead>
              <SortHead {...head} column="tasks" className="hidden w-20 sm:table-cell">
                Tasks
              </SortHead>
              <SortHead {...head} column="status" className="w-28 pr-3 sm:w-32">
                Status
              </SortHead>
              <SortHead {...head} column="started" className="hidden w-28 pr-1.5 text-right md:table-cell">
                Started
              </SortHead>
            </tr>
          </thead>
          {groups.map(([name, items]) => (
            <tbody key={name}>
              {name && (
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
              )}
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
