import { ChevronRightIcon } from "lucide-react";
import { cn } from "cn";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  IDLE_MS,
  LONG_TASK_MS,
  type Finding,
  type KnowledgeItem,
  type Review,
  type ReviewTests,
  type RunDetail,
  type RunNote,
  type RunResponse,
  type RunTask,
  type StageTiming,
  type TaskTiming,
} from "../shared/types.ts";
import {
  Alert,
  Copyable,
  formatDateTime,
  Inline,
  LifecycleTag,
  Problems,
  Questions,
  Status,
  StatusTag,
  Tag,
  useAnchor,
  useNow,
} from "./common.tsx";
import { useData, useTitle, type PageProps } from "./data.ts";
import { Markdown } from "./Markdown.tsx";
import {
  isActive,
  isFinished,
  isIdle,
  isStageCompleted,
  Leg,
  legs,
  Rounds,
  roundsOf,
  STAGES,
  type Stage,
} from "./relay.tsx";
import { formatDate, formatDuration, plural, sentence, withoutTitle } from "./text.ts";
import { TaskGraph, taskIcon } from "./TaskGraph.tsx";
import { Timeline } from "./Timeline.tsx";

const OVERVIEW = "10-plan/overview.md";
const planId = (task: RunTask) => `10-plan/${task.id}.md`;
const reportId = (task: RunTask) => `20-implement/${task.id}.md`;
const reviewId = (review: Review) =>
  `${review.kind === "self" ? "30-self-review" : "40-cross-review"}/${review.round}.md`;
const reviewRef = (review: Review) =>
  `${review.kind === "self" ? "30-self-review" : "40-cross-review"}/${review.round}.json`;
const knowledgeId = (item: KnowledgeItem) => `90-distill/knowledge/${item.file}`;
const reviewName = (review: Review) =>
  `${review.kind === "self" ? "Self-review" : "Cross-review"} ${review.round}`;

/**
 * A request to show a section. Each request is a new object, so the same section can be shown again.
 * The id "all" opens every task, and "none" closes them.
 */
interface Reveal {
  id: string;
}

const openCount = (review: Review) =>
  review.findings.filter((finding) => finding.status === "open").length;

/** The findings of one review, or of all rounds of a stage. */
function findingsText(...reviews: Review[]): string {
  const total = reviews.reduce((sum, review) => sum + review.findings.length, 0);
  if (total === 0) return "No findings";
  const open = reviews.reduce((sum, review) => sum + openCount(review), 0);
  return plural(total, "finding") + (open ? `, ${open} open` : "");
}

/**
 * The state of a review without a `completed` event, or "". `atry` writes its files with an empty
 * finding list when the review starts, so "No findings" would be wrong.
 */
function unfinished(run: RunDetail, review: Review): string {
  const stage = review.kind === "self" ? "self-review" : "cross-review";
  const timing = run.timing.stages.find((item) => item.stage === stage);
  if (!timing?.spans.some((span) => span.end === null)) return "";
  const last = run.reviews.filter((item) => item.kind === review.kind).at(-1);
  if (last?.round !== review.round) return "";
  return isActive(run) && !isIdle(run) ? "In progress" : "Not finished";
}

function reviewText(run: RunDetail, ...reviews: Review[]): string {
  const state = reviews.map((review) => unfinished(run, review)).find(Boolean);
  const found = findingsText(...reviews);
  if (!state) return found;
  return found === "No findings" ? state : `${state}, ${found}`;
}

function testsFailed(result: ReviewTests | undefined): boolean {
  return typeof result === "object" && result.exit !== 0;
}

type Translate = "ready" | "waiting";

const translateStage = (run: RunDetail, stage: Stage): Translate =>
  isStageCompleted(run, stage) ? "ready" : "waiting";

/** What a leg of the relay gave, and the section that shows it. */
function legSummary(
  run: RunDetail,
  stage: Stage,
): { text: string; id?: string; failedTests?: boolean } {
  if (stage === "plan") {
    return { text: run.approved ? "Approved" : "Not approved", id: OVERVIEW };
  }
  if (stage === "implement") {
    const { length } = run.planTasks;
    if (length === 0) return { text: "No tasks" };
    const done = run.planTasks.filter((task) => task.status === "done").length;
    return { text: `${done} of ${plural(length, "task")} done`, id: "tasks" };
  }
  const kind = stage === "self-review" ? "self" : "cross";
  const rounds = run.reviews.filter((review) => review.kind === kind);
  const last = rounds.at(-1);
  if (!last) return { text: "No review" };
  // A round without a result, such as a running one, keeps the result before it.
  const result = rounds.map((review) => run.outcome?.tests?.[reviewRef(review)]).filter(Boolean).at(-1);
  const shown = rounds.find((review) => openCount(review) > 0) ?? last;
  return { text: reviewText(run, ...rounds), id: reviewId(shown), failedTests: testsFailed(result) };
}

