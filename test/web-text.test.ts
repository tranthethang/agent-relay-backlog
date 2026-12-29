import { describe, expect, it } from "vitest";
import { legs } from "../src/web/relay.tsx";
import { fileLabel, formatMonth, plainSnippet, splitMatches, withoutTitle, formatDuration } from "../src/web/text.ts";

const marked = (text: string, query: string) =>
  splitMatches(text, query)
    .map((part) => (part.match ? `[${part.text}]` : part.text))
    .join("");

describe("text", () => {
  it("marks each word, without case or Vietnamese marks", () => {
    expect(marked("Đồ thị của run", "do thi")).toBe("[Đồ] [thị] của run");
    expect(marked("🏃 Relay relay", "RELAY")).toBe("🏃 [Relay] [relay]");
    expect(marked("İx run", "run")).toBe("İx [run]");
    expect(marked("text", " ")).toBe("text");
  });

  it("removes only a title that the page already shows", () => {
    expect(withoutTitle("# T1: Do it\n\nbody", "T1: Do it")).toBe("\nbody");
    expect(withoutTitle("# Other\n\nbody", "T1: Do it")).toBe("# Other\n\nbody");
    expect(withoutTitle("body", "body")).toBe("body");
  });

  it("names files, months, and snippets", () => {
    expect(fileLabel("20-implement/T2.md")).toBe("Report of T2");
    expect(fileLabel("notes.md")).toBe("Notes");
    expect(fileLabel("90-distill/knowledge/decision_06_markdown-makes-no-request.md")).toBe(
      "Knowledge: decision 06 markdown makes no request",
    );
    expect(fileLabel("90-distill/knowledge/loose-note.md")).toBe("Knowledge: loose note");
    expect(formatMonth("20261224")).toBe("December 2026");
    expect(formatMonth("bad")).toBe("No date");
    expect(plainSnippet("- Use `a` here")).toBe("Use a here");
  });
});

describe("relay track", () => {
  it("shows how far a run got", () => {
    expect(legs({ lifecycle: "implementing", stage: "implement", rounds: { self: 0, cross: 0 } })).toEqual(["done", "current", "pending", "pending"]);
    expect(legs({ lifecycle: "closed", stage: "self-review", rounds: { self: 0, cross: 0 } })).toEqual(["done", "done", "done", "pending"]);
    expect(legs({ lifecycle: "abandoned", stage: "plan", rounds: { self: 0, cross: 0 } })).toEqual(["stopped", "pending", "pending", "pending"]);
    expect(legs({ lifecycle: "", stage: "", rounds: { self: 0, cross: 0 } })).toEqual(["pending", "pending", "pending", "pending"]);
  });
});

describe("formatDuration", () => {
  it.each([
    [0, "0s"],
    [59_900, "59s"],
    [60_000, "1m 0s"],
    [70_000, "1m 10s"],
    [125 * 60_000, "2h 5m"],
    [24 * 3_600_000, "1d 0h"],
    [76 * 3_600_000, "3d 4h"],
    [null, "No data"],
  ])("formats %s", (ms, text) => {
    expect(formatDuration(ms)).toBe(text);
  });
});
