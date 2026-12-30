// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Review, RunDetail, StageTiming } from "../src/shared/types.ts";
import "./web-dom.ts";
import { App } from "../src/web/App.tsx";
import { isStageCompleted, STAGES } from "../src/web/relay.tsx";
import { keyOf, readEntries } from "../src/web/translation/cache.ts";
import { translation } from "../src/web/translation/engine.ts";

const NAME = "20260101-1767225600-alpha";
const LABEL = "Translated when the stage is completed";
const START = "2026-01-01T00:00:00Z";
const END = "2026-01-01T00:01:00Z";

/** One letter for each span of a stage: "d" is done and "o" is open. */
const stage = (name: string, spans: string): StageTiming => ({
  stage: name,
  spans: [...spans].map((span) => ({ start: START, end: span === "d" ? END : null })),
  total: null,
});

const review = (kind: "self" | "cross", round: string): Review => ({
  kind,
  round,
  markdown: `${kind} notes ${round}`,
  tool: "codex",
  model: "",
  findings: [],
  unverified: [],
  open: [],
});

let run: RunDetail;
let notes: string;
let sent: string[];
let source: EventTarget;

class FakeEventSource extends EventTarget {
  constructor() {
    super();
    source = this;
  }
  close() {}
}

async function fakeFetch(url: string): Promise<Response> {
  const [, , , id, kind] = new URL(url, location.origin).pathname.split("/");
  if (!id) {
    const project = { id: "p", name: "p", path: "/p", exists: true, hasAgentRelay: true };
    return Response.json({ projects: [project] });
  }
  if (kind === "runs") return Response.json({ run });
  const brainstorm = { name: "20260101-idea", ymd: "20260101", slug: "idea", title: "Idea" };
  return Response.json({ brainstorm: { ...brainstorm, problems: [], notes, open: [] } });
}

beforeEach(() => {
  run = {
    name: NAME,
    ymd: "20260101",
    id: "1767225600",
    slug: "alpha",
    title: "alpha",
    lifecycle: "implementing",
    stage: "implement",
    approved: true,
    rounds: { self: 0, cross: 0 },
    tasks: [],
    problems: [],
    timing: { stages: [], tasks: [], stageTime: null, first: null, last: null },
    outcome: { tests: {}, notes: [] },
    overview: "overview text",
    planTasks: [
      { id: "T1", title: "Do T1", status: "done", deps: [], files: [], plan: "task plan", report: "task report" },
    ],
    reviews: [],
    knowledge: [],
  };
  notes = "";
  sent = [];
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("fetch", fakeFetch);
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("scrollTo", () => {});
  vi.stubGlobal("Translator", {
    availability: async () => "available",
    create: async () => ({
      inputQuota: Infinity,
      measureInputUsage: async () => 0,
      translate: async (text: string) => {
        sent.push(text);
        return `vi:${text}`;
      },
      destroy: () => {},
    }),
  });
});

