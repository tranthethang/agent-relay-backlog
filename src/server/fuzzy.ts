import MiniSearch, { type QueryCombination } from "minisearch";
import { fold } from "../shared/query.ts";
import { best, type Scored, type SearchItem, type Section } from "./search.ts";

const NON_WORD = /[^\p{L}\p{N}]+/gu;
const HAS_DIGIT = /\p{N}/u;
/** A longer word is not a typing error, and the cost of its swaps grows with the square of its length. */
const MAX_SWAP_LENGTH = 64;

/** Fold text and split at each character that is not a letter or a digit. */
function tokenize(text: string): string[] {
  return fold(text).split(NON_WORD).filter(Boolean);
}

/** True when the query has plain words only (no quotes, no -word or --flag). */
export function isPlainQuery(text: string): boolean {
  return !text.includes('"') && !/(?:^|\s)-/.test(text);
}

/** Every distinct word obtained by swapping two adjacent characters. */
function swaps(word: string): string[] {
  const chars = [...word];
  const out: string[] = [];
  for (let i = 0; i < chars.length - 1; i++) {
    if (chars[i] === chars[i + 1]) continue;
    const copy = [...chars];
    [copy[i], copy[i + 1]] = [copy[i + 1]!, copy[i]!];
    out.push(copy.join(""));
  }
  return out;
}

/** One query part for each word. */
function queryParts(words: string[]): QueryCombination[] {
  return words.map((word) => {
    const hasDigit = HAS_DIGIT.test(word);
    const main: QueryCombination = {
      queries: [word],
      prefix: word.length >= 3,
      fuzzy: !hasDigit && word.length >= 5 ? 1 : false,
    };
    const swapped = !hasDigit && word.length >= 4 && word.length <= MAX_SWAP_LENGTH ? swaps(word) : [];
    if (swapped.length === 0) return main;
    return {
      combineWith: "OR",
      queries: [main, { combineWith: "OR", queries: swapped, fuzzy: false, prefix: false }],
    };
  });
}

type DocMeta =
  | { isTitle: true; item: SearchItem }
  | { isTitle: false; item: SearchItem; section: Section };

interface IndexedDoc {
  id: number;
  text: string;
}

/**
 * Fallback search with MiniSearch when exact search finds nothing.
 * Indexes titles and sections in memory for the current request only.
 */
export function fuzzySearch(items: SearchItem[], text: string): Scored[] {
  if (!isPlainQuery(text)) return [];
  const words = tokenize(text);
  if (words.length === 0) return [];

  const meta: DocMeta[] = [];
  const docs: IndexedDoc[] = [];
  for (const item of items) {
    docs.push({ id: meta.length, text: `${item.title} ${item.slug}` });
    meta.push({ isTitle: true, item });
    for (const section of item.sections) {
      if (section.passages.length === 0) continue;
      docs.push({ id: meta.length, text: section.passages.join("\n") });
      meta.push({ isTitle: false, item, section });
    }
  }
  if (docs.length === 0) return [];

  const index = new MiniSearch<IndexedDoc>({
    fields: ["text"],
    tokenize,
    processTerm: (term) => term,
  });
  index.addAll(docs);

  const parts = queryParts([...new Set(words)]);
  const hits = index.search({ combineWith: "AND", queries: parts });
  if (hits.length === 0) return [];
  // The terms that each word of the query found, so that a snippet can show every word.
  const found = parts.map((part) => new Set(index.search(part).flatMap((hit) => hit.terms)));

  const maxScore = hits.reduce((max, hit) => Math.max(max, hit.score), 0);
  const results: Scored[] = [];
  for (const hit of hits) {
    const entry = meta[hit.id as number];
    if (!entry) continue;
    const matched = [...new Set(hit.terms)];
    const base = {
      kind: entry.item.kind,
      name: entry.item.name,
      title: entry.item.title,
    };
    if (entry.isTitle) {
      results.push({
        ...base,
        scope: "title",
        file: "",
        snippet: entry.item.title,
        words: matched,
        // Rank title results ahead of file results, keeping relative MiniSearch scores.
        score: maxScore + 1 + hit.score,
      });
    } else {
      const match = best(
        entry.section,
        { terms: matched, without: [] },
        found.map((terms) => matched.filter((term) => terms.has(term))),
      );
      results.push({
        ...base,
        scope: entry.section.scope,
        file: entry.section.file,
        snippet: match?.snippet ?? entry.section.passages[0] ?? "",
        words: matched,
        score: hit.score,
      });
    }
  }
  return results;
}
