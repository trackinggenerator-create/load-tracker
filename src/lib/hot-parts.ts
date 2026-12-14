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

/** Every listing in every source that mentions one of these parts, newest first. */
export async function findHotMatches(supabase: SupabaseClient, parts: HotPart[]): Promise<{ matches: HotMatch[]; failed: number }> {
  if (parts.length === 0) return { matches: [], failed: 0 };
  const results = await Promise.all(
    sources.map((s) =>
      supabase
        .from(s.table)
        .select(s.select)
        .or(orFilter(parts, s.cols, s.tagCol))
        .order(s.dateCol, { ascending: false, nullsFirst: false })
        .limit(1000),
    ),
  );
  const matches: HotMatch[] = [];
  let failed = 0;
  results.forEach((res, i) => {
    if (res.error) {
      failed++;
      return;
    }
    for (const row of (res.data ?? []) as unknown as Record<string, unknown>[]) {
      const m = sources[i].toMatch(row, parts);
      if (m) matches.push(m);
    }
  });
  matches.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  return { matches, failed };
}
