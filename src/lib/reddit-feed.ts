/**
 * Reddit "for sale" subreddits for the Forums tab, read through Reddit's official API (app-only OAuth with
 * REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET, server only). Only posts that name a focus word below or a
 * watched part number are kept. Parsing and matching here have no network; `fetchRedditPosts` does the reading.
 */
import { postKind, postLocation, titlePrice, type ForumPost, type PostKind } from "@/lib/forum-feed";

/** Subreddits where people sell hardware. */
export const redditSubs = ["homelabsales", "hardwareswap"];

/**
 * Focus words: a post is kept when its title or text names one. Capitals, spaces and dashes don't matter
 * ("palo alto" finds "Palo-Alto"), and a plural or a number straight after counts ("sfp" finds SFP+ and
 * SFP28, "ddr" finds DDR5, "network card" finds "network cards").
 */
export const redditFocusWords = [
  // Network gear and makers
  "cisco", "arista", "aruba", "brocade", "mikrotik", "ubiquiti", "firewall", "fortigate", "fortinet", "palo alto",
  "sonicwall", "sophos", "pfsense", "opnsense", "data center switch", "vectorstar", "vector", "juniper", "agilent",
  "keysight", "fluke", "viavi", "ixia", "rohde", "mellanox", "dell", "emulex", "coherent", "nvidia", "broadcom",
  "amd", "intel", "infiniband", "marvell", "bluefield", "ibm", "lenovo", "synology", "coriant", "infinera",
  "alcatel", "a10 networks", "thunder networks", "f5 networks",
  // Parts
  "sfp", "qsfp", "osfp", "rdimm", "xeon", "epyc", "threadripper", "u.2", "enterprise ssd", "connectx", "e810",
  "cpu", "ram", "ddr", "ssd", "hard drive", "nand", "fiber optic", "network accelerator card", "adapter card",
  "network card", "powerswitch", "supernic", "25g", "25gbe", "100gbe", "200gbe", "400gbe", "800g", "800gbe",
];

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** "palo alto" → /(?<![a-z0-9])palo[\s_-]*alto(?:s|es|\+|\d{1,4})?(?![a-z0-9])/i */
function wordPattern(word: string): RegExp {
  const body = word.trim().toLowerCase().split(/[\s-]+/).map(escape).join("[\\s_-]*");
  return new RegExp(`(?<![a-z0-9])${body}(?:s|es|\\+|\\d{1,4})?(?![a-z0-9])`, "i");
}

const focusPatterns = redditFocusWords.map((w) => ({ word: w, re: wordPattern(w) }));

/** The focus words a post names. */
export function matchFocusWords(text: string): string[] {
  return focusPatterns.filter((p) => p.re.test(text)).map((p) => p.word);
}

/** The part of a Reddit API listing this reads. */
type RedditChild = {
  kind?: string;
  data?: {
    id?: string;
    title?: string;
    selftext?: string;
    author?: string;
    permalink?: string;
    created_utc?: number;
    link_flair_text?: string | null;
    subreddit?: string;
    stickied?: boolean;
  };
};
export type RedditListing = { data?: { children?: RedditChild[]; after?: string | null } };

/**
 * Sale, buy or trade, from the subreddit's flair ("FS", "SELLING", "BUYING"…), else from the title.
 * r/hardwareswap titles read "[USA-TX] [H] … [W] …": [H] PayPal or cash means they're buying.
 */
export function redditKind(title: string, flair: string | null | undefined): PostKind | null {
  const f = (flair ?? "").toLowerCase();
  if (/\b(fs|selling)\b/.test(f)) return "FS";
  if (/\b(wtb|buying)\b/.test(f)) return "WTB";
  if (/\b(ft|trading)\b/.test(f)) return "FT";
  const have = title.match(/\[H\]([\s\S]*?)(?:\[W\]|$)/i)?.[1];
  if (have != null) return /^\s*(paypal|cash|local cash|venmo|zelle)\b/i.test(have) ? "WTB" : "FS";
  return postKind(title);
}

