/**
 * Keyword search on the Alerts and Forums tabs. Every word must appear somewhere in the listing
 * (title, location and, per tab, the alert name or post preview); capitals are ignored.
 */

/** "Cisco  3850, 48-port" → ["cisco", "3850", "48-port"]. Keeps letters, numbers and . + # / - only; at most 6 words. */
export function searchWords(q: string | string[] | undefined): string[] {
  const text = (Array.isArray(q) ? q[0] : q) ?? "";
  const words = text
    .slice(0, 100)
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}.+#/-]/gu, ""))
    .filter((w) => w.length > 0);
  return [...new Set(words)].slice(0, 6);
}

/**
 * The PostgREST `or` filter for one word across the given columns, for supabase-js `.or()`.
 * Values are quoted, and searchWords() has already removed commas, brackets, quotes and wildcards.
 */
export function wordFilter(word: string, columns: string[]): string {
  return columns.map((c) => `${c}.ilike."%${word}%"`).join(",");
}

/** A tab URL with its filters: empty values are left out. */
export function tabHref(path: string, params: Record<string, string | null | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v);
  const s = qs.toString();
  return s ? `${path}?${s}` : path;
}
