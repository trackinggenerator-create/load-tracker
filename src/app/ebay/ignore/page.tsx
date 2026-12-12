import { Suspense } from "react";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { recommendedIgnoreWords } from "@/lib/ignore-words";
import { EbayShell } from "@/components/ebay-shell";
import { IgnoreWordForm } from "@/components/ignore-word-form";
import { ui } from "@/components/ui";
import { addSuggestedWords, removeIgnoreWord } from "./actions";

export const metadata: Metadata = { title: "Ignore words" };

async function WordList() {
  await requireUser("ebay");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("ignore_words").select("word").order("word");
  if (error) return <p className={ui.alert}>Couldn&apos;t load ignore words. If this is a new setup, run migration 0012 in Supabase.</p>;
  const words = (data ?? []).map((r) => r.word as string);
  const have = new Set(words);
  const missing = recommendedIgnoreWords.filter((w) => !have.has(w));

  return (
    <>
      <section className={`${ui.card} flex flex-col gap-3 p-4`}>
        <h2 className="text-[15px] font-black">
          Your list <span className="font-semibold text-muted">({words.length})</span>
        </h2>
        {words.length === 0 ? (
          <p className="text-[14px] text-muted">No ignore words yet. Nothing is hidden.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {words.map((w) => (
              <li key={w}>
                <form action={removeIgnoreWord} className="flex min-h-11 items-center gap-1 rounded-full border border-line bg-surface-2 pl-3.5">
                  <span className="text-[14px] font-semibold">{w}</span>
                  <input type="hidden" name="word" value={w} />
                  <button
                    type="submit"
                    aria-label={`Remove ${w}`}
                    className="flex size-11 items-center justify-center rounded-full text-[18px] leading-none text-muted hover:text-fg"
                  >
                    ×
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      {missing.length > 0 && (
        <section className={`${ui.card} flex flex-col gap-3 p-4`}>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[15px] font-black">Suggestions</h2>
            <form action={addSuggestedWords}>
              <input type="hidden" name="words" value={missing.join(",")} />
              <button type="submit" className={ui.secondary}>
                Add all
              </button>
            </form>
          </div>
          <ul className="flex flex-wrap gap-2">
            {missing.map((w) => (
              <li key={w}>
                <form action={addSuggestedWords}>
                  <input type="hidden" name="words" value={w} />
                  <button type="submit" className="min-h-11 rounded-full border border-dashed border-line px-3.5 text-[14px] font-semibold text-muted hover:text-fg">
                    + {w}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export default function IgnorePage() {
  return (
    <EbayShell active="ignore">
      <p className="text-[14px] text-muted">
        Listings whose title contains one of these words are hidden on the Alerts and Forums tabs. A listing that matches a watched
        part number is always shown, and each tab has a link to see what was hidden.
      </p>
      <IgnoreWordForm />
      <Suspense fallback={<p className="text-[14px] text-muted">Loading ignore words…</p>}>
        <WordList />
      </Suspense>
    </EbayShell>
  );
}
