/** Text helpers. Matching ignores case and Vietnamese marks, as the server's search does. */

export const formatDate = (ymd: string): string =>
  ymd.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");

/** "20261224" becomes "December 2026". */
export function formatMonth(ymd: string): string {
  const match = /^(\d{4})(\d{2})/.exec(ymd);
  if (!match) return "No date";
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1));
  return date.toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });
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

const foldChar = (char: string): string =>
  char.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace("đ", "d");

/** The words of a query, folded. A text matches when it holds every word. */
const words = (query: string): string[] => fold(query).split(/\s+/).filter(Boolean);

export function matchesQuery(text: string, query: string): boolean {
  const folded = fold(text);
  return words(query).every((word) => folded.includes(word));
}

export const fold = (text: string): string => [...text.normalize("NFC")].map(foldChar).join("");

/** Split a text into parts, so that each word of the query can be marked. */
export function splitMatches(text: string, query: string): { text: string; match: boolean }[] {
  const chars = [...text.normalize("NFC")];
  // A folded character can be longer or shorter than the original. Remember where each part is from.
  let folded = "";
  const origin: number[] = [];
  chars.forEach((char, index) => {
    const part = foldChar(char);
    folded += part;
    for (let unit = 0; unit < part.length; unit++) origin.push(index);
  });
  const parts: { text: string; match: boolean }[] = [];
  let shown = 0;
  const add = (end: number, match: boolean) => {
    if (end > shown) parts.push({ text: chars.slice(shown, end).join(""), match });
    shown = Math.max(shown, end);
  };
  const needles = words(query);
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

/** Name a file of a run or brainstorm: "10-plan/T1.md" becomes "Plan of T1". */
export function fileLabel(file: string): string {
  const [, folder, name] = /^(?:(.+)\/)?([^/]+)\.md$/.exec(file) ?? [];
  if (!name) return file;
  if (folder === "10-plan") return name === "overview" ? "Plan overview" : `Plan of ${name}`;
  if (folder === "20-implement") return `Report of ${name}`;
  if (folder === "30-self-review") return `Self-review ${name}`;
  if (folder === "40-cross-review") return `Cross-review ${name}`;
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
