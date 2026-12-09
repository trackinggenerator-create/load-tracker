import "server-only";

/**
 * Miles from each truck to the pickup.
 * Driving miles come from OpenRouteService (free account; ORS_API_KEY in .env.local and on Vercel),
 * using truck (HGV) routing, falling back to car routing if a point isn't on a truck road.
 * Without a key, or if the service is down, straight-line miles are used instead.
 */

export type Point = { lat: number; lng: number };

// OpenRouteService moved from api.openrouteservice.org to api.heigit.org (old address shut down Nov 2026).
const ORS = "https://api.heigit.org/openrouteservice";
const GEOCODE = "https://api.heigit.org/pelias/v1";
/** Trucks per routing request (OpenRouteService allows up to 50 places per request on the free plan). */
const BATCH = 49;

export function straightMiles(a: Point, b: Point): number {
  const R = 3958.8; // Earth's radius in miles
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function drivingMilesAvailable(): boolean {
  return Boolean(process.env.ORS_API_KEY?.trim());
}

async function matrix(profile: string, pickup: Point, trucks: Point[]): Promise<(number | null)[]> {
  const res = await fetch(`${ORS}/v2/matrix/${profile}`, {
    method: "POST",
    headers: { Authorization: process.env.ORS_API_KEY!.trim(), "Content-Type": "application/json" },
    body: JSON.stringify({
      locations: [[pickup.lng, pickup.lat], ...trucks.map((t) => [t.lng, t.lat])],
      sources: trucks.map((_, i) => i + 1),
      destinations: [0],
      metrics: ["distance"],
      units: "mi",
    }),
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`OpenRouteService ${profile} ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = (await res.json()) as { distances?: (number | null)[][] };
  return trucks.map((_, i) => json.distances?.[i]?.[0] ?? null);
}

/** Driving miles for each truck (null where no road route was found). Throws if the service can't be reached. */
export async function drivingMiles(pickup: Point, trucks: Point[]): Promise<(number | null)[]> {
  const out: (number | null)[] = [];
  for (let i = 0; i < trucks.length; i += BATCH) {
    const chunk = trucks.slice(i, i + BATCH);
    let miles: (number | null)[];
    try {
      miles = await matrix("driving-hgv", pickup, chunk);
    } catch (e) {
      console.error("Truck routing failed, trying car routing", e);
      miles = await matrix("driving-car", pickup, chunk);
    }
    out.push(...miles);
  }
  return out;
}

/** Looks up a small town the built-in list doesn't have ("Big Cabin, OK"). Null if not found or no key. */
export async function findTown(text: string): Promise<{ label: string; lat: number; lng: number } | null> {
  if (!drivingMilesAvailable()) return null;
  const url = new URL(`${GEOCODE}/search`);
  url.searchParams.set("text", text);
  url.searchParams.set("boundary.country", "US");
  url.searchParams.set("layers", "locality,localadmin,neighbourhood");
  url.searchParams.set("size", "1");
  try {
    const res = await fetch(url, { headers: { Authorization: process.env.ORS_API_KEY!.trim() }, signal: AbortSignal.timeout(10_000), cache: "no-store" });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      features?: { geometry: { coordinates: [number, number] }; properties: { name?: string; region_a?: string } }[];
    };
    const f = json.features?.[0];
    if (!f?.properties.name || !f.properties.region_a) return null;
    return { label: `${f.properties.name}, ${f.properties.region_a}`, lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] };
  } catch {
    return null;
  }
}
