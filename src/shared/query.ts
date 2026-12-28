/** The search language. The server and the web app use it, so that both match in the same way. */

/** Lower case without Vietnamese marks. Decomposition does not turn đ into d. */
export function fold(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/đ/g, "d");
}

export interface Query {
  /** Folded words and phrases. A match holds all of them. */
  terms: string[];
  /** Folded words and phrases that a match does not hold. */
  without: string[];
}

/**
 * Words, "exact phrases", and -words to leave out.
 * A quote without an end runs to the end, so that a phrase works while it is typed.
 * "--flag" is a word, because people search for command flags.
 */
export function parseQuery(text: string): Query {
  const query: Query = { terms: [], without: [] };
  for (const [, minus, phrase, word] of fold(text).matchAll(/(-(?=[^-\s]))?(?:"([^"]*)"?|([^\s"]+))/g)) {
    const term = (phrase ?? word ?? "").trim().replace(/\s+/g, " ");
    if (term) (minus ? query.without : query.terms).push(term);
  }
  return query;
}

/** True when a folded text holds every term and nothing to leave out. */
export const holds = (folded: string, { terms, without }: Query): boolean =>
  terms.every((term) => folded.includes(term)) && !without.some((term) => folded.includes(term));

/**
 * Match a run or a brainstorm by its title and slug.
 * Four characters or more also match the start of the directory name, for a pasted name or a date
 * such as 20261216.
 */
export function matchesItem(
  item: { name: string; title: string; slug: string },
  text: string,
): boolean {
  const typed = text.trim().toLowerCase();
  return (
    holds(fold(`${item.title} ${item.slug}`), parseQuery(text)) ||
    (typed.length >= 4 && item.name.startsWith(typed))
  );
}
