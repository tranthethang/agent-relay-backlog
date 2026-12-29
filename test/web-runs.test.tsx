// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE_MS } from "../src/shared/types.ts";
import type {
  KnowledgeItem,
  RunDetail,
  RunOutcome,
  RunSummary,
  RunTask,
  RunTiming,
  TaskTiming,
} from "../src/shared/types.ts";
import "./web-dom.ts";
import { App } from "../src/web/App.tsx";

const summary = (slug: string, extra: Partial<RunSummary> = {}): RunSummary => ({
  name: `20260101-1767225600-${slug}`,
  ymd: "20260101",
  id: "1767225600",
  slug,
  title: slug,
  lifecycle: "closed",
  stage: "plan",
  approved: true,
  rounds: { self: 0, cross: 0 },
  tasks: [{ id: "T1", status: "done" }],
  problems: [],
  ...extra,
});

const task = (id: string, extra: Partial<RunTask> = {}): RunTask => ({
  id,
  title: `Do ${id}`,
  status: "done",
  deps: [],
  files: [],
  plan: "plan",
  report: `# ${id}: Do ${id}\n\nreport of ${id}`,
  ...extra,
});

const HOSTILE = [
  "<script>window.hacked = 1</script>",
  '<img src="x" onerror="window.hacked = 1">',
  "[click](javascript:window.hacked=1)",
  "![remote](https://example.com/pixel.png)",
  "[site](https://example.com/)",
].join("\n\n");

let runs: RunSummary[];
let overview: string;
let planTasks: RunTask[];
let knowledge: KnowledgeItem[];
let timing: RunTiming;
let outcome: RunOutcome;
let lifecycle: string;
let source: FakeEventSource;
let streams: number;
let searches: string[];

class FakeEventSource extends EventTarget {
  constructor() {
    super();
    source = this;
    streams++;
  }
  close() {
    streams--;
  }
}

async function fakeFetch(url: string): Promise<Response> {
  const { pathname, searchParams } = new URL(url, location.origin);
  const [, , , id, kind, name] = pathname.split("/");
  if (!id) {
    const project = { id: "p", name: "p", path: "/p", exists: true, hasAgentRelay: true };
    return Response.json({ projects: [project] });
  }
  if (kind === "runs" && name) {
    const run: RunDetail = {
      ...summary("alpha", { lifecycle }),
      problems: [{ file: "x/run.json", reason: "Invalid JSON" }],
      timing,
      outcome,
      overview,
      planTasks,
      knowledge,
      reviews: [
        {
          kind: "self",
          round: "01",
          markdown: "",
          tool: "codex",
          model: "",
          findings: [
            { id: "F1", severity: "high", file: "a.ts", line: 7, status: "open", evidence: "why" },
          ],
          unverified: [],
          open: [],
        },
      ],
    };
    return Response.json({ run });
  }
  if (kind === "runs") return Response.json({ runs, problems: [] });
  if (kind === "brainstorms" && name) {
    const brainstorm = { name, ymd: "20260101", slug: "idea", title: "Idea", problems: [] };
    return Response.json({ brainstorm: { ...brainstorm, notes: "# Idea notes", open: [] } });
  }
  if (kind === "brainstorms") {
    const item = { name: "20260101-idea", ymd: "20260101", slug: "idea", title: "Idea" };
    return Response.json({ brainstorms: [{ ...item, problems: [] }], problems: [] });
  }
  searches.push(searchParams.toString());
  const result = { kind: "run", name: summary("alpha").name, title: "alpha", scope: "plan" };
  return Response.json({
    results: [{ ...result, file: "10-plan/T1.md", snippet: `found ${searchParams.get("q")}` }],
    total: 60,
    counts: { title: 0, plan: 60, report: 0, review: 0, knowledge: 0, notes: 0 },
    approximate: false,
  });
}

