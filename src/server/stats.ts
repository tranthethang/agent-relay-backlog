/** Totals over the runs of one project. */
import {
  LONG_TASK_MS,
  type Distribution,
  type LongTask,
  type MonthStats,
  type Problem,
  type RunTiming,
  type SeverityStats,
  type StatsResponse,
} from "../shared/types.ts";
import type { ProjectReader } from "./reader.ts";

/** What the stats need from one run. */
export interface RunStats {
  name: string;
  ymd: string;
  title: string;
  lifecycle: string;
  timing: RunTiming;
  /** Task titles of the plan, by task id. */
  taskTitles: Map<string, string>;
  findings: { severity: string; status: string }[];
  problems: Problem[];
}

/** Runs to read at the same time. More would hold too many files open. */
const PARALLEL = 16;
const STAGES = ["plan", "implement", "self-review", "cross-review"];
const SEVERITIES = ["high", "medium", "low"];

/** The median of an even count is the mean of the middle values. The p90 is the nearest rank. */
export function distribution(times: number[]): Distribution {
  const sorted = [...times].sort((a, b) => a - b);
  const count = sorted.length;
  if (!count) return { count, median: null, p90: null, mean: null, max: null };
  const middle = Math.floor(count / 2);
  return {
    count,
    median: count % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2,
    // Integer math, so that 90 % of 10 is rank 9 and not a rounded-up 10.
    p90: sorted[Math.ceil((count * 9) / 10) - 1]!,
    mean: sorted.reduce((total, time) => total + time, 0) / count,
    max: sorted[count - 1]!,
  };
}

const known = (values: (number | null)[]): number[] => values.filter((value) => value !== null);

export function projectStats(runs: RunStats[], problems: Problem[] = []): StatsResponse {
  const runTimes = known(runs.map((run) => run.timing.stageTime));
  const taskTimes: number[] = [];
  const stageTimes = new Map<string, number[]>(STAGES.map((stage) => [stage, []]));
  const longTasks: LongTask[] = [];
  const months = new Map<string, MonthStats>();
  const findings = new Map<string, SeverityStats>(
    SEVERITIES.map((severity) => [severity, { severity, count: 0, open: 0 }]),
  );
  let first = Infinity;
  let last = -Infinity;
  let runsWithoutEvents = 0;

  for (const run of runs) {
    const { timing } = run;
    if (timing.first === null || timing.last === null) runsWithoutEvents++;
    else {
      first = Math.min(first, Date.parse(timing.first));
      last = Math.max(last, Date.parse(timing.last));
    }
    for (const { stage, total } of timing.stages) {
      if (total === null) continue;
      const times = stageTimes.get(stage);
      if (times) times.push(total);
      else stageTimes.set(stage, [total]);
    }
    for (const { id, total } of timing.tasks) {
      if (total === null) continue;
      taskTimes.push(total);
      if (total <= LONG_TASK_MS) continue;
      longTasks.push({
        run: run.name,
        title: run.title,
        task: id,
        taskTitle: run.taskTitles.get(id) ?? "",
        time: total,
      });
    }

    const month = `${run.ymd.slice(0, 4)}-${run.ymd.slice(4, 6)}`;
    const entry = months.get(month) ?? { month, total: 0, lifecycles: {} };
    const lifecycle = run.lifecycle || "unknown";
    entry.total++;
    entry.lifecycles[lifecycle] = (entry.lifecycles[lifecycle] ?? 0) + 1;
    months.set(month, entry);

    for (const { severity, status } of run.findings) {
      const key = severity || "unknown";
      const row = findings.get(key) ?? { severity: key, count: 0, open: 0 };
      row.count++;
      if (status === "open") row.open++;
      findings.set(key, row);
    }
  }

  return {
    runs: runs.length,
    runsWithoutEvents,
    stageTime: runTimes.length ? runTimes.reduce((total, time) => total + time, 0) : null,
    calendarTime: first > last ? null : last - first,
    task: distribution(taskTimes),
    stages: [...stageTimes].map(([stage, times]) => ({ stage, times: distribution(times) })),
    runStageTime: distribution(runTimes),
    longTasks: longTasks.sort((a, b) => b.time - a.time),
    months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
    findings: [...findings.values()],
    problems: [...problems, ...runs.flatMap((run) => run.problems)],
  };
}

export async function readStats(reader: ProjectReader): Promise<StatsResponse> {
  const problems: Problem[] = [];
  const names = await reader.runNames(problems);
  const runs: RunStats[] = [];
  let next = 0;
  const work = async () => {
    while (next < names.length) {
      const index = next++;
      runs[index] = await reader.runStats(names[index]!);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, work));
  return projectStats(runs, problems);
}
