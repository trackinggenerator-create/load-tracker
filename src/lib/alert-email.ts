/**
 * Turns one saved-search alert email (GovDeals, Craigslist, eBay) into listings: title, link, price, location.
 * Only emails that Gmail confirmed really came from that site are used. No network or database here
 * (see alert-inbox.ts, which reads the Gmail inbox).
 */
import { htmlToText } from "@/lib/forum-feed";

export type AlertSource = "govdeals" | "craigslist" | "ebay";

export const alertSources: Record<AlertSource, { name: string; domain: string }> = {
  govdeals: { name: "GovDeals", domain: "govdeals.com" },
  craigslist: { name: "Craigslist", domain: "craigslist.org" },
  ebay: { name: "eBay", domain: "ebay.com" },
};

/** Every source on the Alerts tab: the alert emails above, and Mercado Libre, searched through its API. */
export type ListingSource = AlertSource | "mercadolibre";

export const sourceNames: Record<ListingSource, string> = {
  govdeals: "GovDeals",
  craigslist: "Craigslist",
  ebay: "eBay",
  mercadolibre: "Mercado Libre",
};

export type AlertEmail = {
  from: string;
  subject: string;
  date: Date | null;
  html: string | null;
  text: string | null;
  /** The Authentication-Results header(s) Gmail added. */
  authResults: string;
};

export type AlertListing = {
  source: AlertSource;
  item_id: string;
  title: string;
  url: string;
  price: number | null;
  location: string | null;
  alert_name: string | null;
  emailed_at: string | null;
  /** Title and nearby email text, for matching part numbers. Not saved. */
  text: string;
};

/** Which site the sender claims to be, by the From address's domain. */
export function senderSource(from: string): AlertSource | null {
  const domain = from.toLowerCase().match(/@([a-z0-9.-]+)>?\s*$/)?.[1];
  if (!domain) return null;
  for (const [key, s] of Object.entries(alertSources) as [AlertSource, (typeof alertSources)[AlertSource]][]) {
    if (domain === s.domain || domain.endsWith(`.${s.domain}`)) return key;
  }
  return null;
}

/**
 * True when Gmail's checks say the email really came from the site: DMARC passed for its domain, or a
 * DKIM signature from its domain passed. A From address alone is easy to fake.
 */
export function senderVerified(authResults: string, source: AlertSource): boolean {
  const d = alertSources[source].domain.replace(/\./g, "\\.");
  const ofSite = `(?:[a-z0-9-]+\\.)*${d}`;
  const dmarc = new RegExp(`dmarc=pass[^;]*header\\.from=${ofSite}(?=[\\s;)]|$)`, "i");
  const dkim = new RegExp(`dkim=pass[^;]*header\\.(?:i=[^;\\s]*@|d=)${ofSite}(?=[\\s;)]|$)`, "i");
  return dmarc.test(authResults) || dkim.test(authResults);
}

type Found = { source: AlertSource; item_id: string; url: string; location: string | null };

