import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { huntSite, huntSites, MAX_HOURS, PS_BATCHES, siteReady, type HuntSite } from "@/lib/hunt";
import { ignoredKeys, loadMarks, type Mark } from "@/lib/listing-marks";

// One site's search: many small requests to that site, which can take a while.
export const maxDuration = 60;

const noStore = { "Cache-Control": "no-store" };

/**
 * The Hunt tab's search for one site: { site, hours, batch? } → listings with hot parts from the last `hours`
 * hours, minus ignored ones, with their marks. Only the signed-in eBay account can use it.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "ebay") return NextResponse.json({ error: "Sign in again." }, { status: 401, headers: noStore });

  const body = (await req.json().catch(() => null)) as { site?: unknown; hours?: unknown; batch?: unknown } | null;
  const site = huntSites.find((s) => s.id === body?.site)?.id as HuntSite | undefined;
  const hours = Number(body?.hours);
  const batch = body?.batch == null ? 0 : Number(body.batch);
  if (!site || !Number.isInteger(hours) || hours < 1 || hours > MAX_HOURS || !Number.isInteger(batch) || batch < 0 || batch >= PS_BATCHES) {
    return NextResponse.json({ error: "Bad request." }, { status: 400, headers: noStore });
  }
  const { ready, why } = siteReady(site);
  if (!ready) return NextResponse.json({ error: why }, { status: 409, headers: noStore });

  const supabase = await createSupabaseServerClient();
  try {
    const [result, ignored] = await Promise.all([huntSite(supabase, site, hours, batch), ignoredKeys(supabase)]);
    const matches = result.matches.filter((m) => !ignored.has(m.key));
    const marks: Record<string, Mark> = Object.fromEntries(await loadMarks(supabase, matches.map((m) => m.key)));
    return NextResponse.json({ matches, marks, note: result.note }, { headers: noStore });
  } catch (e) {
    const message = e instanceof Error ? e.message : "The search failed.";
    console.warn(`Hunt ${site}: ${message}`);
    return NextResponse.json({ error: message }, { status: 502, headers: noStore });
  }
}
