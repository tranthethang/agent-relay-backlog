/** The dependencies of a run's tasks, as SVG. An arrow goes from a task to the tasks after it. */
import { CheckIcon, CircleDashedIcon, CircleDotIcon, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import type { RunTask } from "../shared/types.ts";
import { sentence } from "./text.ts";

const WIDTH = 176;
const HEIGHT = 48;
const COLUMN_GAP = 40;
const ROW_GAP = 16;
const TITLE_LENGTH = 24;
/** Room for the focus outline at the edges of the scroll box. */
const PAD = 4;

export function taskIcon(status: string): [LucideIcon, string] {
  if (status === "done") return [CheckIcon, "text-done"];
  if (status === "in-progress") return [CircleDotIcon, "text-baton-ink"];
  return [CircleDashedIcon, "text-muted-foreground"];
}

interface Node {
  task: RunTask;
  deps: string[];
  column: number;
  row: number;
}

/**
 * Put each task in the column after the last of its dependencies. Returns nothing when the graph
 * says no more than the list, or when the tasks form a loop.
 */
function layout(tasks: RunTask[]): Node[] | undefined {
  const ids = new Set(tasks.map((task) => task.id));
  const nodes = tasks.map((task) => ({
    task,
    // A plan file can be wrong: skip an unknown task and the task itself.
    deps: [...new Set(task.deps)].filter((dep) => dep !== task.id && ids.has(dep)),
    column: 0,
    row: 0,
  }));
  const after = new Map<string, typeof nodes>(tasks.map((task) => [task.id, []]));
  for (const node of nodes) for (const dep of node.deps) after.get(dep)!.push(node);

  const edges = nodes.reduce((total, node) => total + node.deps.length, 0);
  const chain =
    edges === nodes.length - 1 &&
    nodes.every((node) => node.deps.length <= 1 && after.get(node.task.id)!.length <= 1);
  if (nodes.length < 2 || edges === 0) return;

  const waits = new Map(nodes.map((node) => [node, node.deps.length]));
  const ready = nodes.filter((node) => node.deps.length === 0);
  // The list grows while it is read. A task in a loop never gets into it.
  for (const node of ready) {
    for (const next of after.get(node.task.id)!) {
      next.column = Math.max(next.column, node.column + 1);
      waits.set(next, waits.get(next)! - 1);
      if (waits.get(next) === 0) ready.push(next);
    }
  }
  if (ready.length < nodes.length || chain) return;

  const used: number[] = [];
  for (const node of nodes) {
    node.row = used[node.column] ?? 0;
    used[node.column] = node.row + 1;
  }
  return nodes;
}

const left = (node: Node) => PAD + node.column * (WIDTH + COLUMN_GAP);
const top = (node: Node) => PAD + node.row * (HEIGHT + ROW_GAP);

/** An arrow past a column runs between two rows, so that no node hides it. */
function arrow(from: Node, to: Node): string {
  const [x1, y1] = [left(from) + WIDTH, top(from) + HEIGHT / 2];
  const [x2, y2] = [left(to), top(to) + HEIGHT / 2];
  const half = COLUMN_GAP / 2;
  if (to.column === from.column + 1) {
    return `M${x1} ${y1}C${x1 + half} ${y1} ${x2 - half} ${y2} ${x2} ${y2}`;
  }
  const lane = top(from.row < to.row ? from : to) + HEIGHT + ROW_GAP / 2;
  return (
    `M${x1} ${y1}C${x1 + half} ${y1} ${x1} ${lane} ${x1 + half} ${lane}` +
    `L${x2 - half} ${lane}C${x2} ${lane} ${x2 - half} ${y2} ${x2} ${y2}`
  );
}

const statusText = (status: string) => sentence(status.replaceAll("-", " ") || "no status");

const shorten = (title: string) => {
  const chars = [...title];
  return chars.length > TITLE_LENGTH ? `${chars.slice(0, TITLE_LENGTH - 1).join("")}…` : title;
};

export function TaskGraph({
  tasks,
  onSelect,
}: {
  tasks: RunTask[];
  onSelect: (id: string) => void;
}) {
  const nodes = layout(tasks);
  if (!nodes) return null;
  const byId = new Map(nodes.map((node) => [node.task.id, node]));
  const width = Math.max(...nodes.map(left)) + WIDTH + PAD;
  // The last gap is the lane below the lowest row.
  const height = Math.max(...nodes.map(top)) + HEIGHT + ROW_GAP;

  return (
    <div className="mb-4 overflow-x-auto">
      <svg
        width={width}
        height={height}
        role="group"
        aria-label="Task dependencies"
        className="block text-xs"
      >
        {nodes.flatMap((node) =>
          node.deps.map((dep) => {
            const [x, y] = [left(node), top(node) + HEIGHT / 2];
            return (
              <g key={`${dep} ${node.task.id}`} data-edge={`${dep} ${node.task.id}`}>
                <path d={arrow(byId.get(dep)!, node)} fill="none" className="stroke-input" />
                <path d={`M${x} ${y}l-7 -4v8z`} className="fill-input" />
              </g>
            );
          }),
        )}
        {nodes.map((node) => {
          const { id, title, status } = node.task;
          const [Icon, color] = taskIcon(status);
          const [x, y] = [left(node), top(node)];
          const href = `10-plan/${id}.md`;
          return (
            <a
              key={id}
              href={`#${href}`}
              aria-label={`${id}: ${title}, ${statusText(status)}`}
              onClick={() => onSelect(href)}
              data-column={node.column}
              className="group/node"
            >
              <title>{`${id}: ${title}`}</title>
              <rect
                x={x}
                y={y}
                width={WIDTH}
                height={HEIGHT}
                rx={8}
                className="fill-card stroke-border group-hover/node:fill-accent"
              />
              <Icon x={x + 10} y={y + 9} width={14} height={14} className={color} />
              <text x={x + 30} y={y + 20} className="fill-muted-foreground font-medium">
                {id}
              </text>
              <text
                x={x + WIDTH - 10}
                y={y + 20}
                textAnchor="end"
                className={cn(status === "done" ? "fill-done-ink" : "fill-muted-foreground")}
              >
                {statusText(status)}
              </text>
              <text x={x + 10} y={y + 38} className="fill-foreground">
                {shorten(title)}
              </text>
            </a>
          );
        })}
      </svg>
      <ul className="sr-only">
        {nodes.map(({ task, deps }) => (
          <li key={task.id}>
            {task.id} {deps.length ? `comes after ${deps.join(", ")}` : "comes first"}
          </li>
        ))}
      </ul>
    </div>
  );
}
