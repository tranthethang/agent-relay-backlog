// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RunTask } from "../src/shared/types.ts";
import "./web-dom.ts";
import { TaskGraph } from "../src/web/TaskGraph.tsx";

afterEach(cleanup);

const tasks = (deps: Record<string, string[]>): RunTask[] =>
  Object.entries(deps).map(([id, list]) => ({
    id,
    title: `A long title for the task ${id}`,
    status: "done",
    deps: list,
    files: [],
    plan: "",
    report: "",
  }));

const show = (deps: Record<string, string[]>, onSelect = vi.fn()) =>
  render(<TaskGraph tasks={tasks(deps)} onSelect={onSelect} />);

const diamond = { T1: [], T2: ["T1"], T3: ["T1"], T4: ["T2", "T3"] };

describe("TaskGraph", () => {
  it("puts each task after its dependencies", () => {
    const { container } = show(diamond);
    const columns = [...container.querySelectorAll("a")].map((node) => node.dataset.column);
    expect(columns).toEqual(["0", "1", "1", "2"]);
    expect(container.querySelectorAll("[data-edge]")).toHaveLength(4);
    expect(screen.getByText("T4 comes after T2, T3")).toBeTruthy();
  });

  it.each<[string, Record<string, string[]>]>([
    ["one task", { T1: [] }],
    ["a chain", { T1: [], T2: ["T1"], T3: ["T2"] }],
    ["no dependencies", { T1: [], T2: [], T3: [] }],
    ["a loop", { T1: ["T2"], T2: ["T1"] }],
    ["a loop after a task", { T1: [], T2: ["T1", "T3"], T3: ["T2"] }],
  ])("shows no graph for %s", (_, deps) => {
    expect(show(deps).container.innerHTML).toBe("");
  });

  it("ignores a dependency on a missing task or on itself", () => {
    const { container } = show({ T1: ["T1"], T2: ["T1", "T9"], T3: ["T1"] });
    expect([...container.querySelectorAll<SVGElement>("[data-edge]")].map((edge) => edge.dataset.edge)).toEqual(
      ["T1 T2", "T1 T3"],
    );
  });

  it("names each node with its full title, reaches it with Tab, and opens its task", async () => {
    const onSelect = vi.fn();
    show(diamond, onSelect);
    const user = userEvent.setup();
    const link = screen.getByRole("link", { name: "T1: A long title for the task T1, Done" });
    await user.tab();
    expect(document.activeElement).toBe(link);
    await user.click(link);
    expect(onSelect).toHaveBeenCalledWith("10-plan/T1.md");
  });
});
