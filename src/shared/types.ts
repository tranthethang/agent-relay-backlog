export interface Project {
  id: string;
  name: string;
  path: string;
}

export interface ProjectStatus extends Project {
  /** The project directory exists. */
  exists: boolean;
  /** The project has an .agent-relay directory. */
  hasAgentRelay: boolean;
}

export interface ProjectsResponse {
  projects: ProjectStatus[];
}

export interface ProjectResponse {
  project: ProjectStatus;
}

export interface ErrorResponse {
  error: string;
}

/** A file that could not be read or parsed. The path is relative to .agent-relay. */
export interface Problem {
  file: string;
  reason: string;
}

export interface TaskState {
  id: string;
  status: string;
}

export interface RunSummary {
  /** Directory name. */
  name: string;
  ymd: string;
  id: string;
  slug: string;
  title: string;
  lifecycle: string;
  stage: string;
  approved: boolean;
  /** The number of review rounds, started or finished. */
  rounds: { self: number; cross: number };
  tasks: TaskState[];
  problems: Problem[];
}

export interface RunTask {
  id: string;
  title: string;
  status: string;
  deps: string[];
  files: string[];
  /** Markdown of 10-plan/T<n>.md. */
  plan: string;
  /** Markdown of 20-implement/T<n>.md. */
  report: string;
}

export interface Finding {
  id: string;
  severity: string;
  file: string;
  line: number | null;
  status: string;
  evidence: string;
}

export interface Claim {
  id: string;
  claim: string;
  status: string;
  evidence: string;
}

export interface OpenQuestion {
  q: string;
  a: string;
  b: string;
  need: string;
}

export interface Review {
  kind: "self" | "cross";
  round: string;
  markdown: string;
  tool: string;
  model: string;
  findings: Finding[];
  unverified: Claim[];
  open: OpenQuestion[];
}

/** A time span. A span without an end is still open. */
export interface Span {
  start: string;
  end: string | null;
}

export interface Timed {
  spans: Span[];
  /** Milliseconds of the finished spans, or null without one. */
  total: number | null;
}

export interface StageTiming extends Timed {
  stage: string;
}

export interface TaskTiming extends Timed {
  id: string;
  /** Files outside the plan, or null while the task has no end. */
  extra: string[] | null;
}

export interface RunTiming {
  stages: StageTiming[];
  tasks: TaskTiming[];
  /** The sum of the stage totals, or null without one. */
  stageTime: number | null;
  /** The time of the first and the last event. */
  first: string | null;
  last: string | null;
}

/** A task that takes longer is marked. */
export const LONG_TASK_MS = 60 * 60 * 1000;

/** An active run with no event for longer than this is idle. */
export const IDLE_MS = 24 * 60 * 60 * 1000;

/** Times in milliseconds. Each value is null without a time. */
export interface Distribution {
  count: number;
  median: number | null;
  p90: number | null;
  mean: number | null;
  max: number | null;
}

export interface LongTask {
  /** Directory name of the run. */
  run: string;
  title: string;
  task: string;
  taskTitle: string;
  time: number;
}

export interface MonthStats {
  /** YYYY-MM */
  month: string;
  total: number;
  lifecycles: Record<string, number>;
}

export interface SeverityStats {
  severity: string;
  count: number;
  open: number;
}

export interface StatsResponse {
  runs: number;
  runsWithoutEvents: number;
  /** The sum of the stage times of all runs. */
  stageTime: number | null;
  /** From the first to the last event of the project. */
  calendarTime: number | null;
  /** Task times. */
  task: Distribution;
  /** Time of one stage per run. */
  stages: { stage: string; times: Distribution }[];
  /** Stage time per run. */
  runStageTime: Distribution;
  /** Longest first. */
  longTasks: LongTask[];
  /** Months with a run, oldest first. */
  months: MonthStats[];
  findings: SeverityStats[];
  problems: Problem[];
}

/** An item of 90-distill/knowledge/index.json with its Markdown. */
export interface KnowledgeItem {
  id: string;
  type: string;
  slug: string;
  title: string;
  /** File name in 90-distill/knowledge, or "" when the index gives an invalid one. */
  file: string;
  scope: string[];
  origin: string;
  evidence: string[];
  markdown: string;
}

export type ReviewTests = { exit: number; ms: number; tree: string } | "not-configured";

export interface RunNote {
  action: "waived" | "closed";
  reason: string;
  ts: string;
}

export interface RunOutcome {
  /** Last recorded test result for each review ref (e.g. "30-self-review/01.json"). */
  tests: Record<string, ReviewTests>;
  /** Waived or closed reasons from stage "run" events. */
  notes: RunNote[];
}

export interface RunDetail extends RunSummary {
  timing: RunTiming;
  outcome: RunOutcome;
  overview: string;
  planTasks: RunTask[];
  reviews: Review[];
  knowledge: KnowledgeItem[];
}

export interface BrainstormSummary {
  name: string;
  ymd: string;
  slug: string;
  title: string;
  problems: Problem[];
}

export interface BrainstormDetail extends BrainstormSummary {
  notes: string;
  open: OpenQuestion[];
}

export interface RunsResponse {
  runs: RunSummary[];
  problems: Problem[];
}

export interface RunResponse {
  run: RunDetail;
}

export interface BrainstormsResponse {
  brainstorms: BrainstormSummary[];
  problems: Problem[];
}

export interface BrainstormResponse {
  brainstorm: BrainstormDetail;
}

/** The part of a run or brainstorm that a result is in. */
export const SEARCH_SCOPES = ["title", "plan", "report", "review", "knowledge", "notes"] as const;
export type SearchScope = (typeof SEARCH_SCOPES)[number];

export const SEARCH_SORTS = ["best", "newest", "oldest"] as const;
export type SearchSort = (typeof SEARCH_SORTS)[number];

export interface SearchResult {
  kind: "run" | "brainstorm";
  /** Directory name of the run or brainstorm. */
  name: string;
  title: string;
  scope: SearchScope;
  /** Path inside the run or brainstorm, or "" for a match in the title, slug, or name. */
  file: string;
  snippet: string;
  /** Folded words that matched, only in an approximate result. */
  words?: string[];
}

export interface SearchResponse {
  results: SearchResult[];
  /** The number of results in the chosen scope. It can be more than were returned. */
  total: number;
  /** The number of results in each scope. */
  counts: Record<SearchScope, number>;
  /** True when the results come from the approximate fallback. */
  approximate: boolean;
}
