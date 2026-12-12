import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { EbayShell } from "@/components/ebay-shell";
import { TimeAgo } from "@/components/time-ago";
import { ui } from "@/components/ui";

export const metadata: Metadata = { title: "eBay listings" };

type Listing = {
  item_id: string;
  search_name: string | null;
  title: string;
  price: number | null;
  shipping: number | null;
  currency: string | null;
  buying_options: string[];
  condition: string | null;
  url: string;
  image_url: string | null;
  seller: string | null;
  seller_feedback: number | null;
  first_seen: string;
  matched_rules: string[];
  emailed_at: string | null;
};

function money(value: number | null, currency: string | null) {
  if (value == null) return null;
  return new Intl.NumberFormat("en-US", { style: "currency", currency: currency || "USD" }).format(value);
}

function kind(options: string[]) {
  const words = [
    options.includes("AUCTION") && "Auction",
    options.includes("FIXED_PRICE") && "Buy It Now",
    options.includes("BEST_OFFER") && "Best Offer",
  ].filter(Boolean);
  return words.join(" · ") || "Listing";
}

function ListingCard({ l }: { l: Listing }) {
  const price = money(l.price, l.currency);
  const ship = l.shipping == null ? null : l.shipping === 0 ? "Free shipping" : `+${money(l.shipping, l.currency)} shipping`;
  return (
    <li className={`${ui.card} flex gap-3 p-3`}>
      {l.image_url ? (
        // eBay's own picture of the item; small and lazy-loaded.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={l.image_url} alt="" loading="lazy" className="size-20 flex-none rounded-[10px] bg-surface-2 object-cover" />
      ) : (
        <div className="size-20 flex-none rounded-[10px] bg-surface-2" />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <a href={l.url} target="_blank" rel="noopener noreferrer" className="line-clamp-2 text-[15px] font-semibold text-fg no-underline">
          {l.title}
        </a>
        <p className="text-[14px]">
          {price && <span className="font-black tabular-nums">{price}</span>}
          {ship && <span className="text-muted"> {ship}</span>}
        </p>
        <p className="text-[13px] text-muted">
          {[kind(l.buying_options), l.condition, l.seller && `${l.seller}${l.seller_feedback != null ? ` (${l.seller_feedback}%)` : ""}`]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <p className="text-[13px] text-muted">
          {l.search_name ?? "Search"} · <TimeAgo iso={l.first_seen} />
        </p>
        {l.matched_rules.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {l.matched_rules.map((r) => (
              <span key={r} className="rounded-full bg-ok-bg px-2.5 py-0.5 text-[12px] font-bold text-ok">
                {r}
              </span>
            ))}
            {l.emailed_at && <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[12px] font-bold text-muted">Emailed</span>}
          </div>
        )}
        <div className="pt-1">
          <a href={l.url} target="_blank" rel="noopener noreferrer" className={`${ui.secondary} w-fit`}>
            Open on eBay
          </a>
        </div>
      </div>
    </li>
  );
}

async function ListingList({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser("ebay");
  const { show } = await searchParams;
  const matchedOnly = show === "matched";

  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from("ebay_listings")
    .select(
      "item_id, search_name, title, price, shipping, currency, buying_options, condition, url, image_url, seller, seller_feedback, first_seen, matched_rules, emailed_at",
    )
    .eq("baseline", false)
    .order("first_seen", { ascending: false })
    .limit(150);
  if (matchedOnly) query = query.neq("matched_rules", "{}");
  const { data, error } = await query.returns<Listing[]>();
  const rows = data ?? [];

  const filter = (label: string, href: string, on: boolean) => (
    <Link
      href={href}
      aria-current={on ? "page" : undefined}
      className={`flex min-h-11 items-center rounded-full border px-4 text-[14px] font-semibold no-underline ${
        on ? "border-accent bg-accent text-on-accent" : "border-line bg-surface text-fg"
      }`}
    >
      {label}
    </Link>
  );

  return (
    <>
      <div className="flex gap-2">
        {filter("All new", "/ebay", !matchedOnly)}
        {filter("Matched a rule", "/ebay?show=matched", matchedOnly)}
      </div>
      {error ? (
        <p className={ui.alert}>Couldn&apos;t load listings. If this is a new setup, run migration 0009 in Supabase.</p>
      ) : rows.length === 0 ? (
        <p className={`${ui.card} p-6 text-center text-[14px] text-muted`}>
          {matchedOnly
            ? "No listings have matched a rule yet."
            : "No listings yet. They show up here once the watcher is running and finds new items."}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((l) => (
            <ListingCard key={l.item_id} l={l} />
          ))}
        </ul>
      )}
    </>
  );
}

export default function EbayPage({ searchParams }: PageProps<"/ebay">) {
  return (
    <EbayShell active="listings">
      <p className="text-[14px] text-muted">New listings from your saved searches, newest first. Tap one to open it on eBay.</p>
      <Suspense fallback={<p className="text-[14px] text-muted">Loading listings…</p>}>
        <ListingList searchParams={searchParams} />
      </Suspense>
    </EbayShell>
  );
}
