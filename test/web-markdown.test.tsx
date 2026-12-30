// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { act } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Markdown, TranslationProject } from "../src/web/Markdown.tsx";
import { translation } from "../src/web/translation/engine.ts";
import { rehypeTranslate } from "../src/web/translation/rehype.ts";

let answer: (text: string) => string | Promise<string>;
let sent: string[];

beforeEach(async () => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.spyOn(console, "debug").mockImplementation(() => {});
  sent = [];
  answer = (text) => `«${text}»`;
  vi.stubGlobal("Translator", {
    availability: async () => "available",
    create: async () => ({
      inputQuota: Infinity,
      measureInputUsage: async () => 0,
      translate: async (text: string) => {
        sent.push(text);
        return answer(text);
      },
      destroy: () => {},
    }),
  });
  await translation.start();
});

afterEach(async () => {
  cleanup();
  translation.turnOff();
  await translation.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const turnOn = () => act(() => translation.turnOn());

/** The page and the units after the plugin alone. */
function apply(markdown: string, get: (unit: string) => string | undefined = (unit) => `«${unit}»`) {
  let units: string[] = [];
  const options = { get, onUnits: (found: string[]) => (units = found) };
  const { container } = render(
    <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[[rehypeTranslate, options]]}>
      {markdown}
    </ReactMarkdown>,
  );
  return { container, units };
}

it("translates a paragraph and keeps its code and links", () => {
  const { container, units } = apply(
    "Run `npm test` **before you\nmerge** the [open request](https://example.com/a).",
  );
  expect(units).toEqual(["Run [[0]] [[1]] the [[2]].", "before you merge", "open request"]);
  expect(container.querySelector("p > span")!.getAttribute("lang")).toBe("vi");
  expect(container.textContent).toBe("«Run npm test «before you merge» the «open request».»");
  expect(container.querySelector("code")!.textContent).toBe("npm test");
  expect(container.querySelector("a")!.getAttribute("href")).toBe("https://example.com/a");
});

it("puts each element in its new place", () => {
  const { container } = apply("Use `a` before `b`.", () => "Trước [[1]] thì dùng [[0]].");
  expect(container.textContent).toBe("Trước b thì dùng a.");
  expect([...container.querySelectorAll("code")].map((code) => code.textContent)).toEqual(["b", "a"]);
});

it("uses another marker when the text holds the first one", () => {
  const { container, units } = apply("Keep [[0]] and `x` here.");
  expect(units).toEqual(["Keep [[0]] and {{0}} here."]);
  expect(container.textContent).toBe("«Keep [[0]] and x here.»");
});

it("does not take code, URLs, symbols, or Vietnamese text", () => {
  const { container, units } = apply(
    [
      "```ts\nconst name = 1;\n```",
      "    indented code",
      "`only code`",
      "<https://example.com/path>",
      "1. 2 + 3 = 5",
      "Dữ liệu **cache** nằm ở `here`",
      "A café is open",
    ].join("\n\n"),
  );
  expect(units).toEqual(["A café is open"]);
  expect(container.querySelector("pre")!.textContent).toBe("const name = 1;\n");
  expect(container.textContent).toContain("Dữ liệu cache nằm ở here");
});

it("keeps the structure of lists, task lists, tables, and quotes", () => {
  const markdown = [
    "- One\n  - Two `x`\n- [x] Done\n- [ ] Open",
    "| Name | Use |\n| :-- | --: |\n| `id` | A key |",
    "> Quote\n>\n> # Title",
  ].join("\n\n");
  const { container, units } = apply(markdown);
  expect(units).toEqual(
    ["One", "Two [[0]]", "Done", "Open", "Name", "Use", "A key", "Quote", "Title"],
  );
  const tags = (root: Element) =>
    [...root.querySelectorAll("*")].map((node) => node.tagName).filter((tag) => tag !== "SPAN");
  const plain = render(<ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown}</ReactMarkdown>);
  expect(tags(container)).toEqual(tags(plain.container));
  expect(container.querySelectorAll("input:checked")).toHaveLength(1);
});

it("shows a hostile translation as plain text", async () => {
  answer = () => "<script>window.hacked = 1</script> [x](javascript:window.hacked=1)";
  const { container } = render(<Markdown translate="ready">Hello</Markdown>);
  await turnOn();
  await waitFor(() => expect(container.textContent).toContain("<script>"));
  expect(container.querySelector("script, a")).toBeNull();
  expect(container.textContent).toContain("[x](javascript:window.hacked=1)");
});

it("shows the original first and changes each unit when it arrives", async () => {
  const answers = new Map<string, (text: string) => void>();
  answer = (text) => new Promise((resolve) => answers.set(text, resolve));
  const { container } = render(
    <TranslationProject value="p">
      <Markdown translate="ready">{"First\n\nSecond"}</Markdown>
    </TranslationProject>,
  );
  await turnOn();
  await waitFor(() => expect(answers.has("First")).toBe(true));
  expect(container.textContent).toBe("First\nSecond");
  await act(async () => answers.get("First")!("Một"));
  await waitFor(() => expect(container.textContent).toBe("Một\nSecond"));
  await waitFor(() => expect(answers.has("Second")).toBe(true));
  await act(async () => answers.get("Second")!("Hai"));
  await waitFor(() => expect(container.textContent).toBe("Một\nHai"));

  act(() => translation.turnOff());
  expect(container.textContent).toBe("First\nSecond");
});

it("translates again after a clear", async () => {
  const { container } = render(<Markdown translate="ready">Hello</Markdown>);
  await turnOn();
  await waitFor(() => expect(container.textContent).toBe("«Hello»"));
  answer = () => "Xin chào";
  await act(() => translation.clear());
  await waitFor(() => expect(container.textContent).toBe("Xin chào"));
});

it("shows a label and the original while the text waits", async () => {
  render(<Markdown translate="waiting">Hello</Markdown>);
  expect(screen.queryByText("Translated when the stage is completed")).toBeNull();
  await turnOn();
  expect(screen.getByText("Translated when the stage is completed")).toBeTruthy();
  expect(screen.getByText("Hello")).toBeTruthy();
  expect(sent).toEqual([]);
});

it("changes nothing without the prop or with the feature off", async () => {
  const markdown = "# Title\n\nText **bold**\n\n<b>raw</b>";
  const none = render(<Markdown>{markdown}</Markdown>);
  const ready = render(<Markdown translate="ready">{markdown}</Markdown>);
  const before = none.container.innerHTML;
  expect(before).toBe(
    '<div class="markdown"><h2>Title</h2>\n<p>Text <strong>bold</strong></p>\n<p>&lt;b&gt;raw&lt;/b&gt;</p></div>',
  );
  expect(ready.container.innerHTML).toBe(before);
  await turnOn();
  await waitFor(() => expect(ready.container.innerHTML).not.toBe(before));
  expect(none.container.innerHTML).toBe(before);
});
