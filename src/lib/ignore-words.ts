/**
 * Ignore words: listings whose title contains one of these words or phrases are hidden on the Alerts
 * and Forums tabs. Matching is whole-word and ignores case ("cb" hides "CB Transceivers", not "CBA").
 * A listing that matches a watched part number is always shown.
 */

/** Suggested starter list (migration 0012 adds the same words for the eBay login). */
export const recommendedIgnoreWords = [
  "laptop", "notebook", "chromebook", "macbook", "imac", "ipad", "tablet", "ultrabook",
  "thinkpad", "latitude", "elitebook", "zbook", "surface pro",
  "gaming pc", "gaming laptop", "optiplex", "all-in-one",
  "cb", "walkie talkie", "ham radio", "two-way radio", "yaesu", "baofeng", "security camera", "x10", "vcr",
  "nintendo", "light switch", "dimmer", "toggle switch", "transfer switch",
  "for parts", "parts only", "not working", "broken",
];

/** "Laptop, CB radio\nX10" → ["laptop", "cb radio", "x10"]: lower case, single spaces, 2–40 characters. */
export function cleanIgnoreWords(input: string): string[] {
  const words = input
    .split(/[,\n;]+/)
    .map((w) => w.toLowerCase().replace(/\s+/g, " ").trim())
    .filter((w) => w.length >= 2 && w.length <= 40);
  return [...new Set(words)];
}

function pattern(word: string): RegExp {
  const body = word
    .split(" ")
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("[\\s_-]+");
  return new RegExp(`(?<![a-z0-9])${body}(?![a-z0-9])`, "i");
}

/** A function that returns the first ignore word found in a title, or null. */
export function ignoreMatcher(words: string[]): (title: string) => string | null {
  const tests = words.map((w) => [w, pattern(w)] as const);
  return (title) => tests.find(([, re]) => re.test(title))?.[0] ?? null;
}

/**
 * Splits rows into shown and hidden. Rows with a part-number match are never hidden.
 * Each row gets `ignored`: the word that hid it (or null).
 */
export function applyIgnoreWords<T extends { title: string; matched_parts: string[] }>(
  rows: T[],
  words: string[],
): { shown: (T & { ignored: string | null })[]; hidden: (T & { ignored: string | null })[] } {
  const match = ignoreMatcher(words);
  const tagged = rows.map((r) => ({ ...r, ignored: r.matched_parts.length > 0 ? null : match(r.title) }));
  return { shown: tagged.filter((r) => !r.ignored), hidden: tagged.filter((r) => r.ignored) };
}
