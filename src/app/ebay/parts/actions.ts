"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { requireUser } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cleanPartNumbers } from "@/lib/hot-parts";
import { normalizePart } from "@/lib/forum-feed";

/** Most hot parts one login can have. */
const MAX_PARTS = 200;
const NEEDS_0013 = "Couldn't save the brand. Run migration 0013 in Supabase, then try again.";

export type PartResult = { ok: boolean; message: string } | null;

/** Trimmed text from a form field, or null when empty. */
function field(form: FormData, name: string, max: number): string | null {
  return String(form.get(name) ?? "").replace(/\s+/g, " ").trim().slice(0, max) || null;
}

/** Adds one or more part numbers (separated by commas or new lines). Ones already on the list are skipped. */
export async function addHotParts(_prev: PartResult, form: FormData): Promise<PartResult> {
  await requireUser("ebay");
  const parts = cleanPartNumbers(String(form.get("parts") ?? "").slice(0, 4000));
  if (parts.length === 0) return { ok: false, message: "Type a part number (at least 3 letters or digits)." };
  const brand = field(form, "brand", 60);
  const note = field(form, "note", 200);

  const supabase = await createSupabaseServerClient();
  const { data: have } = await supabase.from("ebay_part_numbers").select("normalized");
  const known = new Set((have ?? []).map((r) => r.normalized as string));
  const fresh = parts.filter((p) => !known.has(normalizePart(p)));
  if (fresh.length === 0) return { ok: false, message: parts.length === 1 ? `${parts[0]} is already on the list.` : "Those are already on the list." };
  if (known.size + fresh.length > MAX_PARTS) return { ok: false, message: `The list can hold up to ${MAX_PARTS} part numbers.` };

  const { error } = await supabase
    .from("ebay_part_numbers")
    .insert(fresh.map((part_number) => ({ part_number, note, ...(brand ? { brand } : {}) })));
  if (error) return { ok: false, message: brand ? NEEDS_0013 : "Couldn't save the part number. Try again." };
  refresh();
  return { ok: true, message: fresh.length === 1 ? `Added ${fresh[0]}.` : `Added ${fresh.length} part numbers.` };
}

/** Changes one hot part's number, brand and note. */
export async function updateHotPart(_prev: PartResult, form: FormData): Promise<PartResult> {
  await requireUser("ebay");
  const id = String(form.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, message: "That part number is gone. Reload the page." };
  const [part_number] = cleanPartNumbers(String(form.get("part_number") ?? "").replace(/[,;\n]/g, " "));
  if (!part_number) return { ok: false, message: "Type a part number (at least 3 letters or digits)." };
  const brand = field(form, "brand", 60);
  const note = field(form, "note", 200);

  const supabase = await createSupabaseServerClient();
  const { data: same } = await supabase
    .from("ebay_part_numbers")
    .select("id")
    .eq("normalized", normalizePart(part_number))
    .neq("id", id)
    .limit(1);
  if (same && same.length > 0) return { ok: false, message: `${part_number} is already on the list.` };

  // Only send brand when the column exists or a brand was typed, so editing works before migration 0013.
  const hadBrand = form.get("had_brand") === "1";
  const { error } = await supabase
    .from("ebay_part_numbers")
    .update({ part_number, note, ...(brand || hadBrand ? { brand } : {}) })
    .eq("id", id);
  if (error) return { ok: false, message: brand ? NEEDS_0013 : "Couldn't save. Try again." };
  refresh();
  return { ok: true, message: "Saved." };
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

/** Hides (pauses) or shows one part. A hidden part stays on the list but finds no listings and tags no new ones. */
export async function setHotPartHidden(form: FormData) {
  await requireUser("ebay");
  const id = String(form.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  const supabase = await createSupabaseServerClient();
  await supabase.from("ebay_part_numbers").update({ enabled: form.get("hide") !== "1" }).eq("id", id);
  refresh();
}

/** Name of the cookie that remembers whether the add box and part list are folded away. */
const COLLAPSED_COOKIE = "hot_parts_collapsed";

/** True when the Hot parts list is folded away (read on the page). */
export async function hotPartsCollapsed(): Promise<boolean> {
  return (await cookies()).get(COLLAPSED_COOKIE)?.value === "1";
}

/** Folds the add box and part list away, or opens them again. Setting the cookie re-renders the page. */
export async function setHotPartsCollapsed(form: FormData) {
  await requireUser("ebay");
  const store = await cookies();
  if (form.get("collapse") === "1") {
    store.set(COLLAPSED_COOKIE, "1", { path: "/ebay/parts", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: true, secure: true });
  } else {
    store.delete({ name: COLLAPSED_COOKIE, path: "/ebay/parts" });
  }
}

/** Hearts (favorites) or un-hearts one part. Needs migration 0014. */
export async function setHotPartFavorite(form: FormData) {
  await requireUser("ebay");
  const id = String(form.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  const supabase = await createSupabaseServerClient();
  await supabase.from("ebay_part_numbers").update({ favorite: form.get("favorite") === "1" }).eq("id", id);
  refresh();
}
