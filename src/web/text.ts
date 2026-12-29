/** Text helpers. */
import { fold, parseQuery } from "../shared/query.ts";

export const formatDate = (ymd: string): string =>
  ymd.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");

/** "20261224" becomes "December 2026". */
export function formatMonth(ymd: string): string {
  const match = /^(\d{4})(\d{2})/.exec(ymd);
  if (!match) return "No date";
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1));
  return date.toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** "42s", "1m 10s", "2h 5m", or "3d 4h". Null gives "No data". */
export function formatDuration(ms: number | null): string {
  if (ms === null) return "No data";
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/** Group a list by a key. The groups keep the order of the list. */
export function groupBy<T>(items: T[], key: (item: T) => string): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return [...groups];
}

export const plural = (count: number, noun: string): string =>
  `${count} ${noun}${count === 1 ? "" : "s"}`;

/** "self-review" becomes "Self-review". */
export const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Split a text into parts, so that each word and phrase of the query can be marked. */
export function splitMatches(text: string, query: string): { text: string; match: boolean }[] {
  const chars = [...text.normalize("NFC")];
  // A folded character can be longer or shorter than the original. Remember where each part is from.
  let folded = "";
  const origin: number[] = [];
  chars.forEach((char, index) => {
    const part = fold(char);
    folded += part;
    for (let unit = 0; unit < part.length; unit++) origin.push(index);
  });
  const parts: { text: string; match: boolean }[] = [];
  let shown = 0;
  const add = (end: number, match: boolean) => {
    if (end > shown) parts.push({ text: chars.slice(shown, end).join(""), match });
    shown = Math.max(shown, end);
  };
  const needles = parseQuery(query).terms;
  for (let at = 0; at < folded.length; at++) {
    // The longest word wins, so that "review" is marked whole when "re" is also a word.
    const length = Math.max(0, ...needles.filter((word) => folded.startsWith(word, at)).map((word) => word.length));
    if (length === 0) continue;
    add(origin[at]!, false);
    add(origin[at + length - 1]! + 1, true);
    at += length - 1;
  }
  add(chars.length, false);
  return parts;
}

/** A brainstorm without a title has its slug as title. Make it readable: "audit-fixes" becomes "Audit fixes". */
export const readableTitle = ({ title, slug }: { title: string; slug: string }): string =>
  title === slug ? sentence(slug.replaceAll("-", " ")) : title;

/** The title of a search result. Its directory name ends with its slug. */
export const readableName = ({ name, title }: { name: string; title: string }): string =>
  readableTitle({ title, slug: name.endsWith(`-${title}`) ? title : "" });

/** Name a file of a run or brainstorm: "10-plan/T1.md" becomes "Plan of T1". */
export function fileLabel(file: string): string {
  const [, folder, name] = /^(?:(.+)\/)?([^/]+)\.md$/.exec(file) ?? [];
  if (file === "open.json") return "Open questions";
  if (!name) return file;
  if (folder === "10-plan") return name === "overview" ? "Plan overview" : `Plan of ${name}`;
  if (folder === "20-implement") return `Report of ${name}`;
  if (folder === "30-self-review") return `Self-review ${name}`;
  if (folder === "40-cross-review") return `Cross-review ${name}`;
  // "decision_06_no-request" becomes "decision 06 no request".
  if (folder === "90-distill/knowledge") return `Knowledge: ${name.replace(/[-_]+/g, " ")}`;
  return folder ? file : sentence(name);
}

/** A search snippet is one line of Markdown. Drop the marks that mean nothing outside their file. */
export const plainSnippet = (snippet: string): string =>
  snippet.replace(/^\s*(?:#{1,6}|[-*+]|\d+\.)\s+/, "").replace(/`|\*\*/g, "");

/** Remove a first-line "# Title" that only repeats a heading the page already shows. */
export function withoutTitle(markdown: string, ...shown: string[]): string {
  const match = /^\s*#[ \t]+(.+?)[ \t]*#*[ \t]*(?:\r?\n|$)/.exec(markdown);
  if (!match) return markdown;
  const title = fold(match[1]!);
  return shown.some((item) => fold(item) === title) ? markdown.slice(match[0].length) : markdown;
}
