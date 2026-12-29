/** The spans of a run's stages and tasks on one time axis, as SVG. */
import { cn } from "cn";
import { useState } from "react";
import type { RunDetail, Span } from "../shared/types.ts";
import { formatDateTime, useNow } from "./common.tsx";
import { isActive, isIdle } from "./relay.tsx";
import { formatDuration, sentence } from "./text.ts";

/** A longer wait without a running stage or task is shortened. */
const MAX_GAP = 30 * 60 * 1000;

const LABEL_WIDTH = 112;
const PLOT_WIDTH = 600;
/** The least width for time, when there are many breaks. */
const MIN_TIME_WIDTH = 360;
const BREAK_WIDTH = 60;
/** The length of a span that has no end and does not run. */
const STOPPED_WIDTH = 20;
const AXIS_HEIGHT = 20;
const ROW_HEIGHT = 26;
const BAR_HEIGHT = 14;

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

/** Map times to the axis. Each long gap between the intervals becomes a break of a fixed width. */
function axis(intervals: Interval[]) {
  const segments: Interval[] = [];
  for (const [start, end] of [...intervals].sort((a, b) => a[0] - b[0])) {
    const last = segments.at(-1);
    if (last && start - last[1] <= MAX_GAP) last[1] = Math.max(last[1], end);
    else segments.push([start, end]);
  }
  const time = segments.reduce((total, [start, end]) => total + end - start, 0);
  const breaks = (segments.length - 1) * BREAK_WIDTH;
  const width = Math.max(PLOT_WIDTH, breaks + MIN_TIME_WIDTH + STOPPED_WIDTH);
  const scale = time ? (width - breaks - STOPPED_WIDTH) / time : 0;
  let at = LABEL_WIDTH;
  const placed = segments.map(([start, end]) => {
    const segment = { start, end, x: at };
    at += (end - start) * scale + BREAK_WIDTH;
    return segment;
  });
  return {
    width: LABEL_WIDTH + width,
    x(ms: number) {
      const segment = placed.filter((item) => item.start <= ms).at(-1) ?? placed[0]!;
      return segment.x + (ms - segment.start) * scale;
    },
    breaks: placed.slice(1).map((segment, index) => ({
      x: segment.x - BREAK_WIDTH / 2,
      time: segment.start - placed[index]!.end,
    })),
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
  if (lines.length === 0) return null;

  const lastMs = run.timing.last ? Date.parse(run.timing.last) : null;
  const interval = (span: Span): Interval => {
    const start = Date.parse(span.start);
    const end =
      span.end === null ? (live ? now : idle && lastMs !== null ? lastMs : start) : Date.parse(span.end);
    return [start, Math.max(start, end)];
  };
  const { width, x, breaks } = axis(lines.flatMap((row) => row.spans.map(interval)));
  const height = AXIS_HEIGHT + lines.length * ROW_HEIGHT;

  return (
    <section aria-labelledby="timeline" className="mb-8 min-w-0">
      <h2 id="timeline" className="mb-3 text-xl font-bold">
        Timeline
      </h2>
      <div className="overflow-x-auto pb-1">
        <svg
          width={width}
          height={height}
          role="group"
          aria-label="Timeline of stages and tasks"
          className="block text-xs"
        >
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
              <text x={gap.x} y={12} textAnchor="middle" className="fill-muted-foreground">
                {formatDuration(gap.time)}
              </text>
            </g>
          ))}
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
