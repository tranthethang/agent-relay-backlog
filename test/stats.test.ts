import { describe, expect, it } from "vitest";
import { distribution, projectStats, type RunStats } from "../src/server/stats.ts";
import { runTiming, type RunEvent } from "../src/server/timing.ts";

const MINUTE = 60_000;

function events(...rows: [minute: number, stage: string, action: string, task?: string][]) {
  return runTiming(
    rows.map(
      ([minute, stage, action, task = ""]): RunEvent => ({
        ts: minute * MINUTE,
        stage,
        action,
        task,
        extra: [],
      }),
    ),
  );
}

const run = (extra: Partial<RunStats> = {}): RunStats => ({
  name: "20260101-1767225600-a",
  ymd: "20260101",
  title: "A",
  lifecycle: "closed",
  timing: events(),
  taskTitles: new Map(),
  findings: [],
  problems: [],
  ...extra,
});

describe("distribution", () => {
  it("gives the median, p90, mean, and maximum", () => {
    expect(distribution([10, 2, 1, 3])).toEqual({ count: 4, median: 2.5, p90: 10, mean: 4, max: 10 });
  });

  it("returns null values without times", () => {
    expect(distribution([])).toEqual({ count: 0, median: null, p90: null, mean: null, max: null });
  });
});

describe("projectStats", () => {
  it("leaves runs without events and open spans out", () => {
    const open = events(
      [0, "implement", "started"],
      [1, "implement", "task-started", "T1"],
    );
    const stats = projectStats([run(), run({ timing: open })]);
    expect(stats).toMatchObject({ runs: 2, runsWithoutEvents: 1, stageTime: null });
    expect(stats.task.count).toBe(0);
    expect(stats.runStageTime.count).toBe(0);
    expect(stats.stages.map((row) => row.times.count)).toEqual([0, 0, 0, 0]);
  });

  it("lists only tasks over 60 minutes, longest first", () => {
    const task = (id: string, minutes: number) =>
      [
        [0, "implement", "task-started", id],
        [minutes, "implement", "task-done", id],
      ] as const;
    const timing = events(
      ...task("T1", 60).map((row) => [...row] as [number, string, string, string]),
      ...task("T2", 61).map((row) => [...row] as [number, string, string, string]),
      ...task("T3", 90).map((row) => [...row] as [number, string, string, string]),
    );
    const stats = projectStats([run({ timing, taskTitles: new Map([["T3", "Long"]]) })]);
    expect(stats.longTasks).toMatchObject([
      { task: "T3", taskTitle: "Long", time: 90 * MINUTE },
      { task: "T2", taskTitle: "", time: 61 * MINUTE },
    ]);
  });

  it("adds stage times and counts shared calendar time once", () => {
    const timing = events([0, "plan", "started"], [5, "plan", "completed"]);
    const stats = projectStats([run({ timing }), run({ timing })]);
    expect(stats).toMatchObject({ stageTime: 10 * MINUTE, calendarTime: 5 * MINUTE });
  });

  it("counts findings and months", () => {
    const stats = projectStats([
      run({ findings: [{ severity: "high", status: "open" }] }),
      run({ ymd: "20260301", lifecycle: "" }),
    ]);
    expect(stats.findings[0]).toEqual({ severity: "high", count: 1, open: 1 });
    expect(stats.months).toEqual([
      { month: "2026-01", total: 1, lifecycles: { closed: 1 } },
      { month: "2026-03", total: 1, lifecycles: { unknown: 1 } },
    ]);
  });
});
