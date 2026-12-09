"use server";

import { requireUser } from "@/lib/auth";
import { drivingMiles, drivingMilesAvailable, findTown, straightMiles } from "@/lib/miles";
import { parsePlace, parseTruckList, type Place } from "@/lib/truck-list";

/** Towns looked up online per request (for ones too small for the built-in list). */
const MAX_ONLINE_LOOKUPS = 15;

/** Fills in towns the built-in list doesn't have, by asking OpenRouteService. */
async function withOnlineLookups(places: Place[]): Promise<Place[]> {
  let left = MAX_ONLINE_LOOKUPS;
  return Promise.all(
    places.map(async (p) => {
      if (p.status !== "unknown" || left <= 0 || !/[A-Za-z]{3}/.test(p.input)) return p;
      left--;
      const query = p.input.replace(/\d+/g, " ").replace(/[^A-Za-z,.' -]+/g, " ").replace(/\s+/g, " ").trim();
      const found = await findTown(query);
      return found ? { ...p, label: found.label, lat: found.lat, lng: found.lng, status: "fixed" as const, note: "Found online (small town)" } : p;
    }),
  );
}

export type CleanResult = { text: string; places: Place[]; removed: number };

/**
 * Clean up: rewrites each line as "City, ST". Lines with no town and no state at all (headings like
 * "AVAILABLE TRUCKS 12/8", notes) are removed. Lines that name a state but whose town wasn't found
 * are kept as typed, so a real place is never thrown away.
 */
export async function cleanTruckList(text: string): Promise<CleanResult> {
  await requireUser();
  const all = await withOnlineLookups(parseTruckList(text.slice(0, 20_000)));
  const places = all.filter((p) => p.label || p.hasState);
  // Details like "53 ft reefer" stay on the line after the town: "Memphis, TN - 53 ft reefer".
  const line = (p: Place) => (p.label ? (p.extra ? `${p.label} - ${p.extra}` : p.label) : tidy(p.input));
  return { text: places.map(line).join("\n"), places, removed: all.length - places.length };
}

/** For a town that wasn't found: still drop numbers and stray symbols ("4 Big Cabin, ok 2" → "Big Cabin, OK"). */
function tidy(line: string): string {
  return line
    .replace(/\d+/g, " ")
    .replace(/[^A-Za-z,.'’\- ]+/g, " ")
    .replace(/\s*,\s*/g, ", ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,.-]+|[\s,.-]+$/g, "")
    .replace(/\b([A-Za-z]{2})$/, (code) => code.toUpperCase());
}

export type TruckMiles = Place & { miles: number | null; straight: number | null };
export type MilesResult =
  | { ok: false; error: string }
  | {
      ok: true;
      pickup: Place;
      /** The delivery city and the loaded miles from pickup to it, when one was entered. */
      delivery: (Place & { loadedMiles: number | null }) | null;
      trucks: TruckMiles[];
      kind: "driving" | "straight";
      note?: string;
    };

/** Miles from every truck on the list to the pickup city (closest first), plus loaded miles to delivery. */
export async function truckMiles(pickupText: string, listText: string, deliveryText = ""): Promise<MilesResult> {
  await requireUser();
  if (!pickupText.trim()) return { ok: false, error: "Enter the pickup city, like Dallas, TX." };
  const [pickup] = await withOnlineLookups([parsePlace(pickupText.slice(0, 200))]);
  if (pickup.lat == null || pickup.lng == null) return { ok: false, error: `Couldn't find the pickup city "${pickupText.trim()}". Check the spelling and state.` };
  let deliveryPlace: Place | null = null;
  if (deliveryText.trim()) {
    [deliveryPlace] = await withOnlineLookups([parsePlace(deliveryText.slice(0, 200))]);
    if (deliveryPlace.lat == null || deliveryPlace.lng == null) {
      return { ok: false, error: `Couldn't find the delivery city "${deliveryText.trim()}". Check the spelling and state.` };
    }
  }
  const places = await withOnlineLookups(parseTruckList(listText.slice(0, 20_000)));
  if (places.length === 0) return { ok: false, error: "Paste the truck list first: one City, ST per line." };

  const from = { lat: pickup.lat, lng: pickup.lng };
  const found = places.filter((p) => p.lat != null && p.lng != null);
  let driving: (number | null)[] | null = null;
  let note: string | undefined;
  if (drivingMilesAvailable() && found.length > 0) {
    try {
      driving = await drivingMiles(
        from,
        found.map((p) => ({ lat: p.lat!, lng: p.lng! })),
      );
    } catch (e) {
      console.error("Driving miles failed", e);
      note = "Driving miles aren't available right now, so these are straight-line miles.";
    }
  } else if (!drivingMilesAvailable()) {
    note = "Straight-line miles. Driving miles turn on once the OpenRouteService key is added.";
  }

  // Loaded miles: pickup → delivery, the same for every truck.
  let delivery: (Place & { loadedMiles: number | null }) | null = null;
  if (deliveryPlace?.lat != null && deliveryPlace.lng != null) {
    const to = { lat: deliveryPlace.lat, lng: deliveryPlace.lng };
    let loaded: number | null = null;
    if (driving) {
      try {
        loaded = (await drivingMiles(to, [from]))[0];
      } catch (e) {
        console.error("Loaded miles failed", e);
      }
    }
    delivery = { ...deliveryPlace, loadedMiles: Math.round(loaded ?? straightMiles(from, to)) };
  }

  const trucks: TruckMiles[] = places.map((p) => {
    if (p.lat == null || p.lng == null) return { ...p, miles: null, straight: null };
    const straight = Math.round(straightMiles(from, { lat: p.lat, lng: p.lng }));
    const d = driving?.[found.indexOf(p)];
    return { ...p, straight, miles: driving ? (d == null ? null : Math.round(d)) : straight };
  });
  // Closest first; ones without miles at the bottom, in the order they were pasted.
  trucks.sort((a, b) => (a.miles ?? Infinity) - (b.miles ?? Infinity));
  return { ok: true, pickup, delivery, trucks, kind: driving ? "driving" : "straight", note };
}
