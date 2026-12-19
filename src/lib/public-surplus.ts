/**
 * Public Surplus (publicsurplus.com) for the Hunt tab: its ordinary search pages, read like a visitor would
 * (no account, no hidden endpoints). Its keyword search also looks in descriptions, and it can limit results
 * to auctions started in the last hour, day, 2 days or week. Parsing here has no network; see hunt.ts.
 */

export const PS_SITE = "https://www.publicsurplus.com";

/** The search's "Started within" choices, in hours. */
const startChoices = [1, 24, 48, 168];

/** The smallest "Started within" choice that covers the period (at most a week). */
export function startHoursFor(hours: number): number {
  return startChoices.find((h) => h >= hours) ?? 168;
}

/** Search for one keyword among auctions started within `startHours`, any category, newest page first. */
export function psSearchUrl(keyword: string, startHours: number): string {
  const qs = new URLSearchParams({
    posting: "y",
    page: "0",
    sortDesc: "N",
    keyWord: keyword,
    catId: "-1",
    endHours: "-1",
    startHours: String(startHours),
    lowerPrice: "0",
    higherPrice: "0",
    milesLocation: "-1",
    search: "Search",
  });
  return `${PS_SITE}/sms/browse/search?${qs}`;
}

export function psAuctionUrl(id: string): string {
  return `${PS_SITE}/sms/auction/view?auc=${id}`;
}

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };

function decode(s: string): string {
  return s
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (_, e: string) => entities[e])
    .replace(/&#(\d{1,6});/g, (_, n: string) => String.fromCodePoint(Number(n)));
}

export type PsResult = { id: string; title: string; state: string | null; price: number | null };

/** The auctions on one search page. */
export function parsePsSearch(html: string): PsResult[] {
  const out: PsResult[] = [];
  const seen = new Set<string>();
  const blocks = html.split(/<div class="auction-item" id="(?=\d+searchGrid")/).slice(1);
  for (const block of blocks) {
    const id = block.match(/^(\d{5,10})searchGrid"/)?.[1];
    if (!id || seen.has(id)) continue;
    const title = block.match(/title="#\d+ - ([^"]*)"/)?.[1];
    if (!title) continue;
    seen.add(id);
    const state = block.match(/class="auction-item-state">\s*([A-Z]{2})\s*</)?.[1] ?? null;
    const price = block.match(new RegExp(`id="val_${id}searchGrid">\\s*\\$\\s*([\\d,]+(?:\\.\\d{1,2})?)`))?.[1];
    out.push({
      id,
      title: decode(title).replace(/\s+/g, " ").trim().slice(0, 300),
      state,
      price: price ? Number(price.replace(/,/g, "")) : null,
    });
  }
  return out;
}

/** US time zones Public Surplus writes after its dates. */
const zones: Record<string, number> = {
  EST: -5, EDT: -4, CST: -6, CDT: -5, MST: -7, MDT: -6, PST: -8, PDT: -7, AKST: -9, AKDT: -8, HST: -10, HDT: -9,
};
const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "Dec 11, 2026 04:42 PM MST" → Date, or null. */
export function parsePsDate(s: string): Date | null {
  const m = s.match(/([A-Za-z]{3})[a-z]*\.? (\d{1,2}), (\d{4}),? (\d{1,2}):(\d{2}) ?(AM|PM) ([A-Z]{3,4})/);
  if (!m) return null;
  const month = months.indexOf(m[1].toLowerCase());
  const offset = zones[m[7]];
  if (month < 0 || offset === undefined) return null;
  let hour = Number(m[4]) % 12;
  if (m[6] === "PM") hour += 12;
  return new Date(Date.UTC(Number(m[3]), month, Number(m[2]), hour - offset, Number(m[5])));
}

/** What an auction page adds: when it started, and its text (title and description) for part numbers. */
export function parsePsAuction(html: string): { started: Date | null; text: string } {
  const text = decode(
    html
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  ).replace(/\s+/g, " ");
  const started = text.match(/Auction Started\s+([A-Za-z]{3}[^A-Z]*?\d{4},? \d{1,2}:\d{2} ?[AP]M [A-Z]{3,4})/)?.[1];
  return { started: started ? parsePsDate(started) : null, text: text.slice(0, 20_000) };
}
