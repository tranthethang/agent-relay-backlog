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

/** A closed or abandoned run. An unknown run is neither finished nor active. */
export const isFinished = (run: Pick<RunSummary, "lifecycle">): boolean =>
  FINISHED.has(run.lifecycle);

type LegRun = Pick<RunSummary, "lifecycle" | "stage" | "rounds">;

export const roundsOf = (run: Pick<RunSummary, "rounds">, stage: string): number =>
  stage === "self-review" ? run.rounds.self : stage === "cross-review" ? run.rounds.cross : 0;

/**
 * `run.stage` is the stage of the last event, so a second self-review moves it back from
 * cross-review. A finished run shows the furthest stage it reached.
 */
export function shownStage(run: LegRun): string {
  if (isActive(run)) return run.stage;
  const at = STAGES.indexOf(run.stage as Stage);
  return STAGES.slice(at + 1).filter((stage) => roundsOf(run, stage) > 0).at(-1) ?? run.stage;
}

export function legs(run: LegRun): LegState[] {
  const at = STAGES.indexOf(run.stage as Stage);
  return STAGES.map((stage, index) => {
    if (index > at && roundsOf(run, stage) === 0) return "pending";
    if (run.lifecycle === "abandoned") return "stopped";
    return isActive(run) && index === at ? "current" : "done";
  });
}

/**
 * Text that no agent changes now can be translated. A stage that starts again is not completed.
 * With stage events, legs() does not help: it shows a completed stage as "current".
 */
export function isStageCompleted(run: LegRun & { timing: Pick<RunTiming, "stages"> }, stage: Stage) {
  if (isFinished(run)) return true;
  const timed = run.timing.stages.filter((item) => item.spans.length > 0);
  if (timed.length === 0) return legs(run)[STAGES.indexOf(stage)] === "done";
  const last = timed.find((item) => item.stage === stage)?.spans.at(-1);
  return last !== undefined && last.end !== null;
}

export const LEG_COLOR: Record<LegState, string> = {
  done: "bg-done",
  current: "bg-baton",
  stopped: "bg-stopped",
  pending: "bg-track",
};

/** A stage with more rounds has more layers, like a health bar. The label gives the true count. */
const MAX_LAYERS = 3;

/** Back layers, the farthest first. */
const BEHIND = {
  large: ["translate-x-2 -translate-y-2 opacity-35", "translate-x-1 -translate-y-1 opacity-60"],
  small: ["translate-x-1 -translate-y-1 opacity-35", "translate-x-0.5 -translate-y-0.5 opacity-60"],
};

export function Leg({
  state,
  rounds,
  size,
  className,
}: {
  state: LegState;
  rounds: number;
  size: keyof typeof BEHIND;
  className?: string;
}) {
  const layers = Math.min(rounds, MAX_LAYERS);
  const behind = layers > 1 ? BEHIND[size].slice(MAX_LAYERS - layers) : [];
  // The earlier rounds of a running stage are done.
  const back = state === "current" ? "done" : state;
  const edge = behind.length > 0 && "ring-1 ring-background";
  return (
    <span aria-hidden="true" className={cn("relative block", className)}>
      {behind.map((place) => (
        <span key={place} className={cn("absolute inset-0 -skew-x-12", LEG_COLOR[back], place)} />
      ))}
      <span className={cn("absolute inset-0 -skew-x-12", LEG_COLOR[state], edge)} />
    </span>
  );
}

/** "×2" after a stage name, from the second round. */
export function Rounds({ count }: { count: number }) {
  if (count < 2) return null;
  return (
    <>
      <span aria-hidden="true" className="ml-1.5 font-medium text-muted-foreground tabular-nums">
        ×{count}
      </span>
      <span className="sr-only">, {count} rounds</span>
    </>
  );
}

/** The small track for a table row. The text beside it names the stage. */
export function Track({ run, className }: { run: RunSummary; className?: string }) {
  return (
    <span aria-hidden="true" className={cn("inline-flex shrink-0 gap-1.5", className)}>
      {legs(run).map((state, index) => (
        <Leg
          key={index}
          state={state}
          rounds={roundsOf(run, STAGES[index]!)}
          size="small"
          className="h-2.5 w-4"
        />
      ))}
    </span>
  );
}
