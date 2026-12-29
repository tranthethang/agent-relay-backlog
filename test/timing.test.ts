import { describe, expect, it } from "vitest";
import { parseEvents, runOutcome, runTiming } from "../src/server/timing.ts";

const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();

function timing(...rows: [minute: number, stage: string, action: string, more?: object][]) {
  const lines = rows.map(([minute, stage, action, more]) =>
    JSON.stringify({ ts: at(minute), stage, action, ...more }),
  );
  return runTiming(parseEvents(lines.join("\n")).events);
}

const stage = (result: ReturnType<typeof timing>, name: string) =>
  result.stages.find((item) => item.stage === name);
const task = (result: ReturnType<typeof timing>, id: string) =>
  result.tasks.find((item) => item.id === id);

describe("runTiming", () => {
  it("adds the four stage gaps", () => {
    const result = timing(
      [0, "plan", "started"],
      [1, "plan", "completed"],
      [10, "implement", "started"],
      [13, "implement", "completed"],
      [20, "self-review", "started"],
      [25, "self-review", "completed"],
      [30, "cross-review", "started"],
      [37, "cross-review", "completed"],
    );
    expect(result.stageTime).toBe((1 + 3 + 5 + 7) * 60_000);
    expect(result).toMatchObject({ first: at(0), last: at(37) });
  });

  it("adds rounds and counts from the second start", () => {
    const result = timing(
      [0, "self-review", "started"],
      [1, "self-review", "completed"],
      [2, "self-review", "started"],
      [5, "self-review", "started"],
      [7, "self-review", "completed"],
    );
    expect(stage(result, "self-review")?.total).toBe(3 * 60_000);
    expect(stage(result, "self-review")?.spans).toHaveLength(2);
  });

  it("keeps an open task without a total", () => {
    const result = timing([0, "implement", "task-started", { task: "T1" }]);
    expect(task(result, "T1")).toEqual({
      id: "T1",
      spans: [{ start: at(0), end: null }],
      total: null,
      extra: null,
    });
    expect(result.stageTime).toBeNull();
  });

  it("keeps overlapping tasks apart from the stage time", () => {
    const result = timing(
      [0, "implement", "started"],
      [1, "implement", "task-started", { task: "T1" }],
      [2, "implement", "task-started", { task: "T2" }],
      [8, "implement", "task-done", { task: "T1", extra: ["a.ts", "b.ts"] }],
      [9, "implement", "task-done", { task: "T2" }],
      [10, "implement", "completed"],
    );
    expect(task(result, "T1")).toMatchObject({ total: 7 * 60_000, extra: ["a.ts", "b.ts"] });
    expect(task(result, "T2")).toMatchObject({ total: 7 * 60_000, extra: [] });
    expect(result.stageTime).toBe(10 * 60_000);
  });

  it("gives a skipped task no time", () => {
    const result = timing(
      [0, "implement", "task-started", { task: "T1" }],
      [1, "implement", "task-skipped", { task: "T1" }],
    );
    expect(task(result, "T1")).toEqual({ id: "T1", spans: [], total: null, extra: null });
  });

  it("counts a negative time as 0", () => {
    const result = timing([5, "plan", "started"], [1, "plan", "completed"]);
    expect(result.stageTime).toBe(0);
  });
});

describe("runOutcome", () => {
  const parse = (...rows: [minute: number, stage: string, action: string, more?: object][]) =>
    parseEvents(
      rows
        .map(([minute, stage, action, more]) => JSON.stringify({ ts: at(minute), stage, action, ...more }))
        .join("\n"),
    );

  it("collects review test results (last wins) and waived/closed reasons", () => {
    const parsed = parse(
      [0, "self-review", "started"],
      [1, "self-review", "completed", { ref: "30-self-review/01.json", tests: { exit: 1, ms: 3200, tree: "dirty" } }],
      [2, "self-review", "completed", { ref: "30-self-review/01.json", tests: { exit: 0, ms: 4100, tree: "clean" } }],
      [3, "cross-review", "completed", { ref: "40-cross-review/01.json", tests: "not-configured" }],
      [4, "run", "waived", { reason: "single reviewer" }],
      [5, "run", "closed", { reason: "non-strict review-integrity warnings: failed tests" }],
    );
    expect(parsed.bad).toBe(0);
    expect(runOutcome(parsed.events)).toEqual({
      tests: {
        "30-self-review/01.json": { exit: 0, ms: 4100, tree: "clean" },
        "40-cross-review/01.json": "not-configured",
      },
      notes: [
        { action: "waived", reason: "single reviewer", ts: at(4) },
        { action: "closed", reason: "non-strict review-integrity warnings: failed tests", ts: at(5) },
      ],
    });
  });

  it("drops an older test result when the last event of the review has none", () => {
    const ref = "30-self-review/01.json";
    const { events } = parse(
      [1, "self-review", "completed", { ref, tests: { exit: 1, ms: 3200, tree: "dirty" } }],
      [2, "self-review", "completed", { ref }],
    );
    expect(runOutcome(events).tests).toEqual({});
  });

  it("ignores malformed tests and reason without rejecting the event line", () => {
    const parsed = parse(
      [0, "self-review", "started"],
      [2, "self-review", "completed", { ref: "30-self-review/01.json", tests: 5 }],
      [3, "run", "closed", { reason: {} }],
    );
    expect(parsed.bad).toBe(0);
    expect(runTiming(parsed.events).stageTime).toBe(120_000);
    expect(runOutcome(parsed.events)).toEqual({ tests: {}, notes: [] });
  });
});
