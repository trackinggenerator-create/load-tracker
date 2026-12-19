import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { forumSources, matchParts, normalizePart, parseFeed } from "@/lib/forum-feed";
import { findHotMatches, type HotMatch, type HotPart } from "@/lib/hot-parts";
import { ebayApiConfigured, searchEbayNewest } from "@/lib/ebay-api";
import { fetchRedditPosts, redditConfigured } from "@/lib/reddit-feed";
import { parsePsAuction, parsePsSearch, psAuctionUrl, psSearchUrl, startHoursFor } from "@/lib/public-surplus";

/**
 * The Hunt tab: on request, searches several sites for hot part numbers listed in the last few hours or days.
 * Each site is searched on its own request (see /api/hunt), so results show up as each one finishes and one
 * slow site can't hold up the rest. Only official APIs, feeds and ordinary public pages are read.
 */

export type HuntSite = "ebay" | "reddit" | "sth" | "publicsurplus" | "saved" | "finds";

export const huntSites: { id: HuntSite; name: string; about: string }[] = [
  { id: "ebay", name: "eBay", about: "Newest listings, through eBay's official search API" },
  { id: "reddit", name: "Reddit", about: "r/homelabsales and r/hardwareswap" },
  { id: "sth", name: "ServeTheHome", about: "The For Sale forum" },
  { id: "publicsurplus", name: "Public Surplus", about: "Government auctions; searches descriptions too" },
  { id: "saved", name: "Already in the app", about: "Craigslist, GovDeals and eBay alert emails, and saved forum posts" },
  { id: "finds", name: "Found by /hunt", about: "Facebook, OfferUp and other listings Claude found browsing for you" },
];

/** The longest period that can be searched: a week (Public Surplus' and Reddit's practical limit). */
export const MAX_HOURS = 168;

/** Public Surplus is searched in this many requests, so each stays well inside the time limit. */
export const PS_BATCHES = 3;

/** True when the site can be searched now; otherwise why not. */
export function siteReady(site: HuntSite): { ready: boolean; why: string | null } {
  if (site === "ebay" && !ebayApiConfigured()) return { ready: false, why: "Needs eBay API keys (EBAY_CLIENT_ID and EBAY_CLIENT_SECRET)" };
  if (site === "reddit" && !redditConfigured()) return { ready: false, why: "Needs the Reddit API keys" };
  return { ready: true, why: null };
}

export type HuntResult = { matches: HotMatch[]; note: string | null };

/** Runs `fn` over the items, at most `limit` at a time, keeping the order. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Plain name for the app; nothing about the user. */
const USER_AGENT = "BrokerTools-Hunt/1.0 (searches on request)";

/** A part this specific is trusted when eBay finds it in a listing's details rather than its title. */
const SPECIFIC = 8;

