"use server";

import { requireUser } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { markKeyPattern, type MarkItem } from "@/lib/listing-marks";

export type MarkChange = "open" | "save" | "unsave" | "ignore" | "unignore";

const columns: Record<MarkChange, { opened_at?: string; saved_at?: string | null; ignored_at?: string | null }> = {
  open: {},
  save: {},
  unsave: { saved_at: null },
  ignore: {},
  unignore: { ignored_at: null },
};

/**
 * Records that a listing was opened, saved (heart) or ignored, or undoes a save or ignore. The cards update
 * on their own, so the page isn't reloaded. Returns false if it couldn't be saved (e.g. migration 0017 not run).
 */
export async function markListing(item: MarkItem, change: MarkChange): Promise<boolean> {
  await requireUser("ebay");
  if (!(change in columns)) return false;
  const key = String(item?.key ?? "");
  const url = String(item?.url ?? "");
  if (!markKeyPattern.test(key) || key.length > 160 || !/^https:\/\//.test(url) || url.length > 500) return false;
  const price = typeof item.price === "number" && Number.isFinite(item.price) && item.price >= 0 ? item.price : null;

  const now = new Date().toISOString();
  const set = { ...columns[change] };
  if (change === "open") set.opened_at = now;
  if (change === "save") set.saved_at = now;
  if (change === "ignore") set.ignored_at = now;

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("listing_marks").upsert(
    {
      key,
      site: String(item.site ?? "").slice(0, 40),
      title: String(item.title ?? "").slice(0, 300) || "Listing",
      url,
      price,
      location: item.location ? String(item.location).slice(0, 80) : null,
      updated_at: now,
      ...set,
    },
    { onConflict: "owner_id,key" },
  );
  return !error;
}
