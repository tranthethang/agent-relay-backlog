import {
  CheckIcon,
  ChevronRightIcon,
  CircleDashedIcon,
  CircleDotIcon,
  type LucideIcon,
} from "lucide-react";
import { cn } from "cn";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Finding, Review, RunDetail, RunResponse, RunTask } from "../shared/types.ts";
import {
  Alert,
  Copyable,
  Inline,
  LifecycleTag,
  Problems,
  Questions,
  Status,
  StatusTag,
  Tag,
  useAnchor,
} from "./common.tsx";
import { useData, useTitle, type PageProps } from "./data.ts";
import { Markdown } from "./Markdown.tsx";
import { LEG_COLOR, legs, STAGES, type Stage } from "./relay.tsx";
import { formatDate, plural, sentence, withoutTitle } from "./text.ts";

const OVERVIEW = "10-plan/overview.md";
const planId = (task: RunTask) => `10-plan/${task.id}.md`;
const reportId = (task: RunTask) => `20-implement/${task.id}.md`;
const reviewId = (review: Review) =>
  `${review.kind === "self" ? "30-self-review" : "40-cross-review"}/${review.round}.md`;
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

function findingsText(review: Review): string {
  if (review.findings.length === 0) return "No findings";
  const open = openCount(review);
  return plural(review.findings.length, "finding") + (open ? `, ${open} open` : "");
}

/** What a leg of the relay gave, and the section that shows it. */
function legSummary(run: RunDetail, stage: Stage): { text: string; id?: string } {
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
  const last = run.reviews.filter((review) => review.kind === kind).at(-1);
  return last ? { text: findingsText(last), id: reviewId(last) } : { text: "No review" };
}

function RelayTrack({ run }: { run: RunDetail }) {
  const states = legs(run);
  return (
    <ol aria-label="Stages" className="grid grid-cols-2 gap-x-1.5 gap-y-5 sm:grid-cols-4">
      {STAGES.map((stage, index) => {
        const { text, id } = legSummary(run, stage);
        const state = states[index]!;
        const body = (
          <>
            <span
              aria-hidden="true"
              className={cn("mx-1 mb-2.5 block h-3 -skew-x-12", LEG_COLOR[state])}
            />
            <span
              className={cn(
                "block font-semibold",
                state === "pending" && "font-medium text-muted-foreground",
              )}
            >
              {sentence(stage)}
              {state === "current" && <span className="sr-only"> (current stage)</span>}
            </span>
            <span className="block text-muted-foreground">{text}</span>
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

function taskIcon(status: string): [LucideIcon, string] {
  if (status === "done") return [CheckIcon, "text-done"];
  if (status === "in-progress") return [CircleDotIcon, "text-baton-ink"];
  return [CircleDashedIcon, "text-muted-foreground"];
}

function Task({ task, only, reveal }: { task: RunTask; only: boolean; reveal?: Reveal }) {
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
          <span className="min-w-0 flex-1 text-[0.9375rem] font-semibold">{task.title}</span>
          <StatusTag status={task.status} />
        </CollapsibleTrigger>
      </h3>
      <CollapsibleContent className="pt-1 pb-8 sm:pl-7">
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
              <Markdown>{withoutTitle(task.plan, title, task.title)}</Markdown>
            ) : (
              <p className="text-muted-foreground">No plan for this task.</p>
            )}
            {task.files.length > 0 && (
              <div>
                <h4 className="mb-1.5 font-semibold">Planned files</h4>
                <ul className="grid gap-1 text-xs text-muted-foreground">
                  {task.files.map((file) => (
                    <li key={file} className="wrap-anywhere">
                      <code>{file}</code>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </TabsContent>
          <TabsContent value="report">
            {task.report ? (
              <Markdown>{withoutTitle(task.report, title, task.title)}</Markdown>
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

function ReviewSection({ review, reveal }: { review: Review; reveal?: Reveal }) {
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
        <span className="text-muted-foreground">{findingsText(review)}</span>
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
            <Markdown>{withoutTitle(review.markdown, "self", "cross", reviewName(review))}</Markdown>
          </CollapsibleContent>
        </Collapsible>
      )}
    </section>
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

function Outline({ run, onSelect }: { run: RunDetail; onSelect: (id: string) => void }) {
  const current = useCurrentSection([
    OVERVIEW,
    ...run.planTasks.map(planId),
    ...run.reviews.map(reviewId),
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
      </ul>
    </nav>
  );
}

export function RunPage(props: PageProps & { name: string }) {
  const path = `/api/projects/${props.projectId}/runs/${props.name}`;
  const { data, error } = useData<RunResponse>(path, props.version);
  const [reveal, setReveal] = useState<Reveal>();
  const show = useCallback((id: string) => setReveal({ id }), []);
  useAnchor(data !== undefined, show);
  useTitle(data?.run.title, props.projectName);
  if (!data) return <Status error={error} />;
  const { run } = data;
  const { planTasks, reviews } = run;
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
        {error && <Alert>{error}</Alert>}
        <Problems problems={run.problems} />
      </header>
      <div className="my-8">
        <RelayTrack run={run} />
      </div>
      <div className="grid gap-10 border-t pt-8 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-14">
        <Outline run={run} onSelect={show} />
        <div className="grid min-w-0 gap-14">
          <section id={OVERVIEW}>
            <h2 className="mb-4 text-xl font-bold">Plan</h2>
            {run.overview ? (
              <Markdown>{withoutTitle(run.overview, "Overview", "Plan", run.title)}</Markdown>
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
            {planTasks.length === 0 ? (
              <p className="text-muted-foreground">No tasks yet.</p>
            ) : (
              <div className="border-t">
                {planTasks.map((task) => (
                  <Task key={task.id} task={task} only={planTasks.length === 1} reveal={reveal} />
                ))}
              </div>
            )}
          </section>
          <section className="grid gap-10">
            <h2 className="-mb-5 text-xl font-bold">Reviews</h2>
            {reviews.length === 0 && <p className="text-muted-foreground">No reviews yet.</p>}
            {reviews.map((review) => (
              <ReviewSection key={reviewId(review)} review={review} reveal={reveal} />
            ))}
          </section>
        </div>
      </div>
    </article>
  );
}