async function huntEbay(parts: HotPart[], since: Date): Promise<HuntResult> {
  const byId = new Map<string, HotMatch>();
  let failed = 0;
  let lastError = "";
  await mapLimit(parts, 6, async (part) => {
    try {
      for (const item of await searchEbayNewest(part.part_number, since)) {
        let found = matchParts(item.title, parts);
        // eBay also searches item specifics (MPN), so a long part number missing from the title still counts.
        if (found.length === 0 && part.normalized.length >= SPECIFIC) found = [part.part_number];
        if (found.length === 0) continue;
        const had = byId.get(item.id);
        byId.set(item.id, {
          key: `alert:ebay:${item.id}`,
          site: "eBay",
          title: item.title,
          url: item.url,
          price: item.price,
          location: item.location,
          date: item.listed_at,
          parts: [...new Set([...(had?.parts ?? []), ...found])],
        });
      }
    } catch (e) {
      failed++;
      lastError = e instanceof Error ? e.message : String(e);
      if (/didn't accept|daily search limit/.test(lastError)) throw e;
    }
  });
  if (failed === parts.length && parts.length > 0) throw new Error(lastError || "eBay couldn't be searched");
  return { matches: [...byId.values()], note: failed ? `${failed} of ${parts.length} part searches failed (${lastError}).` : null };
}

async function huntReddit(parts: HotPart[], since: Date, hours: number): Promise<HuntResult> {
  // Both subreddits together get a few hundred posts a day; read back far enough to cover the period.
  const pages = Math.min(15, Math.max(2, Math.ceil(hours / 24) * 3));
  const { posts } = await fetchRedditPosts(since, pages);
  const matches: HotMatch[] = [];
  for (const p of posts) {
    if (!p.posted_at || new Date(p.posted_at) < since) continue;
    const found = matchParts(p.text, parts);
    if (found.length === 0) continue;
    matches.push({ key: `forum:reddit:${p.post_id}`, site: "Reddit", title: p.title, url: p.url, price: p.price, location: p.location, date: p.posted_at, parts: found });
  }
  return { matches, note: null };
}

async function huntSth(parts: HotPart[], since: Date): Promise<HuntResult> {
  const res = await fetch(forumSources.sth.feed, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/rss+xml, application/xml" },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`ServeTheHome answered ${res.status}`);
  const posts = parseFeed(await res.text(), "sth");
  const matches: HotMatch[] = [];
  let oldest: string | null = null;
  for (const p of posts) {
    if (p.posted_at && (!oldest || p.posted_at < oldest)) oldest = p.posted_at;
    if (!p.posted_at || new Date(p.posted_at) < since) continue;
    const found = matchParts(p.text, parts);
    if (found.length === 0) continue;
    matches.push({ key: `forum:sth:${p.post_id}`, site: "ServeTheHome", title: p.title, url: p.url, price: p.price, location: p.location, date: p.posted_at, parts: found });
  }
  // The feed only holds the newest threads; say so when it doesn't reach back to the start of the period.
  const short = oldest && new Date(oldest) > since;
  return { matches, note: short ? "The forum's feed only reaches back to its newest threads; older ones are on the Forums tab." : null };
}

/** Auction pages opened per request to check dates and descriptions. */
const PS_PAGES = 30;

async function psGet(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "text/html" }, signal: AbortSignal.timeout(12_000), cache: "no-store" });
  if (!res.ok) throw new Error(`Public Surplus answered ${res.status}`);
  return res.text();
}

async function huntPublicSurplus(parts: HotPart[], since: Date, hours: number, batch: number): Promise<HuntResult> {
  // Batches split the part list the same way every time: by part number.
  const sorted = [...parts].sort((a, b) => a.normalized.localeCompare(b.normalized));
  const size = Math.ceil(sorted.length / PS_BATCHES);
  const mine = sorted.slice(batch * size, (batch + 1) * size);
  const startHours = startHoursFor(hours);

  const found = new Map<string, { title: string; state: string | null; price: number | null; searched: Set<string> }>();
  let failed = 0;
  let lastError = "";
  await mapLimit(mine, 3, async (part) => {
    try {
      for (const r of parsePsSearch(await psGet(psSearchUrl(part.part_number, startHours)))) {
        const had = found.get(r.id) ?? { ...r, searched: new Set<string>() };
        had.searched.add(part.part_number);
        found.set(r.id, had);
      }
    } catch (e) {
      failed++;
      lastError = e instanceof Error ? e.message : String(e);
    }
  });
  if (failed === mine.length && mine.length > 0) throw new Error(lastError || "Public Surplus couldn't be searched");

  // Open each auction to read when it started and check the part number is really in it (the site's search
  // also finds words split apart). Keep any it couldn't open, since the search did find them.
  const ids = [...found.keys()];
  const checked = ids.slice(0, PS_PAGES);
  const matches: HotMatch[] = [];
  await mapLimit(checked, 3, async (id) => {
    const r = found.get(id)!;
    let date: string | null = null;
    let partsFound = [...r.searched];
    try {
      const page = parsePsAuction(await psGet(psAuctionUrl(id)));
      if (page.started && page.started < since) return;
      date = page.started?.toISOString() ?? null;
      const inText = matchParts(`${r.title}\n${page.text}`, parts);
      if (inText.length === 0) return;
      partsFound = inText;
    } catch {
      // Not opened: keep what the search found.
    }
    matches.push({ key: `alert:publicsurplus:${id}`, site: "Public Surplus", title: r.title, url: psAuctionUrl(id), price: r.price, location: r.state, date, parts: partsFound });
  });
  for (const id of ids.slice(PS_PAGES)) {
    const r = found.get(id)!;
    matches.push({ key: `alert:publicsurplus:${id}`, site: "Public Surplus", title: r.title, url: psAuctionUrl(id), price: r.price, location: r.state, date: null, parts: [...r.searched] });
  }
  const notes = [];
  if (startHours > hours && matches.some((m) => !m.date)) notes.push(`Public Surplus can only limit to auctions started in the last ${startHours === 24 ? "day" : startHours === 48 ? "2 days" : "week"}; ones it couldn't date are included.`);
  if (failed) notes.push(`${failed} part searches failed (${lastError}).`);
  return { matches, note: notes.join(" ") || null };
}

