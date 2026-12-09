import "server-only";
import citiesData from "@/data/us-cities.json";

/**
 * Turns messy truck-list lines into real towns: "Atlanta, GA 143", "TRUCK 12 ATLNTA GA",
 * "dallas texas" → "Atlanta, GA" / "Dallas, TX", with map coordinates. Numbers and stray
 * characters are dropped, state names become codes, and small typos are matched to the
 * closest real town in that state (bigger towns win ties).
 */

type Row = [name: string, state: string, lat: number, lng: number, pop: number];
type City = { name: string; state: string; lat: number; lng: number; pop: number; norm: string };

export type Place = {
  /** The original line, as pasted. */
  input: string;
  /** "Atlanta, GA", or null when the line couldn't be read. */
  label: string | null;
  lat: number | null;
  lng: number | null;
  /** ok: exact match · fixed: spelling corrected · guessed: no state given, picked the biggest town · unknown: not found */
  status: "ok" | "fixed" | "guessed" | "unknown";
  note?: string;
  /** The line names a state somewhere ("Big Cabin, OK"), so even if the town wasn't found it's probably a real place. */
  hasState?: boolean;
  /** Details kept from the line besides the town: "53 ft reefer", "empty 12/8". */
  extra?: string;
};

const STATES: Record<string, string> = {
  AL: "alabama", AK: "alaska", AZ: "arizona", AR: "arkansas", CA: "california", CO: "colorado", CT: "connecticut",
  DE: "delaware", DC: "district of columbia", FL: "florida", GA: "georgia", HI: "hawaii", ID: "idaho", IL: "illinois",
  IN: "indiana", IA: "iowa", KS: "kansas", KY: "kentucky", LA: "louisiana", ME: "maine", MD: "maryland",
  MA: "massachusetts", MI: "michigan", MN: "minnesota", MS: "mississippi", MO: "missouri", MT: "montana",
  NE: "nebraska", NV: "nevada", NH: "new hampshire", NJ: "new jersey", NM: "new mexico", NY: "new york",
  NC: "north carolina", ND: "north dakota", OH: "ohio", OK: "oklahoma", OR: "oregon", PA: "pennsylvania",
  RI: "rhode island", SC: "south carolina", SD: "south dakota", TN: "tennessee", TX: "texas", UT: "utah",
  VT: "vermont", VA: "virginia", WA: "washington", WV: "west virginia", WI: "wisconsin", WY: "wyoming",
};
const STATE_BY_NAME = new Map(Object.entries(STATES).map(([code, name]) => [name, code]));

/** Lowercase, no punctuation, and common spellings made the same ("St." = "Saint", "Ft" = "Fort"). */
export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[.'’]/g, "")
    .replace(/[-/]/g, " ")
    .replace(/\bsaint\b/g, "st")
    .replace(/\bsainte\b/g, "ste")
    .replace(/\bfort\b/g, "ft")
    .replace(/\bmount\b/g, "mt")
    .replace(/\s+/g, " ")
    .trim();
}

// Lookup tables, built once per server instance.
const BY_STATE = new Map<string, City[]>();
const EXACT = new Map<string, City>();
const BY_NAME = new Map<string, City[]>();
for (const [name, state, lat, lng, pop] of citiesData as Row[]) {
  const city: City = { name, state, lat, lng, pop, norm: normalizeName(name) };
  if (!BY_STATE.has(state)) BY_STATE.set(state, []);
  BY_STATE.get(state)!.push(city);
  const key = `${city.norm}|${state}`;
  if (!EXACT.has(key)) EXACT.set(key, city); // the list is biggest-first, so the first one wins
  if (!BY_NAME.has(city.norm)) BY_NAME.set(city.norm, []);
  BY_NAME.get(city.norm)!.push(city);
}

/** Edit distance (insert, delete, change, swap two letters), giving up once it passes `max`. */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev2 = new Array(b.length + 1).fill(0);
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v);
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return max + 1;
    prev2.splice(0, prev2.length, ...prev);
    prev = cur;
  }
  return prev[b.length];
}

/** How many typos to forgive: none for very short names, up to 2 for long ones. */
const allowedTypos = (s: string) => (s.length <= 3 ? 0 : s.length <= 7 ? 1 : 2);

/** Finds the town in a state from the words before the state ("truck 12 atlanta" → Atlanta). */
function matchInState(words: string[], state: string): { city: City; fixed: boolean; used: number } | null {
  // Exact first, longest name first ("west palm beach" before "palm beach" before "beach").
  for (let n = Math.min(4, words.length); n >= 1; n--) {
    const hit = EXACT.get(`${normalizeName(words.slice(-n).join(" "))}|${state}`);
    if (hit) return { city: hit, fixed: false, used: n };
  }
  // Then spelling fixes, among that state's towns.
  const towns = BY_STATE.get(state) ?? [];
  let best: { city: City; d: number } | null = null;
  for (let n = Math.min(3, words.length); n >= 1; n--) {
    const guess = normalizeName(words.slice(-n).join(" "));
    const max = allowedTypos(guess);
    if (max === 0) continue;
    for (const town of towns) {
      const d = distance(guess, town.norm, max);
      if (d <= max && (!best || d < best.d || (d === best.d && town.pop > best.city.pop))) best = { city: town, d };
    }
    if (best) return { city: best.city, fixed: true, used: n };
  }
  return null;
}