beforeEach(() => {
  runs = [summary("beta", { lifecycle: "planned" }), summary("alpha")];
  overview = "Overview text";
  planTasks = [task("T1", { report: "" })];
  knowledge = [];
  timing = { stages: [], tasks: [], stageTime: null, first: null, last: null };
  outcome = { tests: {}, notes: [] };
  lifecycle = "closed";
  streams = 0;
  searches = [];
  vi.stubGlobal("fetch", fakeFetch);
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("scrollTo", () => {});
  history.replaceState(null, "", "/p/p");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const user = userEvent.setup();
const link = (name: string) => screen.findByRole("link", { name });
/** The rows of runs, without the header and the group names. */
const rows = () => screen.getAllByRole("row").filter((row) => row.querySelector("a"));
const filterButton = (name: RegExp) => screen.getByRole("button", { name });
const changed = () => act(async () => void source.dispatchEvent(new Event("changed")));

describe("run table", () => {
  it("shows each run and filters", async () => {
    render(<App />);
    await link("beta");
    expect(rows()).toHaveLength(2);
    for (const text of ["beta", "2026-01-01", "Plan", "Planned", "1/1"]) {
      expect(rows()[0]!.textContent).toContain(text);
    }
    await user.click(filterButton(/^Closed/));
    expect(rows()).toHaveLength(1);
    await user.type(screen.getByLabelText("Filter by title or slug"), "zzz");
    expect(screen.queryAllByRole("link", { name: "alpha" })).toHaveLength(0);
    expect(location.search).toBe("?lifecycle=closed&q=zzz");
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(rows()).toHaveLength(2);
    expect(location.search).toBe("");
  });

  it("puts the runs that need work first, and counts each filter", async () => {
    runs = [summary("old"), summary("dropped", { lifecycle: "abandoned" }), summary("now", { lifecycle: "implementing" })];
    render(<App />);
    await link("now");
    expect(rows()[0]!.textContent).toContain("now");
    expect(filterButton(/^All/).textContent).toBe("All3");
    await user.click(filterButton(/^In progress/));
    expect(rows()).toHaveLength(1);
    expect(location.search).toBe("?lifecycle=active");
  });

  it("keeps an address with another lifecycle", async () => {
    history.replaceState(null, "", "/p/p?lifecycle=planned");
    render(<App />);
    await link("beta");
    expect(rows()).toHaveLength(1);
    expect(filterButton(/^Planned/).getAttribute("aria-pressed")).toBe("true");
  });

  it("sorts by a column, then the other way, then as usual", async () => {
    runs = [
      summary("new", { name: "20260301-1-new", tasks: [] }),
      summary("busy", { name: "20260201-1-busy", tasks: ["T1", "T2"].map((id) => ({ id, status: "done" })) }),
      summary("ace", { name: "20260101-1-ace", lifecycle: "planned" }),
    ];
    render(<App />);
    await link("ace");
    const titles = () => rows().map((row) => row.querySelector("a")!.textContent);
    const sort = (name: string) => user.click(screen.getByRole("button", { name }));
    expect(titles()).toEqual(["ace", "new", "busy"]);
    await sort("Tasks");
    expect(titles()).toEqual(["busy", "ace", "new"]);
    expect(screen.getByRole("columnheader", { name: "Tasks" }).getAttribute("aria-sort")).toBe("descending");
    expect(location.search).toBe("?sort=-tasks");
    await sort("Tasks");
    expect(titles()).toEqual(["new", "ace", "busy"]);
    await sort("Tasks");
    expect(titles()).toEqual(["ace", "new", "busy"]);
    expect(location.search).toBe("");
    await user.selectOptions(screen.getByLabelText("Sort"), "Oldest");
    expect(titles()).toEqual(["ace", "busy", "new"]);
  });

  it("filters by separate words and by a pasted name", async () => {
    runs = [summary("fix-the-parser"), summary("other")];
    history.replaceState(null, "", "/p/p?q=parser+fix&sort=bad");
    render(<App />);
    await link("fix-the-parser");
    expect(rows()).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Clear text" }));
    expect(rows()).toHaveLength(2);
    await user.keyboard(summary("other").name);
    expect(rows()).toHaveLength(1);
  });

  it("loads again on a change and keeps the filters", async () => {
    render(<App />);
    await link("beta");
    await user.click(filterButton(/^In progress/));
    runs = [summary("gamma", { lifecycle: "planned" }), ...runs];
    await changed();
    await link("gamma");
    expect(rows()).toHaveLength(2);
    expect(filterButton(/^In progress/).getAttribute("aria-pressed")).toBe("true");
  });
});

describe("live updates", () => {
  it("holds no stream while hidden, and loads again when shown", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const toggle = () => act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    render(<App />);
    await link("beta");
    expect(streams).toBe(1);
    visibility.mockReturnValue("hidden");
    await toggle();
    expect(streams).toBe(0);
    runs = [summary("gamma"), ...runs];
    visibility.mockReturnValue("visible");
    await toggle();
    expect(streams).toBe(1);
    await act(async () => void source.dispatchEvent(new Event("open")));
    await link("gamma");
  });
});

describe("detail pages", () => {
  it("shows the page for a malformed anchor", async () => {
    history.replaceState(null, "", `/p/p/runs/${summary("alpha").name}#%`);
    render(<App />);
    await screen.findByText("Overview text");
    // An error in an effect removes the page after its first render.
    await act(async () => void (await new Promise((done) => setTimeout(done, 50))));
    expect(screen.getByText("Overview text")).toBeTruthy();
  });

  it("shows the run, its problems, and its findings, and updates", async () => {
    render(<App />);
    await user.click(await link("alpha"));
    await screen.findByText("Overview text");
    expect(screen.getByRole("alert").textContent).toContain("x/run.json: Invalid JSON");
    expect(screen.getByText("a.ts:7")).toBeTruthy();
    expect(screen.getByText("plan", { selector: "p" })).toBeTruthy();
    overview = "New text";
    await changed();
    await screen.findByText("New text");
  });

  it("keeps tasks short, and opens the one in the address", async () => {
    planTasks = [task("T1"), task("T2")];
    history.replaceState(null, "", `/p/p/runs/${summary("alpha").name}#20-implement/T2.md`);
    render(<App />);
    await screen.findByText("report of T2");
    expect(screen.queryByText("report of T1")).toBeNull();
    // The page already shows the title of the task.
    expect(screen.queryByRole("heading", { name: "T2: Do T2" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Expand all" }));
    await screen.findByText("report of T1");
    await user.click(screen.getByRole("button", { name: "Collapse all" }));
    await waitFor(() => expect(screen.queryByText("report of T2")).toBeNull());
  });

  it("runs no script from Markdown and loads nothing remote", async () => {
    overview = HOSTILE;
    history.replaceState(null, "", `/p/p/runs/${summary("alpha").name}`);
    const { container } = render(<App />);
    await screen.findByText("click");
    expect(container.querySelector("script, img, [onerror]")).toBeNull();
    expect(screen.getByText("click").closest("a")).toBeNull();
    expect(screen.getByRole("link", { name: "site" }).getAttribute("rel")).toContain("noreferrer");
    expect((window as { hacked?: number }).hacked).toBeUndefined();
  });

  const item = (slug: string, markdown: string): KnowledgeItem => ({
    id: "01",
    type: "gotcha",
    slug,
    title: `About ${slug}`,
    file: `gotcha_01_${slug}.md`,
    scope: [`src/${slug}.ts`],
    origin: "review-confirmed",
    evidence: [`20-implement/${slug}.md`],
    markdown,
  });

  it("hides the Knowledge section without knowledge", async () => {
    openRun();
    render(<App />);
    await screen.findByText("Overview text");
    expect(screen.queryByRole("heading", { name: "Knowledge" })).toBeNull();
    expect(screen.queryByRole("link", { name: /^Knowledge:/ })).toBeNull();
  });

  it("shows knowledge items, and opens the one in the address", async () => {
    knowledge = [item("one", "# About one\n\nbody one"), item("two", "body two")];
    history.replaceState(
      null,
      "",
      `/p/p/runs/${summary("alpha").name}#90-distill/knowledge/gotcha_01_two.md`,
    );
    render(<App />);
    await screen.findByText("body two");
    expect(screen.queryByText("body one")).toBeNull();
    expect(screen.getByRole("heading", { name: "Knowledge" })).toBeTruthy();
    const trigger = screen.getByRole("button", { name: /About two/ });
    expect(trigger.textContent).toContain("Gotcha");
    expect(trigger.textContent).toContain("review-confirmed");
    expect(screen.getByText("src/two.ts")).toBeTruthy();
    expect(screen.getByText("20-implement/two.md")).toBeTruthy();
    await user.click(screen.getByRole("link", { name: "Knowledge: About one" }));
    await screen.findByText("body one");
    // The trigger already shows the title.
    expect(screen.queryByRole("heading", { name: "About one" })).toBeNull();
  });

  it("scrolls to the item in the address after it opens, and not when it is opened by hand", async () => {
    const expanded: (string | null | undefined)[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      expanded.push(this.querySelector("button")?.getAttribute("aria-expanded"));
    };
    try {
      knowledge = [item("one", "body one")];
      history.replaceState(
        null,
        "",
        `/p/p/runs/${summary("alpha").name}#90-distill/knowledge/gotcha_01_one.md`,
      );
      render(<App />);
      await screen.findByText("body one");
      await waitFor(() => expect(expanded.at(-1)).toBe("true"));
      const calls = expanded.length;
      const trigger = screen.getByRole("button", { name: /About one/ });
      await user.click(trigger);
      await user.click(trigger);
      await screen.findByText("body one");
      expect(expanded).toHaveLength(calls);
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it("keeps the same item open when a reload removes the one before it", async () => {
    knowledge = [item("one", "body one"), item("two", "body two"), item("three", "body three")];
    openRun();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: /About two/ }));
    await screen.findByText("body two");
    knowledge = knowledge.slice(1);
    await changed();
    await waitFor(() => expect(screen.queryByRole("button", { name: /About one/ })).toBeNull());
    expect(screen.getByText("body two")).toBeTruthy();
    expect(screen.queryByText("body three")).toBeNull();
  });

  it("lists an item without a valid file, but gives it no address", async () => {
    knowledge = [{ ...item("lost", ""), file: "" }];
    openRun();
    const { container } = render(<App />);
    await user.click(await screen.findByRole("button", { name: /About lost/ }));
    await screen.findByText("No text for this item.");
    expect(screen.queryByRole("link", { name: /^Knowledge:/ })).toBeNull();
    expect(container.querySelector('[id^="90-distill"]')).toBeNull();
  });

  it("runs no script from knowledge Markdown and loads nothing remote", async () => {
    knowledge = [item("bad", HOSTILE)];
    openRun();
    const { container } = render(<App />);
    await user.click(await screen.findByRole("button", { name: /About bad/ }));
    await screen.findByText("click");
    expect(container.querySelector("script, img, [onerror]")).toBeNull();
    expect(screen.getByText("click").closest("a")).toBeNull();
    expect((window as { hacked?: number }).hacked).toBeUndefined();
  });

  it("opens brainstorms from the list and from a reload", async () => {
    render(<App />);
    await user.click(await link("Brainstorms"));
    await user.click(await link("Idea"));
    await screen.findByRole("heading", { name: "Idea notes" });
    const path = location.pathname;
    cleanup();
    history.replaceState(null, "", path);
    render(<App />);
    await screen.findByRole("heading", { name: "Idea notes" });
  });

  it("searches and links to the result", async () => {
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Search this project" }));
    await user.type(await screen.findByRole("combobox"), "đồ thị");
    await user.click(await screen.findByRole("option", { name: /^Show all results/ }));
    await screen.findByRole("heading", { level: 1, name: "Search" });
    expect(document.title).toBe("“đồ thị” | p | atry-backlog");
    const marks = await waitFor(() => {
      const found = [...document.querySelectorAll("main mark")].map((mark) => mark.textContent);
      expect(found.length).toBeGreaterThan(0);
      return found;
    });
    expect(marks).toEqual(["đồ", "thị"]);
    const href = `/p/p/runs/${summary("alpha").name}#10-plan/T1.md`;
    expect((await link("Plan of T1")).getAttribute("href")).toBe(href);
    await user.click(await link("Plan of T1"));
    await screen.findByText("Overview text");
    await waitFor(() => expect(location.hash).toBe("#10-plan/T1.md"));
  });

  it("filters brainstorms", async () => {
    history.replaceState(null, "", "/p/p/brainstorms");
    render(<App />);
    await link("Idea");
    await user.type(screen.getByLabelText("Filter by title or slug"), "zzz");
    expect(screen.queryByRole("link", { name: "Idea" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Clear filter" }));
    await link("Idea");
  });

  it("refines a search on its page", async () => {
    history.replaceState(null, "", "/p/p/search?q=one");
    render(<App />);
    await link("Plan of T1");
    await user.click(screen.getByRole("button", { name: /^Plans/ }));
    await user.selectOptions(screen.getByLabelText("Sort"), "Newest");
    await user.click(screen.getByRole("button", { name: "Show more results" }));
    await waitFor(() => expect(searches.at(-1)).toBe("q=one&in=plan&sort=newest&limit=100"));
    const input = screen.getByRole<HTMLInputElement>("textbox");
    await user.type(input, " two");
    await waitFor(() => expect(searches.at(-1)).toBe("q=one+two&in=plan&sort=newest"));
    // The input stays while the results load.
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("one two");
  });

  it("shows a page at once when it opens again", async () => {
    render(<App />);
    await user.click(await link("alpha"));
    await screen.findByText("Overview text");
    expect(document.title).toBe("alpha | p | atry-backlog");
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    await user.click(screen.getByRole("link", { name: "Runs" }));
    expect(rows()).toHaveLength(2);
  });

  it("keeps an unknown stage from the URL visible in the dropdown", async () => {
    history.replaceState(null, "", "/p/p?stage=unknown");
    render(<App />);
    await screen.findByText("No run matches these filters.");
    const select = screen.getByLabelText<HTMLSelectElement>("Stage");
    expect(select.value).toBe("unknown");
  });

  it("keeps current data visible when a live reload fails", async () => {
    render(<App />);
    await link("beta");
    vi.stubGlobal("fetch", () => Promise.reject(new Error("Server down")));
    await changed();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(rows()).toHaveLength(2);
  });

  it("handles bad limit/sort in search URL and avoids stale empty state while loading", async () => {
    history.replaceState(null, "", "/p/p/search?q=one&limit=-100&sort=bad");
    render(<App />);
    await link("Plan of T1");
    expect(screen.getByLabelText<HTMLSelectElement>("Sort").value).toBe("");
    await user.click(screen.getByRole("button", { name: "Show more results" }));
    await waitFor(() => expect(searches.at(-1)).toBe("q=one&sort=bad&limit=100"));

    // Clearing skips fetching an empty query.
    const countBeforeClear = searches.length;
    await user.click(screen.getByRole("textbox"));
    await user.keyboard("{Escape}");
    expect(location.search).toBe("?sort=bad");
    expect(searches.length).toBe(countBeforeClear);
  });

  it("does not flash empty result for a new query while it is still loading", async () => {
    let resolveSecond!: (res: Response) => void;
    vi.stubGlobal("fetch", (url: string) => {
      const { pathname, searchParams } = new URL(url, location.origin);
      if (pathname === "/api/projects") {
        const project = { id: "p", name: "p", path: "/p", exists: true, hasAgentRelay: true };
        return Promise.resolve(Response.json({ projects: [project] }));
      }
      if (searchParams.get("q") === "none") {
        return Promise.resolve(
          Response.json({
            results: [],
            total: 0,
            counts: { title: 0, plan: 0, report: 0, review: 0, knowledge: 0, notes: 0 },
            approximate: false,
          }),
        );
      }
      return new Promise<Response>((resolve) => {
        resolveSecond = resolve;
      });
    });
    history.replaceState(null, "", "/p/p/search?q=none");
    render(<App />);
    await screen.findByText("No result for “none”.");
    const input = screen.getByRole<HTMLInputElement>("textbox");
    await user.clear(input);
    await user.type(input, "found");
    await waitFor(() => expect(location.search).toBe("?q=found"));
    expect(screen.queryByText("No result for “found”.")).toBeNull();
    resolveSecond(
      Response.json({
        results: [
          {
            kind: "run",
            name: summary("alpha").name,
            title: "alpha",
            scope: "plan",
            file: "10-plan/T1.md",
            snippet: "found it",
          },
        ],
        total: 1,
        counts: { title: 0, plan: 1, report: 0, review: 0, knowledge: 0, notes: 0 },
        approximate: false,
      }),
    );
    await link("Plan of T1");
  });

  it("shows approximate message, marks matched words, and clears on exact results", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      const { pathname, searchParams } = new URL(url, location.origin);
      if (pathname === "/api/projects") {
        const project = { id: "p", name: "p", path: "/p", exists: true, hasAgentRelay: true };
        return Promise.resolve(Response.json({ projects: [project] }));
      }
      if (pathname.endsWith("/runs")) return Promise.resolve(Response.json({ runs, problems: [] }));
      if (pathname.endsWith("/brainstorms")) {
        return Promise.resolve(Response.json({ brainstorms: [], problems: [] }));
      }
      const q = searchParams.get("q");
      const scope = searchParams.get("in");
      if (q === "reveiw") {
        const counts = { title: 0, plan: 1, report: 0, review: 0, knowledge: 0, notes: 0 };
        if (scope === "review") {
          return Promise.resolve(Response.json({ results: [], total: 0, counts, approximate: true }));
        }
        return Promise.resolve(
          Response.json({
            results: [
              {
                kind: "run",
                name: summary("alpha").name,
                title: "Review alpha",
                scope: "plan",
                file: "10-plan/T1.md",
                snippet: "Check the review checklist.",
                words: ["review"],
              },
            ],
            total: 1,
            counts,
            approximate: true,
          }),
        );
      }
      return Promise.resolve(
        Response.json({
          results: [
            {
              kind: "run",
              name: summary("alpha").name,
              title: "Review alpha",
              scope: "plan",
              file: "10-plan/T1.md",
              snippet: "Check the review checklist.",
            },
          ],
          total: 1,
          counts: { title: 0, plan: 1, report: 0, review: 0, knowledge: 0, notes: 0 },
          approximate: false,
        }),
      );
    });

    history.replaceState(null, "", "/p/p/search?q=reveiw");
    render(<App />);
    await screen.findByText("No exact match for “reveiw”. These results have similar words.");
    expect(screen.getByRole("status").textContent).toContain("approximate");
    const approxMarks = [...document.querySelectorAll("main mark")].map((mark) => mark.textContent);
    expect(approxMarks).toEqual(["Review", "review"]);

    // Message stays when a scope filter leaves no result.
    await user.click(screen.getByRole("button", { name: /^Reviews/ }));
    await screen.findByText("No result in reviews.");
    expect(
      screen.getByText("No exact match for “reveiw”. These results have similar words."),
    ).toBeTruthy();

    // Replacing with an exact query removes the approximate message and marks the query.
    await user.click(screen.getByRole("button", { name: "Show all results" }));
    const input = screen.getByRole<HTMLInputElement>("textbox");
    await user.clear(input);
    await user.type(input, "review");
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("1 result"));
    expect(screen.queryByText(/These results have similar words/)).toBeNull();
    const exactMarks = [...document.querySelectorAll("main mark")].map((mark) => mark.textContent);
    expect(exactMarks).toEqual(["Review", "review"]);

    // Command palette shows "Similar words in files" for approximate and "In files" for exact.
    await user.click(screen.getByRole("button", { name: "Search this project" }));
    const combo = await screen.findByRole("combobox");
    await user.type(combo, "reveiw");
    await screen.findByText("Similar words in files");
    const dialogMarks = [...document.querySelectorAll('[role="dialog"] mark')].map(
      (mark) => mark.textContent,
    );
    expect(dialogMarks).toEqual(["review"]);
    await user.clear(combo);
    await user.type(combo, "review");
    await screen.findByText("In files");
    expect(screen.queryByText("Similar words in files")).toBeNull();
  });
});

const spent = (id: string, total: number, extra: string[] = []): TaskTiming => ({
  id,
  spans: [{ start: "2026-01-01T00:00:00.000Z", end: "2026-01-01T02:00:00.000Z" }],
  total,
  extra,
});

const openRun = () => history.replaceState(null, "", `/p/p/runs/${summary("alpha").name}`);
const taskRow = (id: string) => screen.getByRole("button", { name: new RegExp(`^${id}`) });

describe("run times", () => {
  it("shows stage, run, and task times, and marks a long task", async () => {
    planTasks = [task("T1", { files: ["a.ts"] }), task("T2")];
    timing = {
      stages: [{ stage: "plan", spans: [], total: 5000 }],
      tasks: [spent("T1", 70_000, ["b.ts", "c.ts"]), spent("T2", 61 * 60_000)],
      stageTime: 5000,
      first: "2026-01-01T00:00:00.000Z",
      last: "2026-01-01T03:00:00.000Z",
    };
    openRun();
    render(<App />);
    await screen.findByText("Overview text");
    expect(screen.getByRole("list", { name: "Stages" }).textContent).toContain("5s");
    expect(document.querySelector("article header")!.textContent).toContain("Stage time5sCalendar time3h 0m");
    expect(taskRow("T1").textContent).toContain("1m 10s");
    expect(taskRow("T1").textContent).not.toContain("Over 60 min");
    expect(taskRow("T2").textContent).toContain("1h 1mOver 60 min");
    await user.click(screen.getByRole("button", { name: "Expand all" }));
    await user.click(screen.getAllByRole("tab", { name: "Plan" })[0]!);
    await screen.findByText("b.ts");
    expect(screen.getByText("c.ts")).toBeTruthy();
    const sizes = screen.getAllByText("Files outside the plan", { selector: "dt" });
    expect(sizes.map((term) => term.nextSibling?.textContent)).toEqual(["2", "0"]);
  });

  it("shows no data without events", async () => {
    openRun();
    render(<App />);
    await screen.findByText("Overview text");
    const header = document.querySelector("article header")!.textContent;
    expect(header).toContain("Stage timeNo dataCalendar timeNo data");
    expect(taskRow("T1").textContent).toContain("No data");
    expect(taskRow("T1").textContent).not.toMatch(/\b0s/);
  });

  const open = (): RunTiming => ({
    ...timing,
    tasks: [
      {
        id: "T1",
        spans: [{ start: new Date(Date.now() - 5000).toISOString(), end: null }],
        total: null,
        extra: null,
      },
    ],
  });

  it("counts up a task in progress, and stops when the page closes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    try {
      lifecycle = "implementing";
      planTasks = [task("T1", { status: "in-progress" })];
      timing = open();
      openRun();
      const view = render(<App />);
      await act(() => vi.advanceTimersByTimeAsync(10));
      expect(taskRow("T1").textContent).toContain("5s (running)");
      await act(() => vi.advanceTimersByTimeAsync(3000));
      expect(taskRow("T1").textContent).toContain("8s (running)");
      view.unmount();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows no data for an open task in an abandoned run", async () => {
    lifecycle = "abandoned";
    planTasks = [task("T1", { status: "in-progress" })];
    timing = open();
    openRun();
    render(<App />);
    await screen.findByText("Overview text");
    expect(taskRow("T1").textContent).toContain("No data");
    expect(taskRow("T1").textContent).not.toContain("running");
  });

  it("treats an active run silent for 25h as idle with no timer, and resumes on a live update", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    const intervals = vi.spyOn(globalThis, "setInterval");
    try {
      const now = Date.parse("2026-12-29T12:00:00.000Z");
      vi.setSystemTime(now);
      const ago = (hours: number) => new Date(now - hours * 3600_000).toISOString();

      lifecycle = "implementing";
      planTasks = [task("T1", { status: "in-progress" })];
      timing = {
        stages: [{ stage: "implement", spans: [{ start: ago(26), end: null }], total: null }],
        tasks: [{ id: "T1", spans: [{ start: ago(25.5), end: null }], total: null, extra: null }],
        stageTime: null,
        first: ago(26),
        last: ago(25),
      };
      openRun();
      const view = render(<App />);
      await act(() => vi.advanceTimersByTimeAsync(10));

      expect(document.querySelector("article header")!.textContent).toContain("No activity since");
      expect(taskRow("T1").textContent).toContain("No data");
      expect(taskRow("T1").textContent).not.toContain("running");
      expect(view.container.querySelector('[data-row="T1"] rect')!.getAttribute("class")).toBe(
        "fill-stopped",
      );
      expect(intervals).not.toHaveBeenCalled();

      // A new event arrives: last is now 10 seconds ago -> resumes counting up.
      const tenSecAgo = new Date(now - 10_000).toISOString();
      timing = {
        ...timing,
        tasks: [{ id: "T1", spans: [{ start: tenSecAgo, end: null }], total: null, extra: null }],
        last: tenSecAgo,
      };
      await act(async () => void source.dispatchEvent(new Event("changed")));
      await act(() => vi.advanceTimersByTimeAsync(10));
      expect(document.querySelector("article header")!.textContent).not.toContain("No activity since");
      expect(taskRow("T1").textContent).toContain("10s (running)");
      expect(view.container.querySelector('[data-row="T1"] rect')!.getAttribute("class")).toBe(
        "fill-baton",
      );
      expect(intervals).toHaveBeenCalled();
      view.unmount();
    } finally {
      intervals.mockRestore();
      vi.useRealTimers();
    }
  });

  it("turns the whole page idle when the limit passes while it is open", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    try {
      const now = Date.parse("2026-12-29T12:00:00.000Z");
      vi.setSystemTime(now);
      const start = new Date(now - IDLE_MS + 5000).toISOString();
      lifecycle = "implementing";
      planTasks = [task("T1", { status: "in-progress" })];
      timing = {
        stages: [{ stage: "implement", spans: [{ start, end: null }], total: null }],
        tasks: [{ id: "T1", spans: [{ start, end: null }], total: null, extra: null }],
        stageTime: null,
        first: start,
        last: start,
      };
      openRun();
      const view = render(<App />);
      await act(() => vi.advanceTimersByTimeAsync(10));
      expect(taskRow("T1").textContent).toContain("(running)");

      await act(() => vi.advanceTimersByTimeAsync(8000));
      expect(view.container.querySelector('[data-row="T1"] rect')!.getAttribute("class")).toBe(
        "fill-stopped",
      );
      expect(document.querySelector("article header")!.textContent).toContain("No activity since");
      expect(view.container.textContent).not.toContain("(running)");
      expect(vi.getTimerCount()).toBe(0);
      view.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps an active run with a 23h-old last event live, and never marks closed/abandoned idle", async () => {
    const now = Date.now();
    const ago = (hours: number) => new Date(now - hours * 3600_000).toISOString();

    lifecycle = "implementing";
    planTasks = [task("T1", { status: "in-progress" })];
    timing = {
      stages: [{ stage: "implement", spans: [{ start: ago(23.5), end: null }], total: null }],
      tasks: [{ id: "T1", spans: [{ start: ago(23.2), end: null }], total: null, extra: null }],
      stageTime: null,
      first: ago(23.5),
      last: ago(23),
    };
    openRun();
    const view = render(<App />);
    await screen.findByText("Overview text");
    expect(document.querySelector("article header")!.textContent).not.toContain("No activity since");
    expect(taskRow("T1").textContent).toContain("(running)");
    expect(view.container.querySelector('[data-row="T1"] rect')!.getAttribute("class")).toBe(
      "fill-baton",
    );
    view.unmount();

    for (const finished of ["closed", "abandoned"]) {
      lifecycle = finished;
      timing = { ...timing, last: ago(48) };
      const v = render(<App />);
      await screen.findByText("Overview text");
      expect(document.querySelector("article header")!.textContent).not.toContain(
        "No activity since",
      );
      v.unmount();
    }
  });

  it("counts up a running stage cell in the relay track", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    try {
      const now = Date.parse("2026-12-29T12:00:00.000Z");
      vi.setSystemTime(now);
      const minAgo = (m: number) => new Date(now - m * 60_000).toISOString();
      lifecycle = "self-review";
      timing = {
        stages: [
          {
            stage: "self-review",
            spans: [
              { start: minAgo(10), end: minAgo(5) },
              { start: minAgo(2), end: null },
            ],
            total: 5 * 60_000,
          },
        ],
        tasks: [],
        stageTime: 5 * 60_000,
        first: minAgo(10),
        last: minAgo(2),
      };
      openRun();
      const view = render(<App />);
      await act(() => vi.advanceTimersByTimeAsync(10));
      expect(screen.getByRole("list", { name: "Stages" }).textContent).toContain("7m 0s (running)");
      view.unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("run outcome", () => {
  it("shows passed, failed, and not-configured test results, and marks failed tests in relay", async () => {
    outcome = {
      tests: { "30-self-review/01.json": { exit: 0, ms: 65_000, tree: "clean" } },
      notes: [],
    };
    openRun();
    const view = render(<App />);
    await screen.findByText("Overview text");
    const section = document.getElementById("30-self-review/01.md")!;
    expect(section.textContent).toContain("Tests passed · 1m 5s");
    expect(screen.getByRole("list", { name: "Stages" }).textContent).not.toContain("Tests failed");
    view.unmount();

    outcome = {
      tests: { "30-self-review/01.json": { exit: 1, ms: 4000, tree: "dirty" } },
      notes: [],
    };
    const view2 = render(<App />);
    await screen.findByText("Overview text");
    const section2 = document.getElementById("30-self-review/01.md")!;
    expect(section2.textContent).toContain("Tests failed (exit 1) · 4s");
    expect(screen.getByRole("list", { name: "Stages" }).textContent).toContain("Tests failed");
    view2.unmount();

    outcome = {
      tests: { "30-self-review/01.json": "not-configured" },
      notes: [],
    };
    const view3 = render(<App />);
    await screen.findByText("Overview text");
    expect(document.getElementById("30-self-review/01.md")!.textContent).toContain("No test command");
    view3.unmount();
  });

  it("shows waived and closed reasons as plain text in the header", async () => {
    outcome = {
      tests: {},
      notes: [
        { action: "waived", reason: "solo run", ts: "2026-01-01T00:01:00.000Z" },
        { action: "closed", reason: "<script>alert(1)</script>", ts: "2026-01-01T00:02:00.000Z" },
      ],
    };
    openRun();
    render(<App />);
    await screen.findByText("Overview text");
    const header = document.querySelector("article header")!;
    expect(header.textContent).toContain("Review waived: solo run");
    expect(header.textContent).toContain("Closed with a note: <script>alert(1)</script>");
    expect(header.querySelector("script")).toBeNull();
  });
});
