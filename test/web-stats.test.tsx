// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Distribution, StatsResponse } from "../src/shared/types.ts";
import "./web-dom.ts";
import { App } from "../src/web/App.tsx";

const RUN = "20261001-1767225600-alpha";
const MINUTE = 60_000;

const none: Distribution = { count: 0, median: null, p90: null, mean: null, max: null };

const full = (): StatsResponse => ({
  runs: 3,
  runsWithoutEvents: 1,
  stageTime: 90 * MINUTE,
  calendarTime: 3 * 24 * 60 * MINUTE,
  task: { count: 4, median: 150_000, p90: 10 * MINUTE, mean: 4 * MINUTE, max: 11 * MINUTE },
  stages: [{ stage: "plan", times: none }],
  runStageTime: none,
  longTasks: [{ run: RUN, title: "Alpha", task: "T2", taskTitle: "Big job", time: 61 * MINUTE }],
  months: [
    { month: "2026-10", total: 2, lifecycles: { closed: 2 } },
    { month: "2026-12", total: 1, lifecycles: { closed: 1 } },
  ],
  findings: [{ severity: "high", count: 2, open: 1 }],
  problems: [],
});

let stats: StatsResponse;
let source: EventTarget;

class FakeEventSource extends EventTarget {
  constructor() {
    super();
    source = this;
  }
  close() {}
}

async function fakeFetch(url: string): Promise<Response> {
  const { pathname } = new URL(url, location.origin);
  if (pathname === "/api/projects") {
    const project = { id: "p", name: "p", path: "/p", exists: true, hasAgentRelay: true };
    return Response.json({ projects: [project] });
  }
  if (pathname === "/api/projects/p/stats") return Response.json(stats);
  const run = {
    name: RUN,
    ymd: "20261001",
    title: "Alpha",
    lifecycle: "closed",
    stage: "plan",
    approved: true,
    rounds: { self: 0, cross: 0 },
    tasks: [],
    problems: [],
    overview: "Overview text",
    timing: { stages: [], tasks: [], stageTime: null, first: null, last: null },
    planTasks: ["T1", "T2"].map((id) => ({
      id,
      title: `Do ${id}`,
      status: "done",
      deps: [],
      files: [],
      plan: `plan of ${id}`,
      report: "",
    })),
    reviews: [],
    knowledge: [],
  };
  return Response.json({ run });
}

beforeEach(() => {
  stats = full();
  vi.stubGlobal("fetch", fakeFetch);
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("scrollTo", () => {});
  history.replaceState(null, "", "/p/p/stats");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const open = async () => {
  render(<App />);
  await screen.findByRole("heading", { level: 1, name: "Stats" });
};
const main = () => document.querySelector("main")!.textContent!;
const cells = (name: string) =>
  within(screen.getByRole("row", { name: new RegExp(`^${name}`) }))
    .getAllByRole("cell")
    .map((cell) => cell.textContent);

describe("stats page", () => {
  it("shows both project times and the distribution in order", async () => {
    await open();
    expect(main()).toContain("Stage time1h 30mThe stage times of all runs, added together.");
    expect(main()).toContain("Calendar time3d 0hFrom the first event");
    const headers = screen.getAllByRole("columnheader").map((cell) => cell.textContent);
    expect(headers).toEqual(["Time of", "Count", "Median", "p90", "Mean", "Longest"]);
    expect(cells("Task")).toEqual(["4", "2m 30s", "10m 0s", "4m 0s", "11m 0s"]);
    expect(main()).toContain("1 run of 3 has no events");
    expect(main()).toContain("Each review round counts by itself");
    expect(main()).toContain("High2 findings1 open when recorded");
  });

  it("shows No data for null values", async () => {
    await open();
    expect(cells("Plan")).toEqual(["0", "No data", "No data", "No data", "No data"]);
  });

  it("shows a month without a run as 0", async () => {
    await open();
    expect(main()).toContain("October 20262November 20260December 20261");
  });

  it("links a long task to its task, and opens it", async () => {
    await open();
    const link = screen.getByRole("link", { name: "T2: Big job" });
    expect(link.getAttribute("href")).toBe(`/p/p/runs/${RUN}#10-plan/T2.md`);
    await userEvent.setup().click(link);
    await screen.findByText("plan of T2");
    expect(screen.queryByText("plan of T1")).toBeNull();
  });

  it("marks the Stats tab only", async () => {
    await open();
    const tabs = within(screen.getByRole("navigation", { name: "Project" })).getAllByRole("link");
    expect(tabs.map((tab) => [tab.textContent, tab.getAttribute("aria-current")])).toEqual([
      ["Runs", null],
      ["Brainstorms", null],
      ["Stats", "page"],
    ]);
  });

  it("loads again on a change", async () => {
    await open();
    stats = { ...full(), stageTime: 5000 };
    await act(async () => void source.dispatchEvent(new Event("changed")));
    await screen.findByText("5s");
  });

  it("shows an empty state without runs", async () => {
    stats = { ...full(), runs: 0 };
    await open();
    screen.getByText("This project has no runs yet.");
    expect(screen.queryByRole("table")).toBeNull();
  });
});
