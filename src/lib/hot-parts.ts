import type { SupabaseClient } from "@supabase/supabase-js";
import { alertSources, type AlertSource } from "@/lib/alert-email";
import { forumSources, normalizePart, type ForumSource } from "@/lib/forum-feed";

/** A watched part number, as stored in ebay_part_numbers. */
export type HotPart = { id: string; part_number: string; normalized: string; note: string | null; brand?: string | null; enabled?: boolean; favorite?: boolean };

/** One listing from any scraped source that mentions a hot part. */
export type HotMatch = {
  key: string;
  site: string;
  title: string;
  url: string;
  price: number | null;
  location: string | null;
  date: string | null;
  parts: string[];
};

/** Splits "SFP-10G-SR, QSFP-40G-SR4" into part numbers; keeps letters, digits and . _ / + # - and spaces. */
export function cleanPartNumbers(input: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input.split(/[,;\t\r\n]+/)) {
    const part = raw.replace(/[^A-Za-z0-9 ._/+#-]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
    const norm = normalizePart(part);
    if (norm.length < 3 || seen.has(norm)) continue;
    seen.add(norm);
    out.push(part);
  }
  return out;
}

/**
 * Loose database filter: "SFP10GSR" -> "%S%F%P%1%0%G%S%R%", so "SFP-10G-SR" and "sfp 10g sr" are both found.
 * It also finds some rows that don't really match; matchesPart() then checks each one exactly.
 */
function loosePattern(normalized: string): string {
  return `%${normalized.split("").join("%")}%`;
}

/** Hot parts in this text, compared without spaces, dashes or capitals. */
function partsIn(text: string, parts: HotPart[], tagged: string[] = []): string[] {
  const hay = normalizePart(text);
  const tags = new Set(tagged.map(normalizePart));
  return parts.filter((p) => tags.has(p.normalized) || hay.includes(p.normalized)).map((p) => p.part_number);
}

/** `col.ilike."%S%F%P%"` for every column and part, plus rows the readers already tagged with a part. */
function orFilter(parts: HotPart[], cols: string[], tagCol: string): string {
  const likes = parts.flatMap((p) => cols.map((c) => `${c}.ilike."${loosePattern(p.normalized)}"`));
  return [...likes, `${tagCol}.neq.{}`].join(",");
}

/**
 * Every scraped source the Hot parts tab searches. A new scraper adds one entry here: its table, the text columns
 * to search, the column the reader tags part numbers in, and how one row becomes a HotMatch.
 */
type Source = {
  table: string;
  select: string;
  cols: string[];
  tagCol: string;
  dateCol: string;
  /** Breaks ties between rows with the same date, so pages neither repeat nor skip rows. */
  keyCol: string;
  toMatch: (row: Record<string, unknown>, parts: HotPart[]) => HotMatch | null;
};

const str = (v: unknown) => (typeof v === "string" ? v : null);
const num = (v: unknown) => (v == null ? null : Number(v));
const arr = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);

const sources: Source[] = [
  {
    table: "ebay_listings",
    select: "item_id, title, url, price, location, first_seen, matched_rules",
    cols: ["title"],
    tagCol: "matched_rules",
    dateCol: "first_seen",
    keyCol: "item_id",
    toMatch: (r, parts) => {
      const tags = arr(r.matched_rules).filter((t) => t.startsWith("Part number: ")).map((t) => t.slice(13));
      const found = partsIn(String(r.title), parts, tags);
      if (found.length === 0) return null;
      return { key: `ebay:${r.item_id}`, site: "eBay", title: String(r.title), url: String(r.url), price: num(r.price), location: str(r.location), date: str(r.first_seen), parts: found };
    },
  },
  {
    table: "alert_listings",
    select: "source, item_id, title, url, price, location, emailed_at, first_seen, matched_parts",
    cols: ["title"],
    tagCol: "matched_parts",
    dateCol: "emailed_at",
    keyCol: "item_id",
    toMatch: (r, parts) => {
      const found = partsIn(String(r.title), parts, arr(r.matched_parts));
      if (found.length === 0) return null;
      return {
        key: `alert:${r.source}:${r.item_id}`,
        site: alertSources[r.source as AlertSource]?.name ?? String(r.source),
        title: String(r.title),
        url: String(r.url),
        price: num(r.price),
        location: str(r.location),
        date: str(r.emailed_at) ?? str(r.first_seen),
        parts: found,
      };
    },
  },
  {
    table: "forum_posts",
    select: "source, post_id, title, url, price, location, preview, posted_at, first_seen, matched_parts",
    cols: ["title", "preview"],
    tagCol: "matched_parts",
    dateCol: "posted_at",
    keyCol: "post_id",
    toMatch: (r, parts) => {
      const found = partsIn(`${r.title}\n${r.preview ?? ""}`, parts, arr(r.matched_parts));
      if (found.length === 0) return null;
      return {
        key: `forum:${r.source}:${r.post_id}`,
        site: forumSources[r.source as ForumSource]?.name ?? String(r.source),
        title: String(r.title),
        url: String(r.url),
        price: num(r.price),
        location: str(r.location),
        date: str(r.posted_at) ?? str(r.first_seen),
        parts: found,
      };
    },
  },
];

/** Rows per request (Supabase returns at most 1,000) and the most rows read from one source. */
const PAGE = 1000;
const MAX_ROWS = 20_000;

/**
 * Every row of one source that might mention a part, read page by page. One page isn't enough: a broad part
 * such as "Dell" can fill 1,000 rows on its own and push every other part's listings off the end.
 */
async function readSource(supabase: SupabaseClient, s: Source, parts: HotPart[], since?: Date): Promise<Record<string, unknown>[] | null> {
  const filter = orFilter(parts, s.cols, s.tagCol);
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    let query = supabase.from(s.table).select(s.select).or(filter);
    if (since) query = query.gte(s.dateCol, since.toISOString());
    const { data, error } = await query
      .order(s.dateCol, { ascending: false, nullsFirst: false })
      .order(s.keyCol)
      .range(from, from + PAGE - 1);
    if (error) return null;
    rows.push(...((data ?? []) as unknown as Record<string, unknown>[]));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

/** Every listing in every source that mentions one of these parts, newest first; with `since`, only those dated since then. */
export async function findHotMatches(supabase: SupabaseClient, parts: HotPart[], since?: Date): Promise<{ matches: HotMatch[]; failed: number }> {
  if (parts.length === 0) return { matches: [], failed: 0 };
  const results = await Promise.all(sources.map((s) => readSource(supabase, s, parts, since)));
  const byKey = new Map<string, HotMatch>();
  let failed = 0;
  results.forEach((rows, i) => {
    if (!rows) {
      failed++;
      return;
    }
    for (const row of rows) {
      const m = sources[i].toMatch(row, parts);
      if (m) byKey.set(m.key, m);
    }
  });
  const matches = [...byKey.values()].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  return { matches, failed };
}
