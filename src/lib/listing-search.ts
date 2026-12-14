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

/** Listing order on the Alerts and Forums tabs: ?sort=price is highest price first; anything else is newest first. */
export type ListingSort = "new" | "price";

export function listingSort(v: string | string[] | undefined): ListingSort {
  return (Array.isArray(v) ? v[0] : v) === "price" ? "price" : "new";
}

/** Sort function for the chosen order. Listings with no price go after priced ones; ties go newest first. */
export function compareListings<T extends { price: number | null }>(sort: ListingSort, date: (r: T) => string | null) {
  const newest = (a: T, b: T) => (date(b) ?? "").localeCompare(date(a) ?? "");
  if (sort === "new") return newest;
  return (a: T, b: T) => (b.price ?? -1) - (a.price ?? -1) || newest(a, b);
}
