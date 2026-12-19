import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { matchParts, normalizePart } from "@/lib/forum-feed";
import { mercadoLibreConfigured, mlCreatedDates, searchMercadoLibre, type MlItem } from "@/lib/mercadolibre-api";

/**
 * Mercado Libre México on the Alerts tab. It sends no alert emails, so the scheduled check (every 10 minutes,
 * /api/alerts/check) searches it through the official API for every enabled hot part, at most once an hour,
 * and saves new listings created in the last few days as alert listings (source "mercadolibre").
 * Runs only with the secret-key client, for one eBay account at a time; every query is limited to its id.
 */

const EVERY_MS = 55 * 60_000;
/** Listings created longer ago than this aren't added: the first search would otherwise bring in old stock. */
const NEW_DAYS = 7;
/** A part this specific is trusted when Mercado Libre finds it in a listing's details rather than its title. */
const SPECIFIC = 8;
/** Searches stop starting after this long, so the check ends inside the 60-second limit. */
const BUDGET_MS = 35_000;

type Part = { part_number: string; normalized: string };

function plain(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).slice(0, 300);
}

/** Searches Mercado Libre for one eBay account and saves new listings, unless it was searched within the hour. */
export async function checkMercadoLibre(db: SupabaseClient, ownerId: string): Promise<{ new_listings: number; error: string | null }> {
  if (!mercadoLibreConfigured()) return { new_listings: 0, error: null };
  const { data: last } = await db.from("mercadolibre_checks").select("checked_at").eq("owner_id", ownerId).maybeSingle();
  if (last && Date.now() - new Date(last.checked_at).getTime() < EVERY_MS) return { new_listings: 0, error: null };

  const started = Date.now();
  const checked_at = new Date(started).toISOString();
  // Claim this check first, so two scheduled runs at once don't both search.
  const { error: claimError } = await db.from("mercadolibre_checks").upsert({ owner_id: ownerId, checked_at }, { onConflict: "owner_id" });
  if (claimError) return { new_listings: 0, error: `Run migration 0020 in Supabase first (${claimError.message})`.slice(0, 300) };

  try {
    const { data } = await db.from("ebay_part_numbers").select("part_number, normalized").eq("owner_id", ownerId).eq("enabled", true);
    const parts = ((data ?? []) as Part[]).filter((p) => normalizePart(p.part_number).length >= 3);

    // Search each part; keep listings whose title names a part (or a long part found in the details).
    const found = new Map<string, { item: MlItem; parts: Set<string>; searched: string }>();
    let failed = 0;
    let lastError = "";
    let next = 0;
    const worker = async () => {
      while (next < parts.length && Date.now() - started < BUDGET_MS) {
        const part = parts[next++];
        try {
          for (const item of await searchMercadoLibre(part.part_number)) {
            let hits = matchParts(item.title, parts);
            if (hits.length === 0 && part.normalized.length >= SPECIFIC) hits = [part.part_number];
            if (hits.length === 0) continue;
            const had = found.get(item.id) ?? { item, parts: new Set<string>(), searched: part.part_number };
            hits.forEach((h) => had.parts.add(h));
            found.set(item.id, had);
          }
        } catch (e) {
          failed++;
          lastError = plain(e);
          if (/didn't accept|refused|limit was reached/.test(lastError)) throw e;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, parts.length) }, worker));
    if (parts.length > 0 && failed === parts.length) throw new Error(lastError || "Mercado Libre couldn't be searched");

    // Only listings not saved before, then only those created recently.
    const ids = [...found.keys()];
    const known = new Set<string>();
    for (let i = 0; i < ids.length; i += 200) {
      const { data: rows } = await db
        .from("alert_listings")
        .select("item_id")
        .eq("owner_id", ownerId)
        .eq("source", "mercadolibre")
        .in("item_id", ids.slice(i, i + 200));
      for (const r of rows ?? []) known.add(r.item_id as string);
    }
    const fresh = ids.filter((id) => !known.has(id));
    const dates = await mlCreatedDates(fresh);
    const cutoff = Date.now() - NEW_DAYS * 86_400_000;
    const rows = fresh.flatMap((id) => {
      const listed = dates.get(id);
      if (!listed || new Date(listed).getTime() < cutoff) return [];
      const { item, parts: hit, searched } = found.get(id)!;
      return [
        {
          owner_id: ownerId,
          source: "mercadolibre",
          item_id: id,
          title: item.title,
          url: item.url,
          // Prices are in pesos and the price column is dollars, so the peso price is shown with the search.
          price: null,
          location: item.location?.slice(0, 80) ?? null,
          alert_name: [item.priceText, `Mercado Libre search “${searched}”`].filter(Boolean).join(" · ").slice(0, 200),
          emailed_at: listed,
          matched_parts: [...hit],
        },
      ];
    });
    if (rows.length > 0) {
      const { error } = await db.from("alert_listings").upsert(rows, { onConflict: "owner_id,source,item_id", ignoreDuplicates: true });
      if (error) throw new Error(`Couldn't save listings: ${error.message}`);
    }
    const note = failed ? `${failed} of ${parts.length} part searches failed (${lastError})`.slice(0, 300) : null;
    await db
      .from("mercadolibre_checks")
      .upsert({ owner_id: ownerId, checked_at, ok: !note, error: note, new_listings: rows.length }, { onConflict: "owner_id" });
    return { new_listings: rows.length, error: note };
  } catch (e) {
    const error = plain(e);
    await db.from("mercadolibre_checks").upsert({ owner_id: ownerId, checked_at, ok: false, error, new_listings: 0 }, { onConflict: "owner_id" });
    return { new_listings: 0, error };
  }
}
