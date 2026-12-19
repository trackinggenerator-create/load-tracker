import "server-only";

/**
 * eBay's official Browse API, for the Hunt tab: newest listings for a keyword. Needs an app's production keys
 * from developer.ebay.com (EBAY_CLIENT_ID and EBAY_CLIENT_SECRET, server only); with them it signs in as the
 * app itself (no eBay account), which is all public search needs.
 */

export function ebayApiConfigured(): boolean {
  return Boolean(process.env.EBAY_CLIENT_ID && process.env.EBAY_CLIENT_SECRET);
}

let token: { value: string; until: number } | null = null;

async function accessToken(): Promise<string> {
  if (token && Date.now() < token.until) return token.value;
  const basic = Buffer.from(`${process.env.EBAY_CLIENT_ID!.trim()}:${process.env.EBAY_CLIENT_SECRET!.trim()}`).toString("base64");
  const res = await fetch("https://api.ebay.com/identity/v1/oauth2/token", {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", scope: "https://api.ebay.com/oauth/api_scope" }),
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (res.status === 400 || res.status === 401) throw new Error("eBay didn't accept EBAY_CLIENT_ID / EBAY_CLIENT_SECRET");
  if (!res.ok) throw new Error(`eBay sign-in answered ${res.status}`);
  const body = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new Error("eBay sign-in gave no token");
  token = { value: body.access_token, until: Date.now() + Math.max(60, (body.expires_in ?? 7200) - 300) * 1000 };
  return token.value;
}

/** The part of a Browse API item summary this reads. */
type Summary = {
  itemId?: string;
  legacyItemId?: string;
  title?: string;
  price?: { value?: string; currency?: string };
  itemLocation?: { city?: string; stateOrProvince?: string; postalCode?: string; country?: string };
  itemCreationDate?: string;
};

export type EbayItem = { id: string; title: string; url: string; price: number | null; location: string | null; listed_at: string };

/** Item number from "v1|123456789012|0", or the legacy id. */
function itemNumber(s: Summary): string | null {
  const id = s.legacyItemId ?? s.itemId?.match(/^v1\|(\d{9,15})\|/)?.[1];
  return id && /^\d{9,15}$/.test(id) ? id : null;
}

function place(l: Summary["itemLocation"]): string | null {
  if (!l) return null;
  const town = [l.city, l.stateOrProvince].filter(Boolean).join(", ");
  const where = town || l.postalCode || "";
  const country = l.country && l.country !== "US" ? l.country : "";
  return [where, country].filter(Boolean).join(" ").slice(0, 100) || null;
}

/** Turns a Browse API search answer into listings, keeping only those listed at or after `since`. */
export function parseEbaySearch(body: { itemSummaries?: Summary[] }, since: Date): EbayItem[] {
  const out: EbayItem[] = [];
  for (const s of body.itemSummaries ?? []) {
    const id = itemNumber(s);
    const listed = s.itemCreationDate ? new Date(s.itemCreationDate) : null;
    if (!id || !s.title || !listed || Number.isNaN(listed.getTime()) || listed < since) continue;
    const value = Number(s.price?.value);
    out.push({
      id,
      title: s.title.replace(/\s+/g, " ").trim().slice(0, 300),
      url: `https://www.ebay.com/itm/${id}`,
      price: Number.isFinite(value) && (!s.price?.currency || s.price.currency === "USD") ? value : null,
      location: place(s.itemLocation),
      listed_at: listed.toISOString(),
    });
  }
  return out;
}

/** The newest listings (up to 100) for a keyword on eBay US, listed at or after `since`. */
export async function searchEbayNewest(keyword: string, since: Date): Promise<EbayItem[]> {
  const auth = await accessToken();
  const qs = new URLSearchParams({ q: keyword.slice(0, 100), sort: "newlyListed", limit: "100" });
  const res = await fetch(`https://api.ebay.com/buy/browse/v1/item_summary/search?${qs}`, {
    headers: { Authorization: `Bearer ${auth}`, "X-EBAY-C-MARKETPLACE-ID": "EBAY_US", Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (res.status === 401) token = null;
  if (res.status === 429) throw new Error("eBay's daily search limit was reached; try again tomorrow");
  if (!res.ok) throw new Error(`eBay search answered ${res.status}`);
  return parseEbaySearch((await res.json()) as { itemSummaries?: Summary[] }, since);
}
