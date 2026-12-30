/**
 * Put translations into parsed Markdown. A translation is always a text node, so it can never become
 * Markdown or HTML.
 *
 * A unit is one run of text and inline elements in a block. Each inline element is a placeholder in
 * the unit, and its own text is a separate unit.
 */
import type { Element, ElementContent, Root, RootContent } from "hast";
import { MARKERS, TARGET } from "./engine.ts";

const INLINE = new Set(["a", "strong", "em", "del", "code", "br", "img", "sup", "sub"]);

/** Letters that only Vietnamese has. It shares others, such as "é", with English loan words. */
const VIETNAMESE = /[ăđơư\u1ea0-\u1ef9]/i;
const LETTER = /\p{L}/u;
const URL_ONLY = /^(?:https?:\/\/|www\.|mailto:)\S+$|^[^\s@]+@[^\s@]+$/i;

export interface TranslateOptions {
  /** The translation of a unit, when there is one. */
  get: (unit: string) => string | undefined;
  /** Gets all units of the text, also those with a translation. */
  onUnits: (units: string[]) => void;
}

/** "raw" is HTML in the source. The page shows it as text, so it stays as it is. */
const isInline = (node: RootContent): boolean =>
  node.type === "element" ? INLINE.has(node.tagName) : node.type !== "doctype";

export function rehypeTranslate({ get, onUnits }: TranslateOptions) {
  return (tree: Root): void => {
    const units: string[] = [];

    const translateRun = (run: ElementContent[]): ElementContent[] => {
      const source = run.map((node) => (node.type === "text" ? node.value : "")).join("");
      // The text is already Vietnamese. Its bold text and links are too.
      if (VIETNAMESE.test(source.normalize("NFC"))) return run;
      const marker = MARKERS.find(({ pattern }) => source.search(pattern) === -1);
      const elements: ElementContent[] = [];
      let unit = "";
      if (marker && LETTER.test(source) && !URL_ONLY.test(source.trim())) {
        for (const node of run) {
          if (node.type === "text") unit += node.value;
          else unit += marker.make(elements.push(node) - 1);
        }
      }
      const [, before, text, after] = /^(\s*)([^]*?)(\s*)$/.exec(unit)!;
      // A line break in the source is only a space on the page.
      const key = text!.replace(/[ \t\r\n]+/g, " ");
      if (key) units.push(key);
      for (const node of run) if (node.type === "element") walk(node);
      const translated = key ? get(key) : undefined;
      if (!marker || translated === undefined) return run;
      // The pattern has one group, so each second part is the number of a placeholder.
      const children = translated
        .split(marker.pattern)
        .map((part, index): ElementContent | undefined =>
          index % 2 ? elements[Number(part)] : { type: "text", value: part },
        )
        .filter((node) => node !== undefined);
      return [
        { type: "text", value: before! },
        { type: "element", tagName: "span", properties: { lang: TARGET }, children },
        { type: "text", value: after! },
      ];
    };

    const walk = (parent: Root | Element): void => {
      if (parent.type === "element" && ["code", "pre"].includes(parent.tagName)) return;
      const children: RootContent[] = [];
      let run: ElementContent[] = [];
      const endRun = () => {
        if (run.length > 0) children.push(...translateRun(run));
        run = [];
      };
      for (const node of parent.children) {
        if (isInline(node)) {
          run.push(node as ElementContent);
          continue;
        }
        endRun();
        if (node.type === "element") walk(node);
        children.push(node);
      }
      endRun();
      parent.children = children as ElementContent[];
    };

    walk(tree);
    onUnits(units);
  };
}
