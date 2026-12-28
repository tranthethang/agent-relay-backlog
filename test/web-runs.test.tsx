// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RunDetail, RunSummary } from "../src/shared/types.ts";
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
  tasks: [{ id: "T1", status: "done" }],
  problems: [],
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
let source: FakeEventSource;
let streams: number;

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
      ...summary("alpha"),
      problems: [{ file: "x/run.json", reason: "Invalid JSON" }],
      overview,
      planTasks: [
        { id: "T1", title: "Do it", status: "done", deps: [], files: [], plan: "plan", report: "" },
      ],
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
  const result = { kind: "run", name: summary("alpha").name, title: "alpha" };
  return Response.json({
    results: [{ ...result, file: "10-plan/T1.md", snippet: `found ${searchParams.get("q")}` }],
    truncated: false,
  });
}

beforeEach(() => {
  runs = [summary("beta", { lifecycle: "planned" }), summary("alpha")];
  overview = "Overview text";
  streams = 0;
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
const rows = () => screen.getAllByRole("row").slice(1);
const changed = () => act(async () => void source.dispatchEvent(new Event("changed")));

describe("run table", () => {
  it("shows each run and filters", async () => {
    render(<App />);
    await link("beta");
    expect(rows()).toHaveLength(2);
    expect(rows()[0]!.textContent).toContain("2026-01-01betaplanplanned1/1");
    await user.selectOptions(screen.getByLabelText("Lifecycle"), "closed");
    expect(rows()).toHaveLength(1);
    await user.type(screen.getByLabelText("Filter by title or slug"), "zzz");
    expect(screen.queryAllByRole("link", { name: "alpha" })).toHaveLength(0);
    expect(location.search).toBe("?lifecycle=closed&q=zzz");
  });

  it("loads again on a change and keeps the filters", async () => {
    render(<App />);
    await link("beta");
    await user.selectOptions(screen.getByLabelText("Lifecycle"), "planned");
    runs = [summary("gamma", { lifecycle: "planned" }), ...runs];
    await changed();
    await link("gamma");
    expect(rows()).toHaveLength(2);
    expect((screen.getByLabelText("Lifecycle") as HTMLSelectElement).value).toBe("planned");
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
    await user.type(await screen.findByLabelText("Search this project"), "đồ thị{Enter}");
    await screen.findByText("found đồ thị");
    const href = `/p/p/runs/${summary("alpha").name}#10-plan/T1.md`;
    expect((await link("alpha")).getAttribute("href")).toBe(href);
    await user.click(await link("alpha"));
    await screen.findByText("Overview text");
    await waitFor(() => expect(location.hash).toBe("#10-plan/T1.md"));
  });
});
