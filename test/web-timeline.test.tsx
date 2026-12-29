// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RunDetail, Span } from "../src/shared/types.ts";
import "./web-dom.ts";
import { Timeline } from "../src/web/Timeline.tsx";

afterEach(cleanup);

const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();
const span = (start: number, end: number | null): Span => ({
  start: at(start),
  end: end === null ? null : at(end),
});

function show(
  stages: Record<string, Span[]>,
  tasks: Record<string, Span[]> = {},
  lifecycle = "closed",
  onSelect = vi.fn(),
) {
  const run = {
    lifecycle,
    planTasks: Object.keys(tasks).map((id) => ({ id, title: `Do ${id}` })),
    timing: {
      stages: Object.entries(stages).map(([stage, spans]) => ({ stage, spans, total: null })),
      tasks: Object.entries(tasks).map(([id, spans]) => ({ id, spans, total: null, extra: [] })),
    },
  } as unknown as RunDetail;
  return render(<Timeline run={run} onSelect={onSelect} />);
}

const rowsOf = (container: HTMLElement) => [...container.querySelectorAll("[data-row]")];
const bars = (row: Element) =>
  [...row.querySelectorAll("rect")].map((rect) => {
    const x = Number(rect.getAttribute("x"));
    return { x, width: Number(rect.getAttribute("width")), end: x + Number(rect.getAttribute("width")) };
  });

