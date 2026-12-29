/**
 * Derive the timing of one run from its events. Stage time follows `stageTimes` in
 * `src/core/stats.ts` of agent-relay.
 */
import type { RunTiming, Span, StageTiming, TaskTiming } from "../shared/types.ts";

export interface RunEvent {
  /** Milliseconds since the epoch. */
  ts: number;
  stage: string;
  action: string;
  task: string;
  extra: string[];
}

export interface ParsedEvents {
  events: RunEvent[];
  /** The number of lines that were skipped. */
  bad: number;
  /** The line number of the first skipped line, or 0. */
  firstBad: number;
}

const ISO_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d/;

function parseLine(line: string): RunEvent | undefined {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (typeof value !== "object" || value === null) return undefined;
  const { ts, stage, action, task, extra } = value as Record<string, unknown>;
  if (typeof ts !== "string" || !ISO_TIME.test(ts) || Number.isNaN(Date.parse(ts))) return undefined;
  if (typeof stage !== "string" || !stage || typeof action !== "string" || !action) return undefined;
  return {
    ts: Date.parse(ts),
    stage,
    action,
    task: typeof task === "string" ? task : "",
    extra: Array.isArray(extra) ? extra.filter((item) => typeof item === "string") : [],
  };
}

export function parseEvents(content: string): ParsedEvents {
  const events: RunEvent[] = [];
  let bad = 0;
  let firstBad = 0;
  for (const [index, line] of content.split("\n").entries()) {
    if (!line.trim()) continue;
    const event = parseLine(line);
    if (event) events.push(event);
    else {
      bad++;
      firstBad ||= index + 1;
    }
  }
  return { events, bad, firstBad };
}

interface Track {
  spans: [start: number, end: number][];
  open?: number;
}

const iso = (ms: number): string => new Date(ms).toISOString();

const sum = (values: number[]): number | null =>
  values.length ? values.reduce((total, value) => total + value, 0) : null;

function finish(track: Track, end: number): void {
  if (track.open === undefined) return;
  track.spans.push([track.open, end]);
  track.open = undefined;
}

function timed(track: Track): { spans: Span[]; total: number | null } {
  const spans: Span[] = track.spans.map(([start, end]) => ({ start: iso(start), end: iso(end) }));
  if (track.open !== undefined) spans.push({ start: iso(track.open), end: null });
  return { spans, total: sum(track.spans.map(([start, end]) => Math.max(0, end - start))) };
}

function entry<T extends Track>(map: Map<string, T>, key: string, create: () => T): T {
  let value = map.get(key);
  if (!value) map.set(key, (value = create()));
  return value;
}

export function runTiming(events: RunEvent[]): RunTiming {
  const stages = new Map<string, Track>();
  const tasks = new Map<string, Track & { extra: Set<string> | null }>();
  let first = Infinity;
  let last = -Infinity;
  for (const { ts, stage, action, task, extra } of events) {
    first = Math.min(first, ts);
    last = Math.max(last, ts);
    if (action === "started" || action === "completed") {
      const track = entry(stages, stage, () => ({ spans: [] }));
      if (action === "started") track.open = ts;
      else finish(track, ts);
      continue;
    }
    if (!task || !["task-started", "task-done", "task-skipped"].includes(action)) continue;
    const track = entry(tasks, task, () => ({ spans: [], extra: null }));
    if (action === "task-started") {
      track.open = ts;
    } else if (action === "task-done") {
      finish(track, ts);
      track.extra = new Set([...(track.extra ?? []), ...extra]);
    } else {
      // A skipped task has no time.
      track.spans = [];
      track.open = undefined;
      track.extra = null;
    }
  }
  const stageTimings: StageTiming[] = [...stages]
    .map(([stage, track]) => ({ stage, ...timed(track) }))
    .filter((timing) => timing.spans.length);
  const taskTimings: TaskTiming[] = [...tasks].map(([id, track]) => ({
    id,
    ...timed(track),
    extra: track.extra && [...track.extra],
  }));
  return {
    stages: stageTimings,
    tasks: taskTimings,
    stageTime: sum(stageTimings.flatMap(({ total }) => (total === null ? [] : [total]))),
    first: events.length ? iso(first) : null,
    last: events.length ? iso(last) : null,
  };
}