/**
 * Where states are named in the line: "TX", "Texas", "New Mexico"… (positions count words only,
 * commas aside). Two-letter codes count when written in capitals ("GA") or right after a comma
 * (", ga"), so ordinary words like "in" or "me" aren't mistaken for Indiana or Maine.
 */
function stateSpots(tokens: string[]): { words: string[]; spots: { start: number; len: number; code: string }[] } {
  const words: string[] = [];
  const spots: { start: number; len: number; code: string }[] = [];
  tokens.forEach((t, i) => {
    if (t === ",") return;
    const at = words.length;
    words.push(t);
    if (/^[A-Za-z]{2}$/.test(t) && STATES[t.toUpperCase()] && (t === t.toUpperCase() || tokens[i - 1] === ",")) {
      spots.push({ start: at, len: 1, code: t.toUpperCase() });
    }
  });
  for (let i = 0; i < words.length; i++) {
    for (const len of [3, 2, 1]) {
      const code = STATE_BY_NAME.get(words.slice(i, i + len).join(" ").toLowerCase());
      if (code) {
        spots.push({ start: i, len, code });
        break;
      }
    }
  }
  spots.sort((a, b) => a.start - b.start);
  return { words, spots };
}

/**
 * What's left on the line once the town and state are taken out, kept as a note:
 * "#7 - Ft Worth, Tx (empty 12/8)" → "#7 - empty 12/8", "Laredo TX 53 ft reefer" → "53 ft reefer".
 * Leftovers with no letters (counts like "143", zip codes) are dropped.
 */
function extraOf(input: string, used: string[]): string | undefined {
  if (used.length === 0) return undefined;
  const pattern = used.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^A-Za-z]{0,6}");
  const rest = input
    .replace(new RegExp(pattern, "i"), " ")
    .replace(/[()[\]{}]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;:|/\-–—.]+|[\s,;:|/\-–—.]+$/g, "")
    .trim();
  return /[A-Za-z]/.test(rest) ? rest.slice(0, 80) : undefined;
}

/** Reads one line of a truck list. */
export function parsePlace(input: string): Place {
  const text = input
    .replace(/\d+/g, " ") // truck numbers, zip codes, counts
    .replace(/[^A-Za-z,.'’\- ]+/g, " ") // stray symbols
    .replace(/,/g, " , ")
    .replace(/\s+/g, " ")
    .trim();
  const { words, spots } = stateSpots(text.split(" ").filter(Boolean));
  const lastWord = words[words.length - 1] ?? "";
  const hasState = spots.length > 0 || (words.length > 1 && /^[A-Za-z]{2}$/.test(lastWord) && Boolean(STATES[lastWord.toUpperCase()]));
  const unknown: Place = {
    input,
    label: null,
    lat: null,
    lng: null,
    status: "unknown",
    note: "Couldn't find this town. Check the spelling and state.",
    hasState,
  };
  if (words.length === 0) return { ...unknown, note: "Nothing to read on this line." };

  // The first state that has a matching town before it wins ("TRUCK IN ATLANTA GA" skips "IN").
  for (const spot of spots) {
    const before = words.slice(0, spot.start);
    if (before.length === 0) continue;
    const m = matchInState(before, spot.code);
    if (m) {
      return {
        input,
        label: `${m.city.name}, ${m.city.state}`,
        lat: m.city.lat,
        lng: m.city.lng,
        status: m.fixed ? "fixed" : "ok",
        note: m.fixed ? "Spelling corrected" : undefined,
        extra: extraOf(input, [...before.slice(-m.used), ...words.slice(spot.start, spot.start + spot.len)]),
      };
    }
  }

  // A lowercase state code still counts when a real town sits right before it: "montgomery al 48ft".
  for (let i = 1; i < words.length; i++) {
    const w = words[i];
    if (!/^[A-Za-z]{2}$/.test(w) || !STATES[w.toUpperCase()]) continue;
    const before = words.slice(0, i);
    const m = matchInState(before, w.toUpperCase());
    if (m) {
      return {
        input,
        label: `${m.city.name}, ${m.city.state}`,
        lat: m.city.lat,
        lng: m.city.lng,
        status: m.fixed ? "fixed" : "ok",
        note: m.fixed ? "Spelling corrected" : undefined,
        extra: extraOf(input, [...before.slice(-m.used), w]),
      };
    }
  }

  // No state written (or none matched): look for a town name anywhere on the line ("Springfield flatbed")
  // and take the biggest town of that name. Longer names first, then the earliest.
  const tail = spots.length ? words.slice(0, spots[0].start) : words;
  for (let n = Math.min(4, tail.length); n >= 1; n--) {
    for (let start = 0; start + n <= tail.length; start++) {
      const part = tail.slice(start, start + n);
      const towns = BY_NAME.get(normalizeName(part.join(" ")));
      if (!towns?.length) continue;
      const top = [...towns].sort((a, b) => b.pop - a.pop)[0];
      return {
        input,
        label: `${top.name}, ${top.state}`,
        lat: top.lat,
        lng: top.lng,
        status: "guessed",
        note: towns.length > 1 ? `No state given: picked ${top.state} (biggest of ${towns.length})` : "No state given",
        extra: extraOf(input, part),
      };
    }
  }
  return unknown;
}

/** Splits pasted text into lines and reads each one, skipping blank lines. */
export function parseTruckList(text: string): Place[] {
  return text
    .split(/\r?\n|;|\t{2,}/)
    .map((l) => l.trim())
    .filter((l) => /[A-Za-z]{2}/.test(l))
    .slice(0, 300)
    .map(parsePlace);
}
