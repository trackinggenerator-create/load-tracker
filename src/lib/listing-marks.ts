import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * What the listing cards need to mark a listing: its key, and a copy of what's shown, so the Saved and Ignored
 * tabs can still show it after the alert or forum row is cleared.
 * Keys are the same on every tab: "alert:<source>:<item>", "forum:<source>:<post>", "ebay:<item>".
 */
export type MarkItem = {
  key: string;
  site: string;
  title: string;
  url: string;
  price: number | null;
  location: string | null;
};

/** Where the person stands with one listing. */
export type Mark = { opened: boolean; saved: boolean; ignored: boolean };

export const noMark: Mark = { opened: false, saved: false, ignored: false };

/** A saved or ignored listing, as the Saved and Ignored tabs show it. */
export type MarkedListing = MarkItem & { opened_at: string | null; saved_at: string | null; ignored_at: string | null };

export const markKeyPattern = /^(alert|forum|ebay):[a-z0-9_-]+(:[A-Za-z0-9_.-]+)?$/;

/** Keys per request, so the list of keys stays well inside the URL limit. */
const CHUNK = 150;

/**
 * Marks for the listings about to be shown. Returns an empty map (no marks, nothing hidden) if the table
 * isn't there yet, so the tabs keep working until migration 0017 is run.
 */
export async function loadMarks(supabase: SupabaseClient, keys: string[]): Promise<Map<string, Mark>> {
  const marks = new Map<string, Mark>();
  const unique = [...new Set(keys)];
  for (let i = 0; i < unique.length; i += CHUNK) {
    const { data, error } = await supabase
      .from("listing_marks")
      .select("key, opened_at, saved_at, ignored_at")
      .in("key", unique.slice(i, i + CHUNK));
    if (error) return new Map();
    for (const r of data ?? []) marks.set(r.key, { opened: !!r.opened_at, saved: !!r.saved_at, ignored: !!r.ignored_at });
  }
  return marks;
}

/** Keys of every ignored listing, to leave them out of the Alerts, Forums and Hot parts lists. */
export async function ignoredKeys(supabase: SupabaseClient): Promise<Set<string>> {
  const { data, error } = await supabase.from("listing_marks").select("key").not("ignored_at", "is", null).limit(10_000);
  if (error) return new Set();
  return new Set((data ?? []).map((r) => r.key as string));
}

/** Saved (heart) or ignored listings, newest first. null if the table isn't there yet. */
export async function loadMarkedListings(supabase: SupabaseClient, which: "saved" | "ignored"): Promise<MarkedListing[] | null> {
  const col = which === "saved" ? "saved_at" : "ignored_at";
  const { data, error } = await supabase
    .from("listing_marks")
    .select("key, site, title, url, price, location, opened_at, saved_at, ignored_at")
    .not(col, "is", null)
    .order(col, { ascending: false })
    .limit(500)
    .returns<MarkedListing[]>();
  return error ? null : (data ?? []);
}