describe("Timeline", () => {
  it("shows a row for each stage and task, with overlapping bars", () => {
    const { container } = show(
      {
        plan: [span(0, 2)],
        implement: [span(3, 20)],
        "self-review": [span(21, 22), span(23, 25)],
        "cross-review": [span(26, 28)],
      },
      { T1: [span(4, 12)], T2: [span(6, 15)] },
    );
    const rows = rowsOf(container);
    expect(rows.map((row) => row.getAttribute("data-row"))).toEqual([
      "plan",
      "implement",
      "T1",
      "T2",
      "self-review",
      "cross-review",
    ]);
    const [first] = bars(rows[2]!);
    const [second] = bars(rows[3]!);
    expect(second!.x).toBeLessThan(first!.end);
    expect(bars(rows[4]!)).toHaveLength(2);
  });

  it("shortens a long gap, but not one of 29 minutes", () => {
    const long = show({ plan: [span(0, 5)], implement: [span(5 + 3 * 1440, 10 + 3 * 1440)] });
    expect(screen.getByText("3d 0h")).toBeTruthy();
    expect(bars(rowsOf(long.container)[0]!)[0]!.width).toBeGreaterThan(100);
    cleanup();
    const short = show({ plan: [span(0, 5)], implement: [span(34, 39)] });
    expect(short.container.querySelector("line[stroke-dasharray]")).toBeNull();
  });

  it("labels the time after a break whose length is a long text", () => {
    const resume = 60 + 11 * 60 + 45;
    const { container } = show({ plan: [span(0, 60)], implement: [span(resume, resume + 60)] });
    expect(screen.getByText("11h 45m")).toBeTruthy();
    const start = bars(rowsOf(container)[1]!)[0]!.x;
    const ticks = [...container.querySelectorAll("[data-tick] line")];
    expect(ticks.map((line) => Number(line.getAttribute("x1")))).toContain(start);
  });

  it("gives each time label of a short run its own text", () => {
    for (const seconds of [40, 90, 300]) {
      const end = new Date(Date.parse(at(0)) + seconds * 1000).toISOString();
      const { container } = show({ plan: [{ start: at(0), end }] });
      const times = [...container.querySelectorAll("[data-tick]")].map((tick) =>
        tick.getAttribute("data-tick")!.split(" ").at(-1),
      );
      expect(times.length).toBeGreaterThanOrEqual(2);
      expect(new Set(times).size).toBe(times.length);
      cleanup();
    }
  });

  it("gives a short span 2 pixels", () => {
    const second: Span = { start: at(0), end: "2026-01-01T00:00:01.000Z" };
    const { container } = show({ plan: [second], implement: [span(1, 25)] });
    expect(bars(rowsOf(container)[0]!)[0]!.width).toBe(2);
  });

  it("is hidden without spans", () => {
    expect(show({}).container.innerHTML).toBe("");
  });

  it("colors an open span by the state of the run", () => {
    const active = show({ implement: [span(0, null)] }, {}, "implementing");
    expect(active.container.querySelector("rect")!.getAttribute("class")).toBe("fill-baton");
    cleanup();
    const stopped = show({ implement: [span(0, null)] }, {}, "abandoned");
    const rect = stopped.container.querySelector("rect")!;
    expect(rect.getAttribute("class")).toBe("fill-stopped");
    expect(rect.getAttribute("width")).toBe("20");
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("not finished");
    expect(screen.getByRole("img").getAttribute("aria-label")).not.toContain("time ");
  });

  it("ends an idle open span at timing.last with stopped color and no time", () => {
    const run = {
      lifecycle: "implementing",
      planTasks: [],
      timing: {
        stages: [{ stage: "implement", spans: [span(0, null)], total: null }],
        tasks: [],
        stageTime: null,
        first: at(0),
        last: at(10),
      },
    } as unknown as RunDetail;
    const { container } = render(<Timeline run={run} onSelect={vi.fn()} />);
    const rect = container.querySelector("rect")!;
    expect(rect.getAttribute("class")).toBe("fill-stopped");
    expect(Number(rect.getAttribute("width"))).toBeGreaterThanOrEqual(20);
    const label = screen.getByRole("img").getAttribute("aria-label")!;
    expect(label).toContain("not finished");
    expect(label).not.toContain("time ");
  });

  it("names each task bar, reaches it with Tab, and opens its task", async () => {
    const onSelect = vi.fn();
    show({}, { T1: [span(0, 2)] }, "closed", onSelect);
    const link = screen.getByRole("link", { name: /^T1: Do T1, start .+, end .+, time 2m 0s$/ });
    expect(link.getAttribute("href")).toBe("#10-plan/T1.md");
    const user = userEvent.setup();
    await user.tab();
    expect(document.activeElement).toBe(link);
    // jsdom does not turn Enter into a click on an SVG link. The browser does.
    await user.click(link);
    expect(onSelect).toHaveBeenCalledWith("10-plan/T1.md");
  });

  it("uses the task color when a timed task is not in the plan", () => {
    const run = {
      lifecycle: "closed",
      planTasks: [],
      timing: {
        stages: [],
        tasks: [{ id: "T1", spans: [span(0, 2)], total: 120_000, extra: [] }],
      },
    } as unknown as RunDetail;
    const { container } = render(<Timeline run={run} onSelect={vi.fn()} />);
    const rect = container.querySelector("rect")!;
    expect(rect.getAttribute("class")).toBe("fill-bar-task");
    expect(screen.getByRole("img", { name: /^T1, start .+, end .+, time 2m 0s$/ })).toBeTruthy();
  });

  it("fits the chart to the observed box width and updates on resize", () => {
    let notify: ((width: number) => void) | undefined;
    class MockResize {
      private cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb;
      }
      observe(target: Element) {
        notify = (width: number) =>
          this.cb(
            [{ target, contentRect: { width } as DOMRectReadOnly } as ResizeObserverEntry],
            this as unknown as ResizeObserver,
          );
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", MockResize);
    try {
      const { container } = show({ plan: [span(0, 50)] });
      expect(container.querySelector("svg")!.getAttribute("width")).toBe("712");

      act(() => notify?.(1232));
      expect(container.querySelector("svg")!.getAttribute("width")).toBe("1232");

      act(() => notify?.(800));
      expect(container.querySelector("svg")!.getAttribute("width")).toBe("800");

      act(() => notify?.(358));
      expect(container.querySelector("svg")!.getAttribute("width")).toBe("358");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("scrolls inside its box when there are many breaks", () => {
    let notify: ((width: number) => void) | undefined;
    class MockResize {
      private cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb;
      }
      observe(target: Element) {
        notify = (width: number) =>
          this.cb(
            [{ target, contentRect: { width } as DOMRectReadOnly } as ResizeObserverEntry],
            this as unknown as ResizeObserver,
          );
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", MockResize);
    try {
      // 5 segments separated by 2-hour gaps -> 4 breaks.
      const spans = [0, 1, 2, 3, 4].map((i) => span(i * 120, i * 120 + 10));
      const { container } = show({ plan: spans });
      act(() => notify?.(358));
      expect(Number(container.querySelector("svg")!.getAttribute("width"))).toBeGreaterThan(358);
      for (const rect of container.querySelectorAll("rect")) {
        expect(Number(rect.getAttribute("width"))).toBeGreaterThanOrEqual(2);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("shows at least two non-overlapping time labels for 50-minute and 11-hour runs, and both dates over midnight", () => {
    let notify: ((width: number) => void) | undefined;
    class MockResize {
      private cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb;
      }
      observe(target: Element) {
        notify = (width: number) =>
          this.cb(
            [{ target, contentRect: { width } as DOMRectReadOnly } as ResizeObserverEntry],
            this as unknown as ResizeObserver,
          );
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", MockResize);
    try {
      for (const minutes of [50, 11 * 60]) {
        const { container } = show({ plan: [span(0, minutes)] });
        for (const box of [1232, 358]) {
          act(() => notify?.(box));
          const ticks = [...container.querySelectorAll("[data-tick]")];
          expect(ticks.length).toBeGreaterThanOrEqual(2);
          // jsdom has no layout, so use the width of a wide character.
          let right = -Infinity;
          for (const label of container.querySelectorAll("[data-tick] text")) {
            const x = Number(label.getAttribute("x"));
            const width = label.textContent!.length * 7.2;
            const anchor = label.getAttribute("text-anchor");
            const left = anchor === "start" ? x : anchor === "end" ? x - width : x - width / 2;
            expect(left).toBeGreaterThan(right);
            right = left + width;
          }
          // Tick labels are hidden from screen readers.
          expect(ticks[0]!.closest('[aria-hidden="true"]')).toBeTruthy();
        }
        cleanup();
      }

      // A 26-hour continuous run always crosses local midnight regardless of timezone.
      const midnight = show({ plan: [span(0, 26 * 60)] });
      act(() => notify?.(1232));
      const labels = [...midnight.container.querySelectorAll("[data-tick]")].map(
        (el) => el.getAttribute("data-tick")!,
      );
      const dated = labels.filter((label) => /^\d{2}-\d{2} /.test(label));
      expect(dated.length).toBeGreaterThanOrEqual(2);
      expect(new Set(dated.map((label) => label.slice(0, 5))).size).toBeGreaterThanOrEqual(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("shows only the legend items present in the chart", () => {
    show({ plan: [span(0, 2)] }, { T1: [span(2, 5)] }, "closed");
    const list = screen.getByRole("list", { name: "Timeline legend" });
    expect(within(list).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Stage",
      "Task",
    ]);
    cleanup();

    show({ plan: [span(0, 2)], implement: [span(2, null)] }, {}, "abandoned");
    const list2 = screen.getByRole("list", { name: "Timeline legend" });
    expect(within(list2).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Stage",
      "Not finished",
    ]);
  });
});