afterEach(async () => {
  cleanup();
  translation.turnOff();
  await translation.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const user = userEvent.setup();

async function open(path: string) {
  history.replaceState(null, "", `/p/p/${path}`);
  render(<App />);
  await act(() => translation.start());
  await act(() => translation.turnOn());
}
const openRun = (hash = "") => open(`runs/${NAME}${hash}`);
const changed = () => act(async () => void source.dispatchEvent(new Event("changed")));
/** Let every translation arrive. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)));

describe("run page", () => {
  it("translates the completed stages during a cross-review", async () => {
    run.lifecycle = "reviewing";
    run.stage = "cross-review";
    run.reviews = [review("self", "01"), review("cross", "01")];
    run.timing.stages = [
      stage("plan", "d"),
      stage("implement", "d"),
      stage("self-review", "d"),
      stage("cross-review", "o"),
    ];
    await openRun();
    await screen.findByText("vi:overview text");
    await screen.findByText("vi:task report");
    await screen.findByText("vi:self notes 01");
    await user.click(screen.getByRole("tab", { name: "Plan" }));
    await screen.findByText("vi:task plan");
    expect(screen.getByText("cross notes 01")).toBeTruthy();
    expect(screen.getAllByText(LABEL)).toHaveLength(1);
    expect(sent).not.toContain("cross notes 01");
  });

  it("translates a completed plan before implement starts", async () => {
    run.lifecycle = "planned";
    run.stage = "plan";
    run.timing.stages = [stage("plan", "d")];
    await openRun();
    await screen.findByText("vi:overview text");
  });

  it("keeps the report of a done task during implement", async () => {
    run.timing.stages = [stage("plan", "d"), stage("implement", "o")];
    await openRun();
    await screen.findByText("vi:overview text");
    expect(screen.getByText("task report")).toBeTruthy();
    expect(sent).toEqual(["overview text"]);
  });

  it("returns to the original for a second round, then uses the cache", async () => {
    run.lifecycle = "reviewing";
    run.stage = "self-review";
    run.reviews = [review("self", "01")];
    run.timing.stages = [stage("plan", "d"), stage("implement", "d"), stage("self-review", "d")];
    await openRun();
    await screen.findByText("vi:self notes 01");

    run = { ...run, reviews: [review("self", "01"), review("self", "02")] };
    run.timing = { ...run.timing, stages: [...run.timing.stages.slice(0, 2), stage("self-review", "do")] };
    await changed();
    await screen.findByText("self notes 01");
    expect(screen.getByText("self notes 02")).toBeTruthy();
    expect(screen.getAllByText(LABEL)).toHaveLength(2);

    run = { ...run };
    run.timing = { ...run.timing, stages: [...run.timing.stages.slice(0, 2), stage("self-review", "dd")] };
    await changed();
    await screen.findByText("vi:self notes 01");
    await screen.findByText("vi:self notes 02");
    expect(sent.filter((text) => text === "self notes 01")).toHaveLength(1);
  });

  it("translates all of a closed run, also with an open span", async () => {
    run.lifecycle = "closed";
    run.reviews = [review("cross", "01")];
    run.timing.stages = [stage("plan", "d"), stage("cross-review", "o")];
    run.knowledge = [
      {
        id: "01", type: "gotcha", slug: "one", title: "One", file: "gotcha_01_one.md",
        scope: [], origin: "", evidence: [], markdown: "known thing",
      },
    ];
    await openRun("#90-distill/knowledge/gotcha_01_one.md");
    for (const text of ["overview text", "task report", "cross notes 01", "known thing"]) {
      await screen.findByText(`vi:${text}`);
    }
    expect(screen.queryByText(LABEL)).toBeNull();
  });

  it("keeps the knowledge of an open run in the original", async () => {
    run.lifecycle = "reviewing";
    run.stage = "self-review";
    run.timing.stages = STAGES.map((name) => stage(name, "d"));
    run.knowledge = [
      {
        id: "01", type: "gotcha", slug: "one", title: "One", file: "gotcha_01_one.md",
        scope: [], origin: "", evidence: [], markdown: "known thing",
      },
    ];
    await openRun("#90-distill/knowledge/gotcha_01_one.md");
    await screen.findByText("vi:overview text");
    await settle();
    expect(screen.getByText("known thing")).toBeTruthy();
    expect(screen.getAllByText(LABEL)).toHaveLength(1);
    expect(sent).not.toContain("known thing");
  });

  it("records the project of the page in the cache", async () => {
    run.lifecycle = "closed";
    await openRun();
    await screen.findByText("vi:overview text");
    await settle();
    const key = await keyOf("en-vi", "overview text");
    expect((await readEntries([key])).get(key)?.projects).toEqual(["p"]);
  });

  it("sends nothing from closed parts until the user opens them", async () => {
    run.lifecycle = "closed";
    run.planTasks = ["T1", "T2"].map((id) => ({
      ...run.planTasks[0]!, id, title: `Do ${id}`, report: `report of ${id}`,
    }));
    const finding = { id: "F1", severity: "low", file: "", line: null, status: "fixed", evidence: "why" };
    run.reviews = [{ ...review("self", "01"), findings: [finding] }];
    await openRun();
    await screen.findByText("vi:overview text");
    await settle();
    expect(sent).toEqual(["overview text"]);
    await user.click(screen.getByRole("button", { name: /Do T2/ }));
    await screen.findByText("vi:report of T2");
    await user.click(screen.getByRole("button", { name: "Review notes" }));
    await screen.findByText("vi:self notes 01");
    expect(sent).toEqual(["overview text", "report of T2", "self notes 01"]);
  });

  it("opens the task in the address and scrolls to it", async () => {
    run.lifecycle = "closed";
    run.planTasks = ["T1", "T2"].map((id) => ({ ...run.planTasks[0]!, id, plan: `plan of ${id}` }));
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    await openRun("#10-plan/T2.md");
    await screen.findByText("vi:plan of T2");
    expect(scroll.mock.contexts).toContain(document.getElementById("10-plan/T2.md"));
  });
});

describe("isStageCompleted", () => {
  it("follows legs() for a run without stage events", () => {
    const done = (extra: Partial<RunDetail>) =>
      STAGES.filter((name) => isStageCompleted({ ...run, ...extra }, name));
    expect(done({})).toEqual(["plan"]);
    expect(done({ stage: "self-review", rounds: { self: 1, cross: 0 } })).toEqual(["plan", "implement"]);
    expect(done({ lifecycle: "abandoned" })).toEqual([...STAGES]);
  });
});

describe("brainstorm page", () => {
  it("translates the notes and the table of contents", async () => {
    notes = "# First part\n\ntext\n\n## Second `part`\n\nmore";
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    await open("brainstorms/20260101-idea");
    const button = await screen.findByRole("button", { name: "vi:Second part" });
    expect(screen.getByRole("button", { name: "vi:First part" })).toBeTruthy();
    await user.click(button);
    const heading = screen.getByRole("heading", { name: "vi:Second part" });
    expect(scroll.mock.contexts.at(-1)).toBe(heading);
    act(() => translation.turnOff());
    await user.click(await screen.findByRole("button", { name: "Second part" }));
    const original = screen.getByRole("heading", { name: "Second part" });
    expect(scroll.mock.contexts.at(-1)).toBe(original);
    expect(original.isConnected).toBe(true);
  });
});