function StageTime({ timing, live }: { timing?: StageTiming; live: boolean }) {
  const open = timing?.spans.find((span) => span.end === null);
  const running = live && open !== undefined;
  const now = useNow(running);
  if (running) {
    const elapsed = Math.max(0, now - Date.parse(open.start));
    const total = (timing?.total ?? 0) + elapsed;
    return (
      <span className="block text-muted-foreground tabular-nums">
        {formatDuration(total)} (running)
      </span>
    );
  }
  return (
    <span className="block text-muted-foreground tabular-nums">
      {formatDuration(timing?.total ?? null)}
    </span>
  );
}

function RelayTrack({ run, live }: { run: RunDetail; live: boolean }) {
  const states = legs(run);
  return (
    <ol aria-label="Stages" className="grid grid-cols-2 gap-x-1.5 gap-y-5 sm:grid-cols-4">
      {STAGES.map((stage, index) => {
        const { text, id, failedTests } = legSummary(run, stage);
        const state = states[index]!;
        const stageTiming = run.timing.stages.find((item) => item.stage === stage);
        const body = (
          <>
            <Leg
              state={state}
              rounds={roundsOf(run, stage)}
              size="large"
              className="mx-1 mr-3 mb-2.5 h-3"
            />
            <span
              className={cn(
                "block font-semibold",
                state === "pending" && "font-medium text-muted-foreground",
              )}
            >
              {sentence(stage)}
              <Rounds count={roundsOf(run, stage)} />
              {state === "current" && <span className="sr-only"> (current stage)</span>}
            </span>
            <span className="block text-muted-foreground">{text}</span>
            {failedTests && (
              <span className="block font-medium text-destructive">Tests failed</span>
            )}
            <StageTime timing={stageTiming} live={live} />
          </>
        );
        return (
          <li key={stage} aria-current={state === "current" ? "step" : undefined}>
            {id ? (
              <a href={`#${id}`} className="block rounded-md hover:[&>span:nth-child(2)]:underline">
                {body}
              </a>
            ) : (
              body
            )}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The time of a task. A task in progress in an active run counts up from its open start.
 * Any other open span has no final time, so there is no data.
 */
function useTaskTime(task: RunTask, timing: TaskTiming | undefined, active: boolean) {
  const open = timing?.spans.find((span) => span.end === null);
  const running = active && task.status === "in-progress" && open !== undefined;
  const now = useNow(running);
  if (running) {
    const elapsed = Math.max(0, now - Date.parse(open.start));
    return { time: (timing?.total ?? 0) + elapsed, running };
  }
  return { time: open ? null : (timing?.total ?? null), running };
}

function TaskSize({ task, extra, time }: { task: RunTask; extra: string[] | null; time: string }) {
  return (
    <dl className="mb-5 flex flex-wrap gap-x-6 gap-y-1">
      {[
        ["Planned files", String(task.files.length)],
        ["Files outside the plan", extra ? String(extra.length) : "No data"],
        ["Time", time],
      ].map(([term, value]) => (
        <div key={term} className="flex gap-2">
          <dt className="text-muted-foreground">{term}</dt>
          <dd className="font-medium tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function FileList({ title, files }: { title: string; files: string[] }) {
  if (files.length === 0) return null;
  return (
    <div>
      <h4 className="mb-1.5 font-semibold">{title}</h4>
      <ul className="grid gap-1 text-xs text-muted-foreground">
        {files.map((file) => (
          <li key={file} className="wrap-anywhere">
            <code>{file}</code>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface TaskProps {
  task: RunTask;
  timing?: TaskTiming;
  /** The run still needs work. */
  active: boolean;
  only: boolean;
  translatePlan: Translate;
  translateReport: Translate;
  reveal?: Reveal;
}

function Task(props: TaskProps) {
  const { task, timing, active, only, translatePlan, translateReport, reveal } = props;
  // Show the work in hand. Keep the rest short.
  const [open, setOpen] = useState(only || task.status === "in-progress");
  const [tab, setTab] = useState(task.report && task.status === "done" ? "report" : "plan");
  const plan = planId(task);
  const report = reportId(task);
  useEffect(() => {
    if (!reveal) return;
    if (reveal.id === "none") setOpen(false);
    if ([plan, report, "all"].includes(reveal.id)) setOpen(true);
    if (reveal.id === plan) setTab("plan");
    if (reveal.id === report) setTab("report");
  }, [reveal, plan, report]);
  const title = `${task.id}: ${task.title}`;
  const { time, running } = useTaskTime(task, timing, active);
  const timeText = formatDuration(time) + (running ? " (running)" : "");

  return (
    <Collapsible id={plan} open={open} onOpenChange={setOpen} className="border-b">
      <h3 id={report}>
        <CollapsibleTrigger className="group/task flex w-full items-start gap-3 rounded-md py-3 text-left hover:bg-accent">
          <ChevronRightIcon
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-data-panel-open/task:rotate-90"
          />
          <span className="w-7 shrink-0 font-medium text-muted-foreground tabular-nums">
            {task.id}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[0.9375rem] font-semibold wrap-anywhere">{task.title}</span>
            <span className="block text-muted-foreground tabular-nums">
              {timeText}
              {time !== null && time > LONG_TASK_MS && (
                <span className="ml-2 font-medium text-foreground">Over 60 min</span>
              )}
            </span>
          </span>
          <StatusTag status={task.status} />
        </CollapsibleTrigger>
      </h3>
      <CollapsibleContent className="pt-1 pb-8 sm:pl-7">
        <TaskSize task={task} extra={timing?.extra ?? null} time={timeText} />
        <Tabs value={tab} onValueChange={(value) => setTab(String(value))} className="gap-5">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <TabsList aria-label={title}>
              <TabsTrigger value="plan" className="px-3">
                Plan
              </TabsTrigger>
              <TabsTrigger value="report" className="px-3">
                Report
              </TabsTrigger>
            </TabsList>
            {task.deps.length > 0 && (
              <span className="text-muted-foreground">After {task.deps.join(", ")}</span>
            )}
          </div>
          <TabsContent value="plan" className="grid gap-6">
            {task.plan ? (
              <Markdown translate={translatePlan}>
                {withoutTitle(task.plan, title, task.title)}
              </Markdown>
            ) : (
              <p className="text-muted-foreground">No plan for this task.</p>
            )}
            <FileList title="Planned files" files={task.files} />
            <FileList title="Files outside the plan" files={timing?.extra ?? []} />
          </TabsContent>
          <TabsContent value="report">
            {task.report ? (
              <Markdown translate={translateReport}>
                {withoutTitle(task.report, title, task.title)}
              </Markdown>
            ) : (
              <p className="text-muted-foreground">
                No report yet. The agent writes it when the task is done.
              </p>
            )}
          </TabsContent>
        </Tabs>
      </CollapsibleContent>
    </Collapsible>
  );
}

const SEVERITIES = ["high", "medium", "low"];

/** Open findings first, then by severity. An unknown severity goes last. */
function rank(finding: Finding): number {
  const at = SEVERITIES.indexOf(finding.severity);
  return (finding.status === "open" ? 0 : 10) + (at === -1 ? SEVERITIES.length : at);
}

function Findings({ findings }: { findings: Finding[] }) {
  return (
    <ul className="divide-y border-y">
      {[...findings]
        .sort((a, b) => rank(a) - rank(b))
        .map((finding, index) => (
          <li key={index} className="grid gap-x-4 gap-y-2 py-3.5 sm:grid-cols-[8.5rem_minmax(0,1fr)]">
            <div className="flex flex-wrap content-start items-center gap-1.5 sm:flex-col sm:items-start">
              <span className="font-medium">
                {finding.id}
                <span
                  className={cn(
                    "ml-2",
                    finding.severity === "high"
                      ? "text-destructive"
                      : "font-normal text-muted-foreground",
                  )}
                >
                  {sentence(finding.severity)}
                </span>
              </span>
              <StatusTag status={finding.status} />
            </div>
            <div className="min-w-0">
              <p className="max-w-[72ch] text-[0.9375rem] leading-relaxed wrap-anywhere">
                <Inline text={finding.evidence} />
              </p>
              {finding.file && (
                <code className="mt-1 block text-xs text-muted-foreground wrap-anywhere">
                  {finding.file + (finding.line === null ? "" : `:${finding.line}`)}
                </code>
              )}
            </div>
          </li>
        ))}
    </ul>
  );
}

function ReviewTestResult({ result }: { result?: ReviewTests }) {
  if (result === undefined) return null;
  if (result === "not-configured") {
    return <span className="text-muted-foreground">No test command</span>;
  }
  const duration = formatDuration(result.ms);
  if (result.exit === 0) {
    return <span className="text-muted-foreground tabular-nums">Tests passed · {duration}</span>;
  }
  return (
    <span className="font-medium text-destructive tabular-nums">
      Tests failed (exit {result.exit}) · {duration}
    </span>
  );
}

function ReviewSection({
  review,
  summary,
  tests,
  translate,
  reveal,
}: {
  review: Review;
  summary: string;
  tests?: ReviewTests;
  translate: Translate;
  reveal?: Reveal;
}) {
  const id = reviewId(review);
  // The findings above already say most of what the notes say.
  const [notes, setNotes] = useState(review.findings.length === 0);
  useEffect(() => {
    if (reveal?.id === id) setNotes(true);
  }, [reveal, id]);
  const tool = [review.tool, review.model].filter((part) => part && part !== "unknown").join(", ");
  return (
    <section id={id} className="grid gap-5 border-t pt-6">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h3 className="text-lg font-semibold">{reviewName(review)}</h3>
        <span className="text-muted-foreground">{summary}</span>
        <ReviewTestResult result={tests} />
        <span className="text-muted-foreground sm:ml-auto">{tool || "Unknown tool"}</span>
      </div>
      {review.findings.length > 0 && <Findings findings={review.findings} />}
      {review.unverified.length > 0 && (
        <div>
          <h4 className="mb-2 font-semibold">Assumptions to verify</h4>
          <ul className="grid gap-3">
            {review.unverified.map((item, index) => (
              <li key={index} className="max-w-[72ch] leading-relaxed">
                <span className="mr-2 font-medium">{item.id}</span>
                <StatusTag status={item.status} />
                <p className="mt-1">
                  <Inline text={item.claim} />
                </p>
                {item.evidence && (
                  <p className="text-muted-foreground">
                    <Inline text={item.evidence} />
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <Questions open={review.open} />
      {review.markdown.trim() && (
        <Collapsible open={notes} onOpenChange={setNotes}>
          <CollapsibleTrigger
            render={<Button variant="ghost" className="group/notes -ml-2.5" />}
          >
            <ChevronRightIcon
              aria-hidden="true"
              className="transition-transform group-data-panel-open/notes:rotate-90"
            />
            Review notes
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-3">
            <Markdown translate={translate}>
              {withoutTitle(review.markdown, "self", "cross", reviewName(review))}
            </Markdown>
          </CollapsibleContent>
        </Collapsible>
      )}
    </section>
  );
}

function Knowledge({
  item,
  translate,
  reveal,
}: {
  item: KnowledgeItem;
  translate: Translate;
  reveal?: Reveal;
}) {
  // An item without a valid file has no address.
  const id = item.file ? knowledgeId(item) : undefined;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (id && reveal?.id === id) setOpen(true);
  }, [reveal, id]);
  // The section is last on the page, so a closed item can be too low to reach the top. Scroll once
  // more when it is open, but not when a person opens it again.
  const shown = useRef<Reveal>(undefined);
  useEffect(() => {
    if (!open || !id || reveal?.id !== id || shown.current === reveal) return;
    shown.current = reveal;
    document.getElementById(id)?.scrollIntoView?.();
  }, [open, reveal, id]);
  return (
    <Collapsible id={id} open={open} onOpenChange={setOpen} className="border-b">
      <h3>
        <CollapsibleTrigger className="group/item flex w-full items-start gap-3 rounded-md py-3 text-left hover:bg-accent">
          <ChevronRightIcon
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-data-panel-open/item:rotate-90"
          />
          <span className="w-7 shrink-0 font-medium text-muted-foreground tabular-nums">
            {item.id}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[0.9375rem] font-semibold wrap-anywhere">{item.title}</span>
            <span className="block text-muted-foreground">{item.origin}</span>
          </span>
          {item.type && <Tag tone="muted">{sentence(item.type)}</Tag>}
        </CollapsibleTrigger>
      </h3>
      <CollapsibleContent className="grid gap-6 pt-1 pb-8 sm:pl-7">
        {item.markdown ? (
          <Markdown translate={translate}>{withoutTitle(item.markdown, item.title)}</Markdown>
        ) : (
          <p className="text-muted-foreground">No text for this item.</p>
        )}
        <FileList title="Scope" files={item.scope} />
        <FileList title="Evidence" files={item.evidence} />
      </CollapsibleContent>
    </Collapsible>
  );
}

/** The id of the section at the top of the window. */
function useCurrentSection(ids: string[]): string {
  const [current, setCurrent] = useState("");
  const key = ids.join("\n");
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const visible = new Set<string>();
    const list = key.split("\n");
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id);
          else visible.delete(entry.target.id);
        }
        const first = list.find((id) => visible.has(id));
        if (first) setCurrent(first);
      },
      { rootMargin: "-96px 0px -60% 0px" },
    );
    for (const id of list) {
      const element = document.getElementById(id);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [key]);
  return current;
}

function RunTimes({ timing }: { timing: RunDetail["timing"] }) {
  const calendar =
    timing.first && timing.last ? Date.parse(timing.last) - Date.parse(timing.first) : null;
  return (
    <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
      <dl className="flex flex-wrap gap-x-6 gap-y-1">
        {[
          ["Stage time", timing.stageTime],
          ["Calendar time", calendar],
        ].map(([term, time]) => (
          <div key={term} className="flex gap-2">
            <dt className="text-muted-foreground">{term}</dt>
            <dd className="font-medium tabular-nums">{formatDuration(time as number | null)}</dd>
          </div>
        ))}
      </dl>
      <p className="text-muted-foreground">Both are elapsed time, not working time.</p>
    </div>
  );
}

function Outline({ run, onSelect }: { run: RunDetail; onSelect: (id: string) => void }) {
  const current = useCurrentSection([
    OVERVIEW,
    ...run.planTasks.map(planId),
    ...run.reviews.map(reviewId),
    ...run.knowledge.map(knowledgeId),
  ]);
  const item = (id: string, children: ReactNode) => (
    <li key={id}>
      <a
        href={`#${id}`}
        aria-current={current === id ? "location" : undefined}
        onClick={() => onSelect(id)}
        className="flex items-start gap-2 rounded-md px-2 py-1.5 leading-snug text-muted-foreground hover:bg-accent hover:text-foreground aria-[current]:bg-secondary aria-[current]:font-medium aria-[current]:text-foreground"
      >
        {children}
      </a>
    </li>
  );
  return (
    <nav
      aria-label="On this page"
      className="sticky top-[calc(var(--header)+1.5rem)] hidden max-h-[calc(100dvh-var(--header)-3rem)] self-start overflow-y-auto p-0.5 lg:block"
    >
      <ul className="grid gap-0.5">
        {item(OVERVIEW, "Plan")}
        {run.planTasks.map((task) => {
          const [Icon, color] = taskIcon(task.status);
          return item(
            planId(task),
            <>
              <Icon aria-hidden="true" className={cn("mt-0.5 size-3.5 shrink-0", color)} />
              <span className="min-w-0">
                {task.id} {task.title}
              </span>
            </>,
          );
        })}
        {run.reviews.map((review) => {
          const open = openCount(review);
          return item(
            reviewId(review),
            <>
              <span className="flex-1">{reviewName(review)}</span>
              {open > 0 && <Tag tone="baton">{open} open</Tag>}
            </>,
          );
        })}
        {run.knowledge
          .filter((entry) => entry.file)
          .map((entry) =>
            item(
              knowledgeId(entry),
              <span className="min-w-0 wrap-anywhere">Knowledge: {entry.title || entry.file}</span>,
            ),
          )}
      </ul>
    </nav>
  );
}

function RunNotes({ notes }: { notes: RunNote[] }) {
  if (notes.length === 0) return null;
  return (
    <ul className="grid gap-1 text-muted-foreground">
      {notes.map((note, index) => (
        <li key={index} className="wrap-anywhere">
          <span className="font-medium text-foreground">
            {note.action === "waived" ? "Review waived: " : "Closed with a note: "}
          </span>
          {note.reason}
        </li>
      ))}
    </ul>
  );
}

/** Draw the page again when an open run becomes idle, so that every part changes at the same time. */
function useIdleDeadline(run: RunDetail | undefined): void {
  const [, redraw] = useState(0);
  const last = run && isActive(run) ? run.timing.last : null;
  useEffect(() => {
    if (!last) return;
    const wait = Date.parse(last) + IDLE_MS + 1 - Date.now();
    if (wait <= 0) return;
    const timer = setTimeout(() => redraw((value) => value + 1), wait);
    return () => clearTimeout(timer);
  }, [last]);
}

export function RunPage(props: PageProps & { name: string }) {
  const path = `/api/projects/${props.projectId}/runs/${props.name}`;
  const { data, error } = useData<RunResponse>(path, props.version);
  const [reveal, setReveal] = useState<Reveal>();
  const show = useCallback((id: string) => setReveal({ id }), []);
  useAnchor(data !== undefined, show);
  useTitle(data?.run.title, props.projectName);
  useIdleDeadline(data?.run);
  if (!data) return <Status error={error} />;
  const { run } = data;
  const { planTasks, reviews, knowledge } = run;
  const tests = run.outcome?.tests ?? {};
  const notes = run.outcome?.notes ?? [];
  const idle = isIdle(run);
  const live = isActive(run) && !idle;
  return (
    <article>
      <header className="grid gap-3">
        <h1 className="max-w-[40ch] text-2xl leading-tight font-bold sm:text-[1.75rem]">
          {run.title}
        </h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <LifecycleTag lifecycle={run.lifecycle} />
          <time className="text-muted-foreground tabular-nums">{formatDate(run.ymd)}</time>
          <Copyable value={run.name} label="Copy run name" />
        </div>
        <RunTimes timing={run.timing} />
        {idle && run.timing.last && (
          <p className="text-muted-foreground tabular-nums">
            No activity since {formatDateTime(Date.parse(run.timing.last))}
          </p>
        )}
        <RunNotes notes={notes} />
        {error && <Alert>{error}</Alert>}
        <Problems problems={run.problems} />
      </header>
      <div className="my-8">
        <RelayTrack run={run} live={live} />
      </div>
      <Timeline run={run} onSelect={show} />
      <div className="grid gap-10 border-t pt-8 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-14">
        <Outline run={run} onSelect={show} />
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-14">
          <section id={OVERVIEW}>
            <h2 className="mb-4 text-xl font-bold">Plan</h2>
            {run.overview ? (
              <Markdown translate={translateStage(run, "plan")}>
                {withoutTitle(run.overview, "Overview", "Plan", run.title)}
              </Markdown>
            ) : (
              <p className="text-muted-foreground">No plan yet.</p>
            )}
          </section>
          <section id="tasks">
            <div className="mb-2 flex items-center justify-between gap-4">
              <h2 className="text-xl font-bold">Tasks</h2>
              {planTasks.length > 1 && (
                <div className="flex gap-1">
                  <Button variant="ghost" size="sm" onClick={() => show("all")}>
                    Expand all
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => show("none")}>
                    Collapse all
                  </Button>
                </div>
              )}
            </div>
            <TaskGraph tasks={planTasks} onSelect={show} />
            {planTasks.length === 0 ? (
              <p className="text-muted-foreground">No tasks yet.</p>
            ) : (
              <div className="border-t">
                {planTasks.map((task) => (
                  <Task
                    key={task.id}
                    task={task}
                    timing={run.timing.tasks.find((item) => item.id === task.id)}
                    active={live}
                    only={planTasks.length === 1}
                    translatePlan={translateStage(run, "plan")}
                    translateReport={translateStage(run, "implement")}
                    reveal={reveal}
                  />
                ))}
              </div>
            )}
          </section>
          <section className="grid gap-10">
            <h2 className="-mb-5 text-xl font-bold">Reviews</h2>
            {reviews.length === 0 && <p className="text-muted-foreground">No reviews yet.</p>}
            {reviews.map((review) => (
              <ReviewSection
                key={reviewId(review)}
                review={review}
                summary={reviewText(run, review)}
                tests={tests[reviewRef(review)]}
                translate={translateStage(run, review.kind === "self" ? "self-review" : "cross-review")}
                reveal={reveal}
              />
            ))}
          </section>
          {knowledge.length > 0 && (
            <section>
              <h2 className="mb-2 text-xl font-bold">Knowledge</h2>
              <div className="border-t">
                {knowledge.map((item, index) => (
                  <Knowledge
                    key={item.file || index}
                    item={item}
                    translate={isFinished(run) ? "ready" : "waiting"}
                    reveal={reveal}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </article>
  );
}
