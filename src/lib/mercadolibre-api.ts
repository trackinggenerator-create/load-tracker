import "server-only";

/**
 * Mercado Libre México's official API, for the Alerts tab (see mercadolibre-alerts.ts). Needs an app made at developers.mercadolibre.com.mx
 * (MERCADOLIBRE_CLIENT_ID and MERCADOLIBRE_CLIENT_SECRET, server only); with them it signs in as the app itself.
 * Its website is not read: robots.txt shuts out AI agents, and plain search without a token is refused.
 *
 * Search has no newest-first order and its results carry no date, so each part's most relevant listings are
 * searched and the ones that match are then looked up (20 at a time) for the date they were created.
 */

const API = "https://api.mercadolibre.com";

export function mercadoLibreConfigured(): boolean {
  return Boolean(process.env.MERCADOLIBRE_CLIENT_ID && process.env.MERCADOLIBRE_CLIENT_SECRET);
}

let token: { value: string; until: number } | null = null;

async function accessToken(): Promise<string> {
  if (token && Date.now() < token.until) return token.value;
  const res = await fetch(`${API}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: process.env.MERCADOLIBRE_CLIENT_ID!.trim(),
      client_secret: process.env.MERCADOLIBRE_CLIENT_SECRET!.trim(),
    }),
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (res.status === 400 || res.status === 401 || res.status === 403) {
    throw new Error("Mercado Libre didn't accept MERCADOLIBRE_CLIENT_ID / MERCADOLIBRE_CLIENT_SECRET");
  }
  if (!res.ok) throw new Error(`Mercado Libre sign-in answered ${res.status}`);
  const body = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new Error("Mercado Libre sign-in gave no token");
  token = { value: body.access_token, until: Date.now() + Math.max(60, (body.expires_in ?? 21600) - 300) * 1000 };
  return token.value;
}

async function get(path: string): Promise<unknown> {
  const res = await fetch(`${API}${path}`, {
    headers: { Authorization: `Bearer ${await accessToken()}`, Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (res.status === 401) token = null;
  if (res.status === 403) throw new Error("Mercado Libre refused the search; the app may need Mercado Libre's approval to use search");
  if (res.status === 429) throw new Error("Mercado Libre's search limit was reached; try again later");
  if (!res.ok) throw new Error(`Mercado Libre answered ${res.status}`);
  return res.json();
}

/** The part of a search result this reads. */
type Result = {
  id?: string;
  title?: string;
  price?: number;
  currency_id?: string;
  permalink?: string;
  address?: { city_name?: string; state_name?: string };
  seller_address?: { city?: { name?: string }; state?: { name?: string } };
};

export type MlItem = { id: string; title: string; url: string; priceText: string | null; location: string | null };

/** "MX$4,500", so pesos aren't mistaken for dollars. */
const pesos = { format: (n: number) => `MX$${Math.round(n).toLocaleString("en-US")}` };

/** Turns a search answer into listings: ids like MLM123456789 and links on mercadolibre.com.mx only. */
export function parseMlSearch(body: { results?: Result[] }): MlItem[] {
  const out: MlItem[] = [];
  for (const r of body.results ?? []) {
    if (!r.id || !/^MLM\d{6,15}$/.test(r.id) || !r.title) continue;
    let url = `https://articulo.mercadolibre.com.mx/MLM-${r.id.slice(3)}`;
    try {
      const u = new URL(r.permalink ?? "");
      if (u.protocol === "https:" && u.hostname.endsWith("mercadolibre.com.mx")) url = `${u.origin}${u.pathname}`;
    } catch {}
    const town = [r.address?.city_name ?? r.seller_address?.city?.name, r.address?.state_name ?? r.seller_address?.state?.name]
      .filter(Boolean)
      .join(", ");
    const price =
      typeof r.price === "number" && Number.isFinite(r.price)
        ? r.currency_id === "USD"
          ? `US$${r.price.toLocaleString("en-US")}`
          : pesos.format(r.price)
        : null;
    out.push({ id: r.id, title: r.title.replace(/\s+/g, " ").trim().slice(0, 300), url, priceText: price, location: town.slice(0, 100) || null });
  }
  return out;
}

/** The 50 most relevant listings for a keyword on Mercado Libre México. */
export async function searchMercadoLibre(keyword: string): Promise<MlItem[]> {
  const qs = new URLSearchParams({ q: keyword.slice(0, 100), limit: "50" });
  return parseMlSearch((await get(`/sites/MLM/search?${qs}`)) as { results?: Result[] });
}

/** When each listing was created (id → ISO time), looked up 20 at a time. Listings it can't date are left out. */
export async function mlCreatedDates(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 20) {
    const group = ids.slice(i, i + 20).filter((id) => /^MLM\d{6,15}$/.test(id));
    if (group.length === 0) continue;
    const body = (await get(`/items?ids=${group.join(",")}&attributes=id,date_created`)) as {
      code?: number;
      body?: { id?: string; date_created?: string };
    }[];
    for (const row of Array.isArray(body) ? body : []) {
      const d = row.body?.date_created ? new Date(row.body.date_created) : null;
      if (row.code === 200 && row.body?.id && d && !Number.isNaN(d.getTime())) out.set(row.body.id, d.toISOString());
    }
  }
  return out;
}
