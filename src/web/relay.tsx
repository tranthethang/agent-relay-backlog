/** The relay track: how far a run got, as four legs. */
import { cn } from "cn";
import { IDLE_MS, type RunSummary, type RunTiming } from "../shared/types.ts";

export const STAGES = ["plan", "implement", "self-review", "cross-review"] as const;
export type Stage = (typeof STAGES)[number];
export type LegState = "done" | "current" | "stopped" | "pending";

const FINISHED = new Set(["closed", "abandoned"]);

/** A run that still needs work. A run without a lifecycle is unknown, so it is not active. */
export const isActive = (run: Pick<RunSummary, "lifecycle">): boolean =>
  run.lifecycle !== "" && !FINISHED.has(run.lifecycle);

/** An active run whose last event is older than IDLE_MS. */
export const isIdle = (
  run: Pick<RunSummary, "lifecycle"> & { timing: Pick<RunTiming, "last"> },
  now = Date.now(),
): boolean =>
  isActive(run) && Boolean(run.timing.last) && now - Date.parse(run.timing.last!) > IDLE_MS;

export function legs(run: Pick<RunSummary, "lifecycle" | "stage">): LegState[] {
  const at = STAGES.indexOf(run.stage as Stage);
  return STAGES.map((_, index) => {
    if (index > at) return "pending";
    if (run.lifecycle === "abandoned") return "stopped";
    return isActive(run) && index === at ? "current" : "done";
  });
}

export const LEG_COLOR: Record<LegState, string> = {
  done: "bg-done",
  current: "bg-baton",
  stopped: "bg-stopped",
  pending: "bg-track",
};

/** The small track for a table row. The text beside it names the stage. */
export function Track({ run, className }: { run: RunSummary; className?: string }) {
  return (
    <span aria-hidden="true" className={cn("inline-flex shrink-0 gap-0.5", className)}>
      {legs(run).map((state, index) => (
        <span key={index} className={cn("h-2.5 w-4 -skew-x-12", LEG_COLOR[state])} />
      ))}
    </span>
  );
}
