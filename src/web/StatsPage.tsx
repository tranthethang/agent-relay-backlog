/** Totals over the runs of one project. */
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import type { Distribution, MonthStats, StatsResponse } from "../shared/types.ts";
import { Alert, Problems, Status } from "./common.tsx";
import { useData, useTitle, type PageProps } from "./data.ts";
import { Link } from "./router.tsx";
import { formatDuration, formatMonth, plural, sentence } from "./text.ts";

const COLUMNS: [string, (times: Distribution) => string][] = [
  ["Count", (times) => String(times.count)],
  ["Median", (times) => formatDuration(times.median)],
  ["p90", (times) => formatDuration(times.p90)],
  ["Mean", (times) => formatDuration(times.mean)],
  ["Longest", (times) => formatDuration(times.max)],
];

/** Add the months without a run between the first and the last month. */
function everyMonth(months: MonthStats[]): { month: string; total: number }[] {
  const totals = new Map(months.map((item) => [item.month, item.total]));
  const all: { month: string; total: number }[] = [];
  const last = months.at(-1)?.month ?? "";
  let month = months[0]?.month ?? "";
  while (month && month <= last) {
    all.push({ month, total: totals.get(month) ?? 0 });
    const [year = 0, number = 0] = month.split("-").map(Number);
    const next = new Date(Date.UTC(year, number)).toISOString().slice(0, 7);
    // A run name can hold a month that does not exist. Stop, not loop.
    month = next > month ? next : "";
  }
  return all;
}

function ProjectTime({ label, time, note }: { label: string; time: number | null; note: string }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-bold tabular-nums">{formatDuration(time)}</dd>
      <dd className="max-w-[36ch] text-muted-foreground">{note}</dd>
    </div>
  );
}

function Times({ stats }: { stats: StatsResponse }) {
  const rows: [string, Distribution][] = [
    ["Task", stats.task],
    ...stats.stages.map(({ stage, times }): [string, Distribution] => [sentence(stage), times]),
    ["Run (stage time)", stats.runStageTime],
  ];
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-120 border-collapse text-left tabular-nums">
        <thead className="text-xs text-muted-foreground">
          <tr className="border-b">
            <th scope="col" className="py-2 pr-3 font-medium">
              Time of
            </th>
            {COLUMNS.map(([title]) => (
              <th key={title} scope="col" className="px-3 py-2 text-right font-medium">
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, times]) => (
            <tr key={name} className="border-b">
              <th scope="row" className="py-2 pr-3 font-semibold">
                {name}
              </th>
              {COLUMNS.map(([title, value]) => (
                <td key={title} className="px-3 py-2 text-right whitespace-nowrap">
                  {value(times)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Months({ months }: { months: MonthStats[] }) {
  const all = everyMonth(months);
  const most = Math.max(...all.map((item) => item.total));
  return (
    <ul className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
      {all.map(({ month, total }) => (
        <li key={month} className="flex items-center gap-3">
          <span className="w-32 shrink-0 text-muted-foreground">
            {formatMonth(month.replace("-", ""))}
          </span>
          <svg aria-hidden="true" height="14" className="min-w-0 flex-1">
            <rect width={`${(total / most) * 100}%`} height="14" rx="2" className="fill-bar-stage" />
          </svg>
          <span className="w-10 shrink-0 text-right font-medium tabular-nums">{total}</span>
        </li>
      ))}
    </ul>
  );
}

function Totals({ stats, projectId }: { stats: StatsResponse; projectId: string }) {
  const { runsWithoutEvents, longTasks } = stats;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-10">
      <section className="grid gap-4">
        <dl className="flex flex-wrap gap-x-12 gap-y-5">
          <ProjectTime
            label="Stage time"
            time={stats.stageTime}
            note="The stage times of all runs, added together."
          />
          <ProjectTime
            label="Calendar time"
            time={stats.calendarTime}
            note="From the first event of the project to the last one."
          />
        </dl>
        <p className="text-muted-foreground">
          Times are elapsed times, not working time. A long one can include a pause.
        </p>
        {runsWithoutEvents > 0 && (
          <p className="text-muted-foreground">
            {plural(runsWithoutEvents, "run")} of {stats.runs}{" "}
            {runsWithoutEvents === 1 ? "has" : "have"} no events, so no times.
          </p>
        )}
      </section>
      <section>
        <h2 className="mb-3 text-xl font-bold">Times</h2>
        <Times stats={stats} />
      </section>
      <section>
        <h2 className="mb-3 text-xl font-bold">Tasks over 60 minutes</h2>
        {longTasks.length === 0 ? (
          <p className="text-muted-foreground">No task took longer than 60 minutes.</p>
        ) : (
          <ul className="divide-y border-y">
            {longTasks.map((item) => (
              <li key={`${item.run} ${item.task}`} className="flex items-start gap-4 py-2.5">
                <div className="min-w-0 flex-1 wrap-anywhere">
                  <Link
                    to={`/p/${projectId}/runs/${item.run}#10-plan/${item.task}.md`}
                    className="font-semibold hover:underline"
                  >
                    {item.task}: {item.taskTitle || "No title"}
                  </Link>
                  <p className="text-muted-foreground">{item.title}</p>
                </div>
                <span className="shrink-0 font-medium tabular-nums">
                  {formatDuration(item.time)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h2 className="mb-3 text-xl font-bold">Runs per month</h2>
        <Months months={stats.months} />
      </section>
      <section>
        <h2 className="mb-3 text-xl font-bold">Findings</h2>
        <p className="mb-3 text-muted-foreground">
          Each review round counts by itself, so a finding can appear more than once and may have
          been fixed since.
        </p>
        <ul className="max-w-md divide-y border-y">
          {stats.findings.map(({ severity, count, open }) => (
            <li key={severity} className="flex items-baseline gap-x-3 py-2 tabular-nums">
              <span className="min-w-0 flex-1 font-semibold">{sentence(severity)}</span>
              <span className="shrink-0 text-right">{plural(count, "finding")}</span>
              <span className="w-44 shrink-0 text-right text-muted-foreground">
                {open} open when recorded
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function StatsPage(props: PageProps) {
  const path = `/api/projects/${props.projectId}/stats`;
  const { data, error } = useData<StatsResponse>(path, props.version);
  useTitle("Stats", props.projectName);
  if (!data) return <Status error={error} />;
  return (
    <>
      <h1 className="mb-6 text-2xl font-bold">Stats</h1>
      <div className="mb-6 grid gap-3 empty:hidden">
        {error && <Alert>{error}</Alert>}
        <Problems problems={data.problems} />
      </div>
      {data.runs === 0 ? (
        <Empty className="py-20">
          <EmptyHeader>
            <EmptyTitle className="text-base">This project has no runs yet.</EmptyTitle>
            <EmptyDescription>
              Stats appear as soon as <code>atry</code> writes a run to <code>.agent-relay</code>.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Totals stats={data} projectId={props.projectId} />
      )}
    </>
  );
}
