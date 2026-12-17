/**
 * Reads a forum's public RSS feed of "For Sale" threads and picks out what the listings page shows:
 * for sale or wanted, location, price, a short preview. No network or database here (see forum-refresh.ts).
 */

export type ForumSource = "sth" | "reddit";

export const forumSources: Record<ForumSource, { name: string; feed: string; site: string }> = {
  sth: {
    name: "ServeTheHome",
    feed: "https://forums.servethehome.com/index.php?forums/for-sale-for-trade-want-to-buy.2/index.rss",
    site: "https://forums.servethehome.com/",
  },
  // Read through Reddit's API, not a feed: see reddit-feed.ts.
  reddit: {
    name: "Reddit",
    feed: "https://oauth.reddit.com/r/homelabsales+hardwareswap/new",
    site: "https://www.reddit.com/",
  },
};

export type PostKind = "FS" | "WTB" | "FT" | "FREE";

export type ForumPost = {
  post_id: string;
  title: string;
  url: string;
  author: string | null;
  kind: PostKind | null;
  location: string | null;
  price: number | null;
  preview: string | null;
  posted_at: string | null;
  /** Title and post text, for matching part numbers. Not saved. */
  text: string;
};

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decode(s: string): string {
  return s.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return entities[e.toLowerCase()] ?? m;
  });
}

/** The text inside the first <name>…</name>, CDATA unwrapped. */
function tag(xml: string, name: string): string | null {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  if (!m) return null;
  const inner = m[1].trim();
  const cdata = inner.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  return cdata ? cdata[1] : decode(inner);
}

/** Forum post HTML to plain lines of text. */
export function htmlToText(html: string): string {
  return decode(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d|blockquote)>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

/** "[FS] [US-FL]: …" → for sale. Checked in this order, so "[FS/WTB]" counts as for sale. */
export function postKind(title: string): PostKind | null {
  if (/\b(FS|WTS)\b|for sale/i.test(title)) return "FS";
  if (/\bWTB\b|want(ed)? to buy|\bwanted\b/i.test(title)) return "WTB";
  if (/\b(FT|WTT)\b|for trade/i.test(title)) return "FT";
  if (/\bfree(bies?)?\b|giveaway/i.test(title)) return "FREE";
  return null;
}

const notPlace = /^(FS|FT|WTB|WTS|WTT|FREE|SOLD|PENDING|CLOSED|LOCAL|NEW|USED|PRICE DROP|[A-Z]{2,4}\s*\/\s*[A-Z]{2,4})$/i;

/** "[US-FL]", "[US only]", "[DK]" in the title, else a "Location: …" line in the post. */
export function postLocation(title: string, text: string): string | null {
  for (const m of title.matchAll(/\[([^\]]{1,30})\]/g)) {
    const t = m[1].replace(/\s+/g, " ").trim();
    if (t && !notPlace.test(t)) return t;
  }
  const line = text.match(/^\s*location\s*:\s*(.+)$/im)?.[1].trim();
  if (!line) return null;
  return line.length > 60 ? `${line.slice(0, 59).trimEnd()}…` : line;
}

/** "$150" or "$1,200" in the title. A price only in the post is left out: posts often list many items. */
export function titlePrice(title: string): number | null {
  const m = title.match(/\$\s?(\d[\d,]*(?:\.\d{1,2})?)/);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  return Number.isFinite(n) && n < 1e9 ? n : null;
}

/** "SFP-10G-SR" → "SFP10GSR", the same way migration 0009 stores part numbers. */
export function normalizePart(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Every <item> in the feed that has a thread link on the source's own site. */
export function parseFeed(xml: string, source: ForumSource): ForumPost[] {
  const { site } = forumSources[source];
  const posts: ForumPost[] = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const item = m[1];
    const title = (tag(item, "title") ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
    const url = (tag(item, "link") ?? "").trim();
    if (!title || !url.startsWith(site)) continue;
    const guid = tag(item, "guid") ?? "";
    const post_id = guid.match(/thread:(\d+)/)?.[1] ?? url.match(/\.(\d+)\/?$/)?.[1];
    if (!post_id) continue;

    const body = htmlToText(tag(item, "content:encoded") ?? tag(item, "description") ?? "");
    const author = (tag(item, "dc:creator") ?? tag(item, "author")?.match(/\(([^)]+)\)/)?.[1] ?? "").trim();
    const date = new Date(tag(item, "pubDate") ?? "");
    const preview = body.replace(/\s+/g, " ").trim();

    posts.push({
      post_id,
      title,
      url,
      author: author ? author.slice(0, 100) : null,
      kind: postKind(title),
      location: postLocation(title, body),
      price: titlePrice(title),
      preview: preview ? (preview.length > 280 ? `${preview.slice(0, 279).trimEnd()}…` : preview) : null,
      posted_at: Number.isNaN(date.getTime()) ? null : date.toISOString(),
      text: `${title}\n${body}`,
    });
  }
  return posts;
}

/** Watched part numbers (already normalized) that appear anywhere in the post. */
export function matchParts(text: string, parts: { part_number: string; normalized: string }[]): string[] {
  const hay = normalizePart(text);
  return parts.filter((p) => p.normalized.length >= 3 && hay.includes(p.normalized)).map((p) => p.part_number);
}

/**
 * Watched part numbers that a cut-off title ends partway through. eBay alert emails cut titles to about 30
 * letters ("Used Mellanox MCX623106AS-CDA…"), so the last word may be the start of a part number. It counts
 * when it has at least 6 letters and digits and at least 80% of the part number, so "KEYSIGH…" finds
 * Keysight and "N540X-16Z4G8Q2C-…" finds N540X-16Z4G8Q2C-D, but "SFP-10G…" (SR? LR?), "MCX7…" and
 * "200GB…" (a whole word, not 200gbe) find nothing.
 */
export function matchCutParts(title: string, parts: { part_number: string; normalized: string }[]): string[] {
  const cut = title.trimEnd().match(/(\S+?)(?:…|\.\.\.)$/);
  if (!cut) return [];
  const start = normalizePart(cut[1]);
  if (start.length < 6) return [];
  return parts
    .filter((p) => p.normalized.startsWith(start) && start.length >= 0.8 * p.normalized.length)
    .map((p) => p.part_number);
}
