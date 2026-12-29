/** The spans of a run's stages and tasks on one time axis, as SVG. */
import { cn } from "cn";
import { useEffect, useRef, useState } from "react";
import type { RunDetail, Span } from "../shared/types.ts";
import { formatDateTime, useNow } from "./common.tsx";
import { isActive, isIdle } from "./relay.tsx";
import { formatDuration, sentence } from "./text.ts";

/** A longer wait without a running stage or task is shortened. */
const MAX_GAP = 30 * 60 * 1000;

const LABEL_WIDTH = 112;
const COMPACT_LABEL_WIDTH = 92;
const COMPACT_BREAKPOINT = 480;
const PLOT_WIDTH = 600;
/** The least width for time, when there are breaks. */
const MIN_TIME_WIDTH = 360;
/** The least width for time on a narrow screen without breaks. */
const MIN_COMPACT_TIME_WIDTH = 140;
const BREAK_WIDTH = 60;
/** The length of a span that has no end and does not run. */
const STOPPED_WIDTH = 20;
const AXIS_HEIGHT = 24;
const ROW_HEIGHT = 26;
const BAR_HEIGHT = 14;
const MIN_TICK_GAP = 72;

const STEPS_MS = [
  10_000,
  30_000,
  60_000,
  2 * 60_000,
  5 * 60_000,
  10 * 60_000,
  15 * 60_000,
  30 * 60_000,
  60 * 60_000,
  2 * 60 * 60_000,
  4 * 60 * 60_000,
  6 * 60 * 60_000,
  12 * 60 * 60_000,
  24 * 60 * 60_000,
];

type Interval = [start: number, end: number];

interface Row {
  key: string;
  kind: "stage" | "task";
  label: string;
  name: string;
  /** The section of a task, for its link. */
  href?: string;
  spans: Span[];
}