/** Every post in a Reddit API listing (pinned posts left out). Matching happens in `fetchRedditPosts`. */
export function parseRedditListing(listing: RedditListing): ForumPost[] {
  const posts: ForumPost[] = [];
  for (const child of listing.data?.children ?? []) {
    const d = child.data;
    if (child.kind !== "t3" || !d?.id || !d.title || !d.permalink || d.stickied) continue;
    const title = d.title.replace(/\s+/g, " ").trim().slice(0, 300);
    const body = (d.selftext ?? "").trim();
    const preview = body.replace(/\s+/g, " ").trim();
    const author = d.author && d.author !== "[deleted]" ? `u/${d.author}` : null;
    const where = d.subreddit ? `r/${d.subreddit}` : null;
    posts.push({
      post_id: d.id,
      title,
      url: `https://www.reddit.com${d.permalink.startsWith("/") ? "" : "/"}${d.permalink}`,
      author: [author, where].filter(Boolean).join(" in ").slice(0, 100) || null,
      kind: redditKind(title, d.link_flair_text),
      location: postLocation(title, body),
      price: titlePrice(title),
      preview: preview ? (preview.length > 280 ? `${preview.slice(0, 279).trimEnd()}…` : preview) : null,
      posted_at: d.created_utc ? new Date(d.created_utc * 1000).toISOString() : null,
      text: `${title}\n${body}`,
    });
  }
  return posts;
}

/** True when the Reddit API keys are set (server only, never sent to the browser). */
export function redditConfigured(): boolean {
  return Boolean(process.env.REDDIT_CLIENT_ID && process.env.REDDIT_CLIENT_SECRET);
}

/** Reddit asks for "<platform>:<app id>:<version> (by /u/<username>)". */
function userAgent(): string {
  const who = process.env.REDDIT_USERNAME?.replace(/^\/?u\//, "");
  return `server:broker-tools-forum-watcher:v1.0${who ? ` (by /u/${who})` : ""}`;
}

let token: { value: string; until: number } | null = null;

async function accessToken(): Promise<string> {
  if (token && Date.now() < token.until) return token.value;
  const basic = Buffer.from(`${process.env.REDDIT_CLIENT_ID}:${process.env.REDDIT_CLIENT_SECRET}`).toString("base64");
  const res = await fetch("https://www.reddit.com/api/v1/access_token", {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "User-Agent": userAgent(), "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (res.status === 401) throw new Error("Reddit didn't accept REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET");
  if (!res.ok) throw new Error(`Reddit sign-in answered ${res.status}`);
  const body = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new Error("Reddit sign-in gave no token");
  token = { value: body.access_token, until: Date.now() + Math.max(60, (body.expires_in ?? 3600) - 120) * 1000 };
  return token.value;
}

/** Pages of 100 read per subreddit on one check, newest first, stopping once posts are older than `since`. */
const MAX_PAGES = 3;

/**
 * New posts from each sale subreddit since `since` (or the newest 300 on a first check), with the focus
 * words each names. `fetched` counts every post read, kept or not. `maxPages` (pages of 100) caps each subreddit.
 */
export async function fetchRedditPosts(since: Date | null, maxPages = MAX_PAGES): Promise<{ fetched: number; posts: (ForumPost & { focus: string[] })[] }> {
  const auth = await accessToken();
  const byId = new Map<string, ForumPost & { focus: string[] }>();
  let fetched = 0;
  for (const sub of redditSubs) {
    let after: string | null = null;
    for (let page = 0; page < maxPages; page++) {
      const url = `https://oauth.reddit.com/r/${sub}/new?limit=100&raw_json=1${after ? `&after=${after}` : ""}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${auth}`, "User-Agent": userAgent() },
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      });
      if (res.status === 401 || res.status === 403) token = null;
      if (!res.ok) throw new Error(`Reddit answered ${res.status} for r/${sub}`);
      const listing = (await res.json()) as RedditListing;
      const posts = parseRedditListing(listing);
      fetched += posts.length;
      for (const p of posts) byId.set(p.post_id, { ...p, focus: matchFocusWords(p.text) });
      after = listing.data?.after ?? null;
      const oldest = posts.at(-1)?.posted_at;
      if (!after || posts.length === 0 || (since && oldest && new Date(oldest) < since)) break;
    }
  }
  return { fetched, posts: [...byId.values()] };
}