async function huntSaved(supabase: SupabaseClient, parts: HotPart[], since: Date): Promise<HuntResult> {
  const { matches, failed } = await findHotMatches(supabase, parts, since);
  if (failed === 3) throw new Error("The app's saved listings couldn't be read");
  return { matches, note: failed ? "Some saved listings couldn't be read." : null };
}

/** Listings the /hunt command saved (scripts/hunt.mjs), listed (or, undated, found) in the period. */
async function huntFinds(supabase: SupabaseClient, since: Date): Promise<HuntResult> {
  const iso = since.toISOString();
  const { data, error } = await supabase
    .from("hunt_finds")
    .select("key, site, title, url, price, location, listed_at, found_at, parts, words")
    .or(`listed_at.gte.${iso},and(listed_at.is.null,found_at.gte.${iso})`)
    .order("found_at", { ascending: false })
    .limit(500);
  if (error) throw new Error(/hunt_finds/.test(error.message) ? "Run migration 0019 in Supabase first." : "The /hunt finds couldn't be read.");
  const matches: HotMatch[] = (data ?? []).map((r) => ({
    key: r.key,
    site: r.site,
    title: r.title,
    url: r.url,
    price: r.price == null ? null : Number(r.price),
    location: r.location,
    date: r.listed_at ?? r.found_at,
    parts: (r.parts as string[]).length > 0 ? (r.parts as string[]) : (r.words as string[]),
  }));
  return { matches, note: matches.length === 0 ? "Type /hunt in Claude Code to browse Facebook, OfferUp and more." : null };
}

/** Searches one site for the enabled hot parts, for listings from the last `hours` hours. */
export async function huntSite(supabase: SupabaseClient, site: HuntSite, hours: number, batch = 0): Promise<HuntResult> {
  const { data, error } = await supabase
    .from("ebay_part_numbers")
    .select("id, part_number, normalized, note, enabled")
    .eq("enabled", true)
    .returns<HotPart[]>();
  if (error) throw new Error("Your hot parts couldn't be loaded");
  const parts = (data ?? []).filter((p) => normalizePart(p.part_number).length >= 3);
  if (parts.length === 0) return { matches: [], note: "Add part numbers on the Hot parts tab first." };
  const since = new Date(Date.now() - hours * 3600_000);

  switch (site) {
    case "ebay":
      return huntEbay(parts, since);
    case "reddit":
      return huntReddit(parts, since, hours);
    case "sth":
      return huntSth(parts, since);
    case "publicsurplus":
      return huntPublicSurplus(parts, since, hours, batch);
    case "saved":
      return huntSaved(supabase, parts, since);
    case "finds":
      return huntFinds(supabase, since);
  }
}
