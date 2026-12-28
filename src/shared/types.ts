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

export interface RunDetail extends RunSummary {
  overview: string;
  planTasks: RunTask[];
  reviews: Review[];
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
export const SEARCH_SCOPES = ["title", "plan", "report", "review", "notes"] as const;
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
}

export interface SearchResponse {
  results: SearchResult[];
  /** The number of results in the chosen scope. It can be more than were returned. */
  total: number;
  /** The number of results in each scope. */
  counts: Record<SearchScope, number>;
}
