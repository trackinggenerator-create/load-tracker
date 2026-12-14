"use server";

import { refresh } from "next/cache";
import { requireUser } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cleanPartNumbers } from "@/lib/hot-parts";

/** Most hot parts one login can have. */
const MAX_PARTS = 200;

export type PartResult = { ok: boolean; message: string } | null;

/** Adds one or more part numbers (separated by commas or new lines). Ones already on the list are skipped. */
export async function addHotParts(_prev: PartResult, form: FormData): Promise<PartResult> {
  await requireUser("ebay");
  const parts = cleanPartNumbers(String(form.get("parts") ?? "").slice(0, 4000));
  if (parts.length === 0) return { ok: false, message: "Type a part number (at least 3 letters or digits)." };
  const note = String(form.get("note") ?? "").trim().slice(0, 200) || null;

  const supabase = await createSupabaseServerClient();
  const { data: have } = await supabase.from("ebay_part_numbers").select("normalized");
  const known = new Set((have ?? []).map((r) => r.normalized as string));
  const fresh = parts.filter((p) => !known.has(p.toUpperCase().replace(/[^A-Z0-9]/g, "")));
  if (fresh.length === 0) return { ok: false, message: parts.length === 1 ? `${parts[0]} is already on the list.` : "Those are already on the list." };
  if (known.size + fresh.length > MAX_PARTS) return { ok: false, message: `The list can hold up to ${MAX_PARTS} part numbers.` };

  const { error } = await supabase.from("ebay_part_numbers").insert(fresh.map((part_number) => ({ part_number, note })));
  if (error) return { ok: false, message: "Couldn't save the part number. Try again." };
  refresh();
  return { ok: true, message: fresh.length === 1 ? `Added ${fresh[0]}.` : `Added ${fresh.length} part numbers.` };
}

/** Removes one part number from the list. Listings it found stay where they are. */
export async function removeHotPart(form: FormData) {
  await requireUser("ebay");
  const id = String(form.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  const supabase = await createSupabaseServerClient();
  await supabase.from("ebay_part_numbers").delete().eq("id", id);
  refresh();
}