interface Tick {
  ms: number;
  x: number;
  label: string;
  anchor: "start" | "middle" | "end";
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function localDay(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function formatTick(ms: number, withDate: boolean, withSeconds: boolean): string {
  const date = new Date(ms);
  const minutes = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  const time = withSeconds ? `${minutes}:${pad2(date.getSeconds())}` : minutes;
  return withDate ? `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${time}` : time;
}

const CHAR_WIDTH = 7.2;
const estimateWidth = (text: string) => text.length * CHAR_WIDTH + 10;

/** Map times to the axis. Each long gap between the intervals becomes a break of a fixed width. */
function axis(intervals: Interval[], boxWidth: number | null) {
  const segments: Interval[] = [];
  for (const [start, end] of [...intervals].sort((a, b) => a[0] - b[0])) {
    const last = segments.at(-1);
    if (last && start - last[1] <= MAX_GAP) last[1] = Math.max(last[1], end);
    else segments.push([start, end]);
  }
  const labelWidth =
    boxWidth !== null && boxWidth < COMPACT_BREAKPOINT ? COMPACT_LABEL_WIDTH : LABEL_WIDTH;
  const time = segments.reduce((total, [start, end]) => total + end - start, 0);
  const hasBreaks = segments.length > 1;
  const breaksWidth = (segments.length - 1) * BREAK_WIDTH;
  const minPlot = hasBreaks
    ? breaksWidth + MIN_TIME_WIDTH + STOPPED_WIDTH
    : MIN_COMPACT_TIME_WIDTH + STOPPED_WIDTH;
  const targetPlot = boxWidth !== null ? boxWidth - labelWidth : PLOT_WIDTH;
  const plotWidth = Math.max(targetPlot, minPlot);
  const totalWidth = labelWidth + plotWidth;
  const timeWidth = plotWidth - breaksWidth - STOPPED_WIDTH;
  const scale = time ? timeWidth / time : 0;

  let at = labelWidth;
  const placed = segments.map(([start, end]) => {
    const segWidth = (end - start) * scale;
    const segment = { start, end, x: at, endX: at + segWidth };
    at += segWidth + BREAK_WIDTH;
    return segment;
  });

  const breaks = placed.slice(1).map((segment, index) => ({
    x: segment.x - BREAK_WIDTH / 2,
    time: segment.start - placed[index]!.end,
  }));

  // Reserve horizontal bounds for break duration labels so time ticks never overlap them.
  const reserved: [number, number][] = breaks.map((gap) => {
    // Without the padding, so that a text such as "11h 45m" fits in BREAK_WIDTH.
    const w = formatDuration(gap.time).length * CHAR_WIDTH;
    return [gap.x - w / 2, gap.x + w / 2];
  });

  const ticks: Tick[] = [];
  const step =
    scale > 0
      ? (STEPS_MS.find((candidate) => candidate * scale >= MIN_TICK_GAP) ?? STEPS_MS.at(-1)!)
      : STEPS_MS[2]!;

  let lastDay = "";
  let occupiedRight = labelWidth - 1;

  const overlapsReserved = (left: number, right: number) =>
    reserved.some(([rLeft, rRight]) => left < rRight && right > rLeft);

  const tryAddTick = (
    ms: number,
    px: number,
    preferredAnchor: "start" | "middle" | "end",
    segRightLimit: number,
  ) => {
    const day = localDay(ms);
    const withDate = ticks.length === 0 || day !== lastDay;
    // Steps below a minute need seconds, or several labels have the same text.
    const label = formatTick(ms, withDate, step < 60_000);
    const w = estimateWidth(label);

    const candidates: ("start" | "middle" | "end")[] =
      preferredAnchor === "start"
        ? ["start"]
        : preferredAnchor === "end"
          ? ["end"]
          : px + w / 2 > segRightLimit
            ? ["end", "middle"]
            : ["middle", "end"];

    for (const anchor of candidates) {
      const left = anchor === "start" ? px : anchor === "end" ? px - w : px - w / 2;
      const right = left + w;
      if (left < labelWidth || right > totalWidth) continue;
      if (left <= occupiedRight) continue;
      if (overlapsReserved(left, right)) continue;
      ticks.push({ ms, x: px, label, anchor });
      occupiedRight = right;
      lastDay = day;
      return true;
    }
    return false;
  };

  for (let i = 0; i < placed.length; i++) {
    const segment = placed[i]!;
    const segRightLimit = i < placed.length - 1 ? segment.endX : totalWidth;
    tryAddTick(segment.start, segment.x, "start", segRightLimit);
    if (scale > 0 && segment.end > segment.start) {
      // Align interior ticks to local time multiples of step.
      const offsetMs = new Date(segment.start).getTimezoneOffset() * 60_000;
      const firstTick = Math.ceil((segment.start - offsetMs) / step) * step + offsetMs;
      for (let t = firstTick; t <= segment.end; t += step) {
        if (t <= segment.start) continue;
        const px = segment.x + (t - segment.start) * scale;
        tryAddTick(t, px, "middle", segRightLimit);
      }
      // If a single-segment run only got one tick so far, try the segment end so at least two labels appear.
      if (placed.length === 1 && ticks.length < 2) {
        tryAddTick(segment.end, segment.endX, "end", segRightLimit);
      }
    }
  }

  return {
    width: totalWidth,
    x(ms: number) {
      const segment = placed.filter((item) => item.start <= ms).at(-1) ?? placed[0]!;
      return segment.x + (ms - segment.start) * scale;
    },
    breaks,
    ticks,
  };
}

function rows(run: RunDetail): Row[] {
  const titles = new Map(run.planTasks.map((task) => [task.id, task.title]));
  return [
    ...run.timing.stages.map((stage) => ({
      key: stage.stage,
      kind: "stage" as const,
      label: sentence(stage.stage),
      name: sentence(stage.stage),
      spans: stage.spans,
    })),
    ...run.timing.tasks.map((task) => {
      const title = titles.get(task.id);
      return {
        key: task.id,
        kind: "task" as const,
        label: task.id,
        name: title ? `${task.id}: ${title}` : task.id,
        href: titles.has(task.id) ? `10-plan/${task.id}.md` : undefined,
        spans: task.spans,
      };
    }),
  ]
    .filter((row) => row.spans.length > 0)
    .sort((a, b) => Date.parse(a.spans[0]!.start) - Date.parse(b.spans[0]!.start));
}

export function Timeline({ run, onSelect }: { run: RunDetail; onSelect: (id: string) => void }) {
  const lines = rows(run);
  const active = isActive(run);
  const idle = isIdle(run);
  const live = active && !idle;
  const now = useNow(live && lines.some((row) => row.spans.some((span) => span.end === null)));
  const [shown, setShown] = useState("");
  const [boxWidth, setBoxWidth] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = (w: number) => {
      if (w > 0) setBoxWidth(Math.floor(w));
    };
    update(el.clientWidth);
    const observer = new ResizeObserver((entries) => {
      update(entries[0]?.contentRect.width ?? el.clientWidth);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [lines.length > 0]);

  if (lines.length === 0) return null;

  const lastMs = run.timing.last ? Date.parse(run.timing.last) : null;
  const interval = (span: Span): Interval => {
    const start = Date.parse(span.start);
    const end =
      span.end === null ? (live ? now : idle && lastMs !== null ? lastMs : start) : Date.parse(span.end);
    return [start, Math.max(start, end)];
  };
  const { width, x, breaks, ticks } = axis(
    lines.flatMap((row) => row.spans.map(interval)),
    boxWidth,
  );
  const height = AXIS_HEIGHT + lines.length * ROW_HEIGHT;

  let hasStage = false;
  let hasTask = false;
  let hasRunning = false;
  let hasNotFinished = false;
  for (const row of lines) {
    for (const span of row.spans) {
      if (span.end === null) {
        if (live) hasRunning = true;
        else hasNotFinished = true;
      } else if (row.kind === "stage") {
        hasStage = true;
      } else {
        hasTask = true;
      }
    }
  }
  const legend = [
    hasStage && { label: "Stage", color: "bg-bar-stage" },
    hasTask && { label: "Task", color: "bg-bar-task" },
    hasRunning && { label: "Running", color: "bg-baton" },
    hasNotFinished && { label: "Not finished", color: "bg-stopped" },
  ].filter((item): item is { label: string; color: string } => Boolean(item));

  return (
    <section aria-labelledby="timeline" className="mb-8 min-w-0">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 id="timeline" className="text-xl font-bold">
          Timeline
        </h2>
        {legend.length > 0 && (
          <ul
            aria-label="Timeline legend"
            className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground"
          >
            {legend.map(({ label, color }) => (
              <li key={label} className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className={cn("inline-block h-2.5 w-3.5 rounded-xs", color)} />
                <span>{label}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div ref={boxRef} className="overflow-x-auto pb-1">
        <svg
          width={width}
          height={height}
          role="group"
          aria-label="Timeline of stages and tasks"
          className="block text-xs"
        >
          <g aria-hidden="true">
            {ticks.map((tick) => (
              <g key={tick.ms} data-tick={tick.label}>
                <line
                  x1={tick.x}
                  x2={tick.x}
                  y1={AXIS_HEIGHT}
                  y2={height}
                  className="stroke-border"
                />
                <text
                  x={tick.x}
                  y={14}
                  textAnchor={tick.anchor}
                  className="fill-muted-foreground tabular-nums"
                >
                  {tick.label}
                </text>
              </g>
            ))}
            {breaks.map((gap) => (
              <g key={gap.x}>
                <line
                  x1={gap.x}
                  x2={gap.x}
                  y1={AXIS_HEIGHT}
                  y2={height}
                  strokeDasharray="3 3"
                  className="stroke-input"
                />
                <text x={gap.x} y={14} textAnchor="middle" className="fill-muted-foreground">
                  {formatDuration(gap.time)}
                </text>
              </g>
            ))}
          </g>
          {lines.map((row, index) => {
            const y = AXIS_HEIGHT + index * ROW_HEIGHT;
            return (
              <g key={row.key} data-row={row.key}>
                <line x1={0} x2={width} y1={y} y2={y} className="stroke-border" />
                <text x={0} y={y + ROW_HEIGHT / 2 + 4} className="fill-muted-foreground">
                  {row.label}
                </text>
                {row.spans.map((span) => {
                  const [start, end] = interval(span);
                  const open = span.end === null;
                  const running = open && live;
                  const parts = [
                    row.name,
                    `start ${formatDateTime(start)}`,
                    running ? "running now" : open ? "not finished" : `end ${formatDateTime(end)}`,
                  ];
                  if (!open || running) parts.push(`time ${formatDuration(end - start)}`);
                  const text = parts.join(", ");
                  const spanWidth = x(end) - x(start);
                  const barWidth =
                    open && !live
                      ? idle
                        ? Math.max(STOPPED_WIDTH, spanWidth)
                        : STOPPED_WIDTH
                      : Math.max(2, spanWidth);
                  const bar = (
                    <rect
                      x={x(start)}
                      y={y + (ROW_HEIGHT - BAR_HEIGHT) / 2}
                      width={barWidth}
                      height={BAR_HEIGHT}
                      rx={2}
                      className={cn(
                        running
                          ? "fill-baton"
                          : open
                            ? "fill-stopped"
                            : row.kind === "task"
                              ? "fill-bar-task"
                              : "fill-bar-stage",
                      )}
                    />
                  );
                  const events = {
                    onFocus: () => setShown(text),
                    onMouseEnter: () => setShown(text),
                  };
                  return row.href ? (
                    <a
                      key={span.start}
                      href={`#${row.href}`}
                      aria-label={text}
                      onClick={() => onSelect(row.href!)}
                      {...events}
                    >
                      <title>{text}</title>
                      {bar}
                    </a>
                  ) : (
                    <g key={span.start} role="img" tabIndex={0} aria-label={text} {...events}>
                      <title>{text}</title>
                      {bar}
                    </g>
                  );
                })}
              </g>
            );
          })}
        </svg>
      </div>
      <p aria-hidden="true" className="mt-1 text-muted-foreground tabular-nums">
        {shown || "Point at a bar, or move to it with Tab, to see its times."}
      </p>
    </section>
  );
}
