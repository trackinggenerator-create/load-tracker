"use server";

import { refresh } from "next/cache";
import { requireUser } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cleanIgnoreWords } from "@/lib/ignore-words";

/** Most ignore words one login can have. */
const MAX_WORDS = 300;

export type IgnoreResult = { ok: boolean; message: string } | null;

/** Adds one or more words (separated by commas or new lines). Words already in the list are skipped. */
export async function addIgnoreWords(_prev: IgnoreResult, form: FormData): Promise<IgnoreResult> {
  await requireUser("ebay");
  const words = cleanIgnoreWords(String(form.get("words") ?? "").slice(0, 4000));
  if (words.length === 0) return { ok: false, message: "Type a word or phrase (2 to 40 characters)." };

  const supabase = await createSupabaseServerClient();
  const { count } = await supabase.from("ignore_words").select("word", { count: "exact", head: true });
  if ((count ?? 0) + words.length > MAX_WORDS) return { ok: false, message: `The list can hold up to ${MAX_WORDS} words.` };

  const { error } = await supabase
    .from("ignore_words")
    .upsert(words.map((word) => ({ word })), { onConflict: "owner_id,word", ignoreDuplicates: true });
  if (error) return { ok: false, message: "Couldn't save. If this is a new setup, run migration 0012 in Supabase." };
  refresh();
  return { ok: true, message: words.length === 1 ? `Added "${words[0]}".` : `Added ${words.length} words.` };
}

/** For the suggestion buttons: adds the word(s) in the form, no message back. */
export async function addSuggestedWords(form: FormData) {
  await addIgnoreWords(null, form);
}

/** Removes one word from the list. */
export async function removeIgnoreWord(form: FormData) {
  await requireUser("ebay");
  const word = String(form.get("word") ?? "").slice(0, 40);
  const supabase = await createSupabaseServerClient();
  await supabase.from("ignore_words").delete().eq("word", word);
  refresh();
}
