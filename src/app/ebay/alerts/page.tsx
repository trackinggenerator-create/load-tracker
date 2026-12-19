import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { refreshAlertInbox, type InboxStatus } from "@/lib/alert-inbox";
import { AlertListingCard, alertKey, type AlertRow } from "@/components/alert-listing-card";
import { ignoredKeys, loadMarks } from "@/lib/listing-marks";
import { EbayShell } from "@/components/ebay-shell";
import { TimeAgo } from "@/components/time-ago";
import { CheckNowButton } from "@/components/check-now-button";
import { ui } from "@/components/ui";
import { HiddenNote } from "@/components/hidden-note";
import { applyIgnoreWords } from "@/lib/ignore-words";
import { compareListings, listingSort, searchWords, tabHref, wordFilter } from "@/lib/listing-search";
import { SearchBox } from "@/components/search-box";
import { SortLinks } from "@/components/sort-links";
import { checkAlertsNow } from "./actions";

export const metadata: Metadata = { title: "Alert listings" };
/** A check can read up to 150 alert emails from Gmail. */
export const maxDuration = 60;

function Setup() {
  return (
    <div className={`${ui.card} flex flex-col gap-2 p-4 text-[14px]`}>
      <p className="font-bold">The alerts inbox isn&apos;t connected yet</p>
      <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-muted">
        <li>
          On GovDeals, Craigslist and eBay, save the searches you want and turn on email alerts. Send them to the watcher&apos;s Gmail
          address.
        </li>
        <li>Create a Gmail App Password for that address (Google Account &gt; Security &gt; 2-Step Verification &gt; App passwords).</li>
        <li>
          Add <code>ALERTS_GMAIL_USER</code> and <code>ALERTS_GMAIL_APP_PASSWORD</code> to <code>.env.local</code> and to Vercel
          (Settings &gt; Environment Variables), then redeploy.
        </li>
      </ol>
    </div>
  );
}

type MlCheck = { checked_at: string; ok: boolean; error: string | null; new_listings: number } | null;

/** When Mercado Libre was last searched, once the scheduled check has searched it. */
function MercadoLibreStatus({ check }: { check: MlCheck }) {
  if (!check) return null;
  return check.ok ? (
    <p className="text-[13px] text-muted">
      Mercado Libre: searched <TimeAgo iso={check.checked_at} />
      {check.new_listings > 0 ? ` · ${check.new_listings} new` : ""} (about once an hour)
    </p>
  ) : (
    <p className={ui.alert}>Couldn&apos;t search Mercado Libre on the last check: {check.error ?? "unknown error"}.</p>
  );
}

function Status({ inbox }: { inbox: InboxStatus }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-[13px] text-muted">
          Alerts inbox: {inbox.checked_at ? <>checked <TimeAgo iso={inbox.checked_at} /></> : "not checked yet"}
          {inbox.ok && inbox.new_listings > 0 ? ` · ${inbox.new_listings} new` : ""}
        </p>
        <form action={checkAlertsNow}>
          <CheckNowButton />
        </form>
      </div>
      {!inbox.ok && inbox.error && (
        <p className={ui.alert}>Couldn&apos;t read the alerts inbox on the last check: {inbox.error}. The listings below are from earlier checks.</p>
      )}
      {inbox.ok && inbox.unreadable > 0 && (
        <p className="text-[13px] text-muted">
          {inbox.unreadable} email{inbox.unreadable === 1 ? "" : "s"} from GovDeals, Craigslist or eBay on the last check had no listing
          links that could be read (account or marketing emails, or a new alert layout).
        </p>
      )}
    </div>
  );
}

