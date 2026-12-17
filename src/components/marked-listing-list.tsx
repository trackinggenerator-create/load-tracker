import { requireUser } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { loadMarkedListings, type MarkedListing } from "@/lib/listing-marks";
import { MarkableCard } from "./markable-card";
import { TimeAgo } from "./time-ago";
import { ui } from "./ui";

function MarkedCard({ l, which }: { l: MarkedListing; which: "saved" | "ignored" }) {
  const price = l.price == null ? null : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(l.price));
  const when = which === "saved" ? l.saved_at : l.ignored_at;
  return (
    <MarkableCard
      item={{ key: l.key, site: l.site, title: l.title, url: l.url, price: l.price == null ? null : Number(l.price), location: l.location }}
      mark={{ opened: !!l.opened_at, saved: !!l.saved_at, ignored: !!l.ignored_at }}
      removeWhen={which === "saved" ? "unsaved" : "unignored"}
      title={
        <a
          href={l.url}
          target="_blank"
          rel="noopener noreferrer"
          className="line-clamp-2 text-[15px] font-semibold text-fg no-underline group-data-[opened=true]:text-muted"
        >
          {l.title}
        </a>
      }
    >
      <div className="flex flex-wrap items-center gap-1.5 text-[14px]">
        {l.site && <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[12px] font-bold text-muted">{l.site}</span>}
        {price && <span className="font-black tabular-nums">{price}</span>}
        {l.location && <span className="text-muted">{l.location}</span>}
      </div>
      {when && (
        <p className="text-[13px] text-muted">
          {which === "saved" ? "Saved" : "Ignored"} <TimeAgo iso={when} />
        </p>
      )}
      <div className="pt-1">
        <a href={l.url} target="_blank" rel="noopener noreferrer" className={`${ui.secondary} w-fit`}>
          Open on {l.site || "the site"}
        </a>
      </div>
    </MarkableCard>
  );
}

/** The Saved or Ignored tab's list: listings marked with the heart or the eye, newest first. */
export async function MarkedListingList({ which }: { which: "saved" | "ignored" }) {
  await requireUser("ebay");
  const supabase = await createSupabaseServerClient();
  const rows = await loadMarkedListings(supabase, which);
  if (rows === null) return <p className={ui.alert}>Couldn&apos;t load these listings. If this is a new setup, run migration 0017 in Supabase.</p>;
  if (rows.length === 0) {
    return (
      <p className={`${ui.card} p-6 text-center text-[14px] text-muted`}>
        {which === "saved"
          ? "Nothing saved yet. Tap the heart on a listing to keep it here."
          : "Nothing ignored yet. Tap the eye on a listing to hide it from the other tabs."}
      </p>
    );
  }
  return (
    <>
      <p className="text-[13px] text-muted">
        {rows.length === 500 ? "500+" : rows.length} {rows.length === 1 ? "listing" : "listings"}
      </p>
      <ul className="flex flex-col gap-3">
        {rows.map((l) => (
          <MarkedCard key={l.key} l={l} which={which} />
        ))}
      </ul>
    </>
  );
}