/** A link to one listing on the site, or null for anything else (logos, account pages, unsubscribe). */
export function listingLink(raw: string): Found | null {
  let url: URL;
  try {
    url = new URL(raw.replace(/&amp;/g, "&").trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  url.protocol = "https:";
  const host = url.hostname.toLowerCase();

  if (host.endsWith(".craigslist.org")) {
    // Alert emails (2026): www.craigslist.org/view/d/<title-slug>/<code>. Older: <city>.craigslist.org/…/<number>.html
    const view = url.pathname.match(/^\/view\/d\/[^/]+\/([A-Za-z0-9]{8,40})\/?$/)?.[1];
    if (view) return { source: "craigslist", item_id: view, url: `https://${host}${url.pathname}`, location: null };
    const id = url.pathname.match(/\/(\d{8,12})\.html$/)?.[1];
    if (!id) return null;
    const city = host.split(".")[0];
    return { source: "craigslist", item_id: id, url: `https://${host}${url.pathname}`, location: city === "www" ? null : city };
  }

  if (host === "govdeals.com" || host.endsWith(".govdeals.com")) {
    // New site: /en/asset/<item>/<account>. Old site: index.cfm?fa=Main.Item&itemid=…&acctid=…
    const asset = url.pathname.match(/\/asset\/(\d+)\/(\d+)/);
    const itemid = url.searchParams.get("itemid") ?? url.searchParams.get("itemID");
    const acctid = url.searchParams.get("acctid") ?? url.searchParams.get("acctID");
    const id = asset ? `${asset[1]}-${asset[2]}` : itemid && acctid ? `${itemid}-${acctid}` : null;
    if (!id) return null;
    url.hash = "";
    for (const k of [...url.searchParams.keys()]) if (/^utm_/i.test(k)) url.searchParams.delete(k);
    return { source: "govdeals", item_id: id, url: url.toString(), location: null };
  }

  if (host === "ebay.com" || host.endsWith(".ebay.com")) {
    // /itm/<number>?<tracking>, or older /itm/<title-slug>/<number>. The link keeps only the item number.
    const id = url.pathname.match(/^\/itm\/(?:[^/]+\/)?(\d{9,15})\/?$/)?.[1];
    return id ? { source: "ebay", item_id: id, url: `https://www.ebay.com/itm/${id}`, location: null } : null;
  }
  return null;
}

const generic = /^(view|see|open|click|details?|more|bid|buy|here|view (item|listing|details)|see (more|details)|bid now|click here)\.?$/i;

function firstPrice(s: string): number | null {
  const m = s.match(/\$\s?(\d[\d,]*(?:\.\d{1,2})?)/);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  return Number.isFinite(n) && n < 1e9 ? n : null;
}

function nearbyLocation(source: AlertSource, s: string): string | null {
  // eBay alert emails don't say where an item is.
  if (source === "ebay") return null;
  const head = s.slice(0, 160);
  if (source === "craigslist") {
    // "- $25 (Northwest Austin (Jollyville Rd))": everything inside the outer brackets at the end of the price line.
    const line = head.match(/^[^\n(]*\$[\d,.]+[^\n(]*\((.{2,70})\)\s*$/m) ?? head.match(/\(([^()$]{2,40})\)/);
    return line ? line[1].trim() : null;
  }
  const m = head.match(/\b([A-Z][A-Za-z.' -]{1,30}, [A-Z]{2})\b/) ?? head.match(/location\s*:\s*([^\n]{2,60})/i);
  return m ? m[1].trim() : null;
}

/** Every listing in one alert email. Returns [] for emails from other senders or that fail the check. */
export function parseAlertEmail(email: AlertEmail): AlertListing[] {
  const source = senderSource(email.from);
  if (!source || !senderVerified(email.authResults, source)) return [];
  // eBay also sends marketing ("Act now, interest is heating up!") and account emails with item links in them.
  if (source === "ebay" && !isEbaySavedSearchAlert(email)) return [];

  // Each link and the text that follows it (up to the next link), in reading order.
  const pieces: { href: string; linkText: string; after: string }[] = [];
  // eBay emails list the search's new matches first, then items that aren't matches ("You might also like",
  // "Auction items ending soon"): only the part before those is read. Their plain text repeats the image
  // captions ("Image of …"), so eBay's HTML alone is used.
  const html = email.html && source === "ebay" ? ebayMatchesOnly(email.html) : email.html;
  const plain = source === "ebay" && email.html ? null : email.text;
  if (html) {
    const hrefs: string[] = [];
    const marked = html.replace(/<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, inner: string) => {
      hrefs.push(href);
      return ` \u0001${hrefs.length - 1}\u0002${inner}\u0003 `;
    });
    const text = htmlToText(marked);
    for (const m of text.matchAll(/\u0001(\d+)\u0002([\s\S]*?)\u0003([^\u0001]*)/g)) {
      // A link inside another link (some eBay layouts) leaves its marker in the outer link's text: drop it.
      pieces.push({ href: hrefs[Number(m[1])], linkText: clean(m[2]), after: clean(m[3], true) });
    }
  }
  if (plain) {
    // Plain-text alerts: the title is usually the line just above the link.
    const lines = (source === "ebay" ? ebayMatchesOnly(plain) : plain).split(/\r?\n/);
    lines.forEach((line, i) => {
      for (const m of line.matchAll(/https?:\/\/[^\s<>"')\]]+/g)) {
        const before = line.slice(0, m.index).trim() || (lines[i - 1] ?? "").trim();
        pieces.push({ href: m[0], linkText: before, after: lines.slice(i + 1, i + 4).join("\n") });
      }
    });
  }

  const alertName = source === "ebay" ? ebaySearchName(pieces.map((p) => p.href), email.subject) : email.subject;
  const byId = new Map<string, AlertListing>();
  /** Listings whose location is only the Craigslist city from the link, so text near a later link wins. */
  const cityOnly = new Set<string>();
  for (const p of pieces) {
    const link = listingLink(p.href);
    if (!link || link.source !== source) continue;
    const title = p.linkText.length >= 4 && !generic.test(p.linkText) && !/^https?:\/\//.test(p.linkText) ? p.linkText.slice(0, 300) : "";
    const near = `${p.linkText}\n${p.after.slice(0, 300)}`;
    const place = nearbyLocation(source, p.after);
    const prev = byId.get(link.item_id);
    if (prev) {
      // The same listing linked twice (picture, then title): keep the best of each.
      if (title.length > prev.title.length) prev.title = title;
      prev.price ??= firstPrice(near);
      if (place && (prev.location == null || cityOnly.has(link.item_id))) {
        prev.location = place;
        cityOnly.delete(link.item_id);
      }
      prev.text += `\n${near}`;
      continue;
    }
    if (!place && link.location) cityOnly.add(link.item_id);
    byId.set(link.item_id, {
      source,
      item_id: link.item_id,
      title,
      url: link.url,
      price: firstPrice(near),
      location: place ?? link.location,
      alert_name: alertName ? alertName.slice(0, 200) : null,
      emailed_at: email.date && !Number.isNaN(email.date.getTime()) ? email.date.toISOString() : null,
      text: near,
    });
  }
  // GovDeals' saved-search emails (since Dec 2026) list no items, only "7 new assets" per search: one entry each.
  if (source === "govdeals" && byId.size === 0 && email.html) return govdealsSearchCounts(email);
  // Craigslist alerts link back to their search (/search/area/<city>?…): name that city on each listing,
  // since the listing links no longer carry it and "Northwest" alone could be any city.
  const area = source === "craigslist" ? searchArea(pieces.map((p) => p.href)) : null;
  // A listing whose only links had no words gets a plain name rather than being dropped.
  return [...byId.values()].map((l) => ({
    ...l,
    title: l.title || `${alertSources[source].name} listing ${l.item_id}`,
    location: withArea(l.location, area),
  }));
}

/**
 * GovDeals "New Assets From Your Saved Search" emails name each saved search and how many items it found
 * ("'network switch'" … "7 new assets"); every link is a click-tracking redirect, so there's no item to save.
 * Each search becomes one entry that opens GovDeals' newest results for it, once per search per email day.
 */
export function govdealsSearchCounts(email: AlertEmail): AlertListing[] {
  const day = email.date && !Number.isNaN(email.date.getTime()) ? email.date.toISOString() : null;
  const out = new Map<string, AlertListing>();
  const html = (email.html ?? "").replace(/&#39;|&#x27;|&apos;/gi, "'").replace(/&quot;/gi, '"').replace(/&amp;/gi, "&");
  for (const m of html.matchAll(/<strong>\s*'([^'<]{1,80})'\s*<\/strong>[\s\S]{0,2000}?<a\b[^>]*>\s*(\d{1,5})\s+new\s+assets?\s*<\/a>/gi)) {
    const words = m[1].replace(/\s+/g, " ").trim();
    const count = Number(m[2]);
    if (!words || !count) continue;
    const item_id = `search-${(day ?? "").slice(0, 10)}-${words.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`.slice(0, 100);
    const title = `${count} new on GovDeals for "${words}"`;
    out.set(item_id, {
      source: "govdeals",
      item_id,
      title,
      url: `https://www.govdeals.com/en/search?kWord=${encodeURIComponent(words)}&sf=latestonline&so=desc`,
      price: null,
      location: null,
      alert_name: email.subject ? email.subject.slice(0, 200) : null,
      emailed_at: day,
      text: title,
    });
  }
  return [...out.values()];
}

/** Text without the link markers above or other control characters; on one line unless keepLines. */
function clean(s: string, keepLines = false): string {
  const t = fixMojibake(s).replace(/\u0001\d*\u0002?/g, " ").replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ");
  return (keepLines ? t : t.replace(/\s+/g, " ")).trim();
}

/**
 * True for an eBay saved-search alert: its subject ends with the match count ('"qsfp", > $100.00: 259 matches',
 * '…: Only 1 match'), or it talks about the saved search and links to its results (/sch/?_nkw=).
 * Marketing and account emails from the same address have neither.
 */
export function isEbaySavedSearchAlert(email: Pick<AlertEmail, "subject" | "html" | "text">): boolean {
  if (/:\s*(?:only\s+)?[\d,]+\+?\s+(?:new\s+)?match(?:es)?\s*$/i.test(email.subject ?? "")) return true;
  const body = email.html ?? email.text ?? "";
  return /saved search/i.test(body) && /\/sch\/[^"'\s]*[?&](?:amp;)?_nkw=/i.test(body);
}

/** The part of an eBay alert email before "You might also like" / "Auction items ending soon" (not search matches). */
export function ebayMatchesOnly(body: string): string {
  const end = body.search(/you might also like|auction items ending soon/i);
  return end < 0 ? body : body.slice(0, end);
}

/**
 * The saved search an eBay alert is for, in full, from its link to the search results (?_nkw=…):
 * the subject cuts it short and adds the count ('("sn3700","900-9x81q-00cn-st0","mqm8510-...: Only 1 match').
 */
export function ebaySearchName(hrefs: string[], subject: string): string | null {
  for (const raw of hrefs) {
    try {
      const url = new URL(raw.replace(/&amp;/g, "&"));
      if (!/(^|\.)ebay\.com$/i.test(url.hostname) || !url.pathname.startsWith("/sch/")) continue;
      const words = url.searchParams.get("_nkw")?.replace(/\s+/g, " ").trim();
      if (words) return words;
    } catch {
      continue;
    }
  }
  return subject.replace(/:\s*(?:only\s+)?[\d,]+\s+match(?:es)?\s*$/i, "").trim() || null;
}

/** Craigslist area slugs whose display name isn't just the slug with a capital. */
const areaNames: Record<string, string> = {
  sanantonio: "San Antonio",
  elpaso: "El Paso",
  sfbay: "SF Bay Area",
  losangeles: "Los Angeles",
  sandiego: "San Diego",
  saltlakecity: "Salt Lake City",
  lasvegas: "Las Vegas",
  newyork: "New York",
  neworleans: "New Orleans",
  kansascity: "Kansas City",
  oklahomacity: "Oklahoma City",
  stlouis: "St. Louis",
  minneapolis: "Minneapolis",
  washingtondc: "Washington DC",
  lubbock: "Lubbock",
  corpuschristi: "Corpus Christi",
  collegestation: "College Station",
  fortworth: "Fort Worth",
};

/**
 * The city of the search an alert came from, from its "see all results" link:
 *   /search/area/dallas?…            → "Dallas"
 *   /search/city/san-antonio-tx?…    → "San Antonio"
 *   dallas.craigslist.org/search/…   → "Dallas"
 * A radius search (a /search/city/ link, a ZIP code, or radius=) reaches other cities, so it becomes "near Dallas".
 */
export function searchArea(hrefs: string[]): string | null {
  for (const raw of hrefs) {
    let url: URL;
    try {
      url = new URL(raw.replace(/&amp;/g, "&"));
    } catch {
      continue;
    }
    if (!url.hostname.toLowerCase().endsWith("craigslist.org") || !url.pathname.startsWith("/search/")) continue;
    let name: string | null = null;
    const area = url.pathname.match(/^\/search\/area\/([a-z]{2,30})\b/i)?.[1]?.toLowerCase();
    const city = url.pathname.match(/^\/search\/city\/([a-z-]{2,40})\b/i)?.[1]?.toLowerCase();
    const sub = url.hostname.toLowerCase().match(/^([a-z]{2,30})\.craigslist\.org$/)?.[1];
    if (area) name = areaNames[area] ?? titleCase(area);
    else if (city) name = city === "washington-dc" ? "Washington DC" : titleCase(city.replace(/-[a-z]{2}$/, "").replace(/-/g, " "));
    else if (sub && sub !== "www" && sub !== "accounts") name = areaNames[sub] ?? titleCase(sub);
    if (!name) continue;
    // Radius searches: alert emails link to /search/city/<city>-<st>?postal=… without the miles, so a ZIP code counts too.
    const miles = Number(url.searchParams.get("radius") ?? url.searchParams.get("search_distance") ?? 0);
    const radius = miles > 0 || Boolean(city) || url.searchParams.has("postal");
    return radius ? `near ${name}` : name;
  }
  return null;
}

function titleCase(s: string): string {
  return s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

/**
 * "Northwest" + Dallas → "Northwest · Dallas"; "NW AUSTIN" + Austin stays as it is;
 * "Waco, TX" + "near Austin" → "Waco, TX · near Austin"; no location + "near Austin" → "near Austin".
 */
export function withArea(location: string | null, area: string | null): string | null {
  if (!area) return location;
  if (!location) return area;
  const squash = (s: string) => s.toLowerCase().replace(/^near /, "").replace(/[^a-z]/g, "");
  return squash(location).includes(squash(area)) ? location : `${location} · ${area}`.slice(0, 80);
}

/** Windows-1252 characters for bytes 0x80–0x9F, so text decoded as Windows-1252 can be turned back into bytes. */
const cp1252: Record<string, number> = {
  "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88, "‰": 0x89, "Š": 0x8a,
  "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97,
  "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b, "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f,
};

/**
 * Repairs UTF-8 text that was read as Latin-1 or Windows-1252: Craigslist alert titles arrive with a dash as
 * "â" plus two invisible characters, and "21.5”" as "21.5â" plus two. Each run of such characters is turned back
 * into bytes and decoded as UTF-8; a run that isn't valid UTF-8 (real "café", "Señor") is left as it is.
 */
export function fixMojibake(s: string): string {
  const pattern = /[\u00c2-\u00f4](?:[\u0080-\u00bf€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]){1,3}/g;
  if (!pattern.test(s)) return s;
  const utf8 = new TextDecoder("utf-8", { fatal: true });
  return s.replace(pattern, (run) => {
    const bytes = Uint8Array.from([...run], (c) => cp1252[c] ?? c.charCodeAt(0));
    try {
      return utf8.decode(bytes);
    } catch {
      return run;
    }
  });
}