async function AlertList({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser("ebay");
  const inbox = await refreshAlertInbox();
  const { show, hidden, q, sort: sortParam } = await searchParams;
  const view =
    show === "govdeals" || show === "craigslist" || show === "ebay" || show === "mercadolibre" || show === "parts" ? show : "all";
  const showHidden = hidden === "1";
  const words = searchWords(q);
  const searchText = words.join(" ");
  const showParam = view === "all" ? null : view;
  const sort = listingSort(sortParam);

  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from("alert_listings")
    .select("source, item_id, title, url, price, location, alert_name, emailed_at, first_seen, matched_parts");
  query = (sort === "price" ? query.order("price", { ascending: false, nullsFirst: false }) : query)
    .order("emailed_at", { ascending: false, nullsFirst: false })
    .limit(400);
  if (view === "govdeals" || view === "craigslist" || view === "ebay" || view === "mercadolibre") query = query.eq("source", view);
  if (view === "parts") query = query.neq("matched_parts", "{}");
  for (const w of words) query = query.or(wordFilter(w, ["title", "location"]));
  const [{ data, error }, { data: ignore }, ignoredListings, { data: ml }] = await Promise.all([
    query.returns<AlertRow[]>(),
    supabase.from("ignore_words").select("word"),
    ignoredKeys(supabase),
    // Missing until migration 0020 is run; then there's simply no Mercado Libre line.
    supabase.from("mercadolibre_checks").select("checked_at, ok, error, new_listings").maybeSingle<NonNullable<MlCheck>>(),
  ]);
  // Listings ignored one by one (the eye button) are left out; they're on the Ignored tab.
  const kept = (data ?? []).filter((r) => !ignoredListings.has(alertKey(r)));
  const split = applyIgnoreWords(kept, (ignore ?? []).map((r) => r.word as string));
  const order = compareListings<(typeof split.shown)[number]>(sort, (r) => r.emailed_at);
  const rows = (showHidden ? [...split.shown, ...split.hidden].sort(order) : split.shown).slice(0, 150);
  const marks = await loadMarks(supabase, rows.map(alertKey));
  const href = (p: { show?: string | null; hidden?: boolean; q?: string; sort?: string }) =>
    tabHref("/ebay/alerts", {
      show: p.show,
      q: p.q ?? searchText,
      sort: (p.sort ?? sort) === "price" ? "price" : null,
      hidden: p.hidden ? "1" : null,
    });
  const toggle = href({ show: showParam, hidden: !showHidden });

  const filter = (label: string, href: string, on: boolean) => (
    <Link
      href={href}
      aria-current={on ? "page" : undefined}
      className={`flex min-h-11 flex-none items-center rounded-full border px-4 text-[14px] font-semibold no-underline ${
        on ? "border-accent bg-accent text-on-accent" : "border-line bg-surface text-fg"
      }`}
    >
      {label}
    </Link>
  );

  return (
    <>
      {inbox.configured ? <Status inbox={inbox} /> : <Setup />}
      <MercadoLibreStatus check={ml ?? null} />
      <SearchBox
        path="/ebay/alerts"
        q={searchText}
        keep={{ show: showParam, sort: sort === "price" ? "price" : null, hidden: showHidden ? "1" : null }}
        clearHref={href({ show: showParam, hidden: showHidden, q: "" })}
        placeholder="Search titles and cities"
      />
      <div className="flex flex-wrap gap-2">
        {filter("All", href({ hidden: showHidden }), view === "all")}
        {filter("GovDeals", href({ show: "govdeals", hidden: showHidden }), view === "govdeals")}
        {filter("Craigslist", href({ show: "craigslist", hidden: showHidden }), view === "craigslist")}
        {filter("eBay", href({ show: "ebay", hidden: showHidden }), view === "ebay")}
        {filter("Mercado Libre", href({ show: "mercadolibre", hidden: showHidden }), view === "mercadolibre")}
        {filter("Part numbers", href({ show: "parts", hidden: showHidden }), view === "parts")}
      </div>
      <SortLinks
        sort={sort}
        newestHref={href({ show: showParam, hidden: showHidden, sort: "new" })}
        priceHref={href({ show: showParam, hidden: showHidden, sort: "price" })}
      />
      {words.length > 0 && !error && (
        <p className="text-[13px] text-muted">
          {rows.length === 150 ? "150+" : rows.length} {rows.length === 1 ? "listing matches" : "listings match"} &ldquo;{searchText}&rdquo;
        </p>
      )}
      <HiddenNote count={split.hidden.length} showing={showHidden} href={toggle} />
      {error ? (
        <p className={ui.alert}>Couldn&apos;t load alert listings. If this is a new setup, run migration 0011 in Supabase.</p>
      ) : rows.length === 0 ? (
        <p className={`${ui.card} p-6 text-center text-[14px] text-muted`}>
          {words.length > 0
            ? "No listings match your search."
            : view === "parts"
            ? "No alert listings mention a watched part number yet."
            : split.hidden.length > 0
              ? "Every listing here was hidden by your ignore words."
              : "No alert listings yet."}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((l) => (
            <AlertListingCard key={`${l.source}:${l.item_id}`} l={l} ignored={l.ignored} mark={marks.get(alertKey(l))} />
          ))}
        </ul>
      )}
    </>
  );
}

export default function AlertsPage({ searchParams }: PageProps<"/ebay/alerts">) {
  return (
    <EbayShell active="alerts">
      <p className="text-[14px] text-muted">
        Listings from the GovDeals, Craigslist and eBay alert emails sent to the watcher&apos;s Gmail, and from Mercado Libre México,
        newest first. The inbox is read when you open this page, at most every 15 minutes; Mercado Libre is searched for your hot parts
        about once an hour.
      </p>
      <Suspense fallback={<p className="text-[14px] text-muted">Reading the alerts inbox…</p>}>
        <AlertList searchParams={searchParams} />
      </Suspense>
    </EbayShell>
  );
}
