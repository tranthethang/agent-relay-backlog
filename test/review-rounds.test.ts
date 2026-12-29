import { describe, expect, it } from "vitest";
import { inCompletionOrder, type RunEvent } from "../src/server/timing.ts";
import type { Review, RunSummary } from "../src/shared/types.ts";
import { legs, shownStage } from "../src/web/relay.tsx";

const run = (lifecycle: string, stage: string, self: number, cross: number) =>
  ({ lifecycle, stage, rounds: { self, cross } }) as RunSummary;

describe("review rounds", () => {
  it("keeps cross-review done after a later self-review", () => {
    const closed = run("closed", "self-review", 2, 1);
    expect(legs(closed)).toEqual(["done", "done", "done", "done"]);
    expect(shownStage(closed)).toBe("cross-review");
  });

  it("shows the running stage of an active run", () => {
    const active = run("reviewing", "self-review", 2, 1);
    expect(legs(active)).toEqual(["done", "done", "current", "done"]);
    expect(shownStage(active)).toBe("self-review");
  });

  it("leaves cross-review pending without a round", () => {
    expect(legs(run("closed", "self-review", 1, 0))).toEqual(["done", "done", "done", "pending"]);
  });

  it("orders reviews by completion, with an unfinished one last", () => {
    const review = (kind: Review["kind"], round: string) => ({ kind, round }) as Review;
    const done = (ref: string, ts: number): RunEvent => ({
      ts,
      ref,
      stage: "",
      action: "completed",
      task: "",
      extra: [],
    });
    const ordered = inCompletionOrder(
      [review("self", "01"), review("self", "02"), review("cross", "01"), review("cross", "02")],
      [
        done("30-self-review/01.json", 1),
        done("40-cross-review/01.json", 2),
        done("30-self-review/02.json", 3),
      ],
    );
    expect(ordered.map(({ kind, round }) => `${kind} ${round}`)).toEqual([
      "self 01",
      "cross 01",
      "self 02",
      "cross 02",
    ]);
  });
});
