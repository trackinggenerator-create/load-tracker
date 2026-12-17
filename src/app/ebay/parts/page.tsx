import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { findHotMatches, type HotMatch, type HotPart } from "@/lib/hot-parts";
import { compareListings, listingSort, tabHref } from "@/lib/listing-search";
import { EbayShell } from "@/components/ebay-shell";
import { HotPartForm } from "@/components/hot-part-form";
import { SortLinks } from "@/components/sort-links";
import { SortSelect } from "@/components/sort-select";
import { TimeAgo } from "@/components/time-ago";
import { ui } from "@/components/ui";
import { CopyButton } from "@/components/copy-button";
import { HotPartRow } from "@/components/hot-part-row";
import { MarkableCard } from "@/components/markable-card";
import { ignoredKeys, loadMarks, noMark, type Mark } from "@/lib/listing-marks";
import { hotPartsCollapsed, setHotPartsCollapsed } from "./actions";

/**
 * Order of the part list: ?order=az (part number A–Z), ?order=brand (brand A–Z, no brand last),
 * ?order=listings (most listings first), else newest added first.
 */
type PartOrder = "new" | "az" | "brand" | "listings";
const partOrders: PartOrder[] = ["new", "listings", "az", "brand"];
const byText = new Intl.Collator("en", { numeric: true, sensitivity: "base" }).compare;

function orderParts(parts: HotPart[], order: PartOrder, count: (p: HotPart) => number): HotPart[] {
  // The list arrives newest first, and sort() is stable, so ties keep that order.
  if (order === "listings") return [...parts].sort((a, b) => count(b) - count(a));
  if (order === "az") return [...parts].sort((a, b) => byText(a.part_number, b.part_number));
  if (order === "brand") {
    return [...parts].sort((a, b) => {
      if (!a.brand !== !b.brand) return a.brand ? -1 : 1;
      return byText(a.brand ?? "", b.brand ?? "") || byText(a.part_number, b.part_number);
    });
  }
  return parts;
}

/** Chevron button that folds the add box and part list away, or opens them. */
function CollapseButton({ collapsed }: { collapsed: boolean }) {
  return (
    <form action={setHotPartsCollapsed}>
      <input type="hidden" name="collapse" value={collapsed ? "" : "1"} />
      <button
        type="submit"
        aria-label={collapsed ? "Show the part list" : "Collapse the part list"}
        aria-expanded={!collapsed}
        title={collapsed ? "Show the part list" : "Collapse the part list"}
        className="flex size-11 flex-none items-center justify-center rounded-full border border-line text-muted hover:text-fg"
      >
        <svg viewBox="0 0 24 24" className={`size-5 transition-transform ${collapsed ? "" : "rotate-180"}`} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
    </form>
  );
}

/** The intro and add box; folded away with the part list. */
async function PartsTop() {
  if (await hotPartsCollapsed()) return null;
  return (
    <>
      <p className="text-[14px] text-muted">
        Part numbers you&apos;re hunting. This tab finds every listing that mentions one, from eBay, the alert emails and the
        forums, including ones found before you added it. Ignore words never hide these.
      </p>
      <HotPartForm />
    </>
  );
}

export const metadata: Metadata = { title: "Hot parts" };

function MatchCard({ m, mark }: { m: HotMatch; mark: Mark }) {
  const price = m.price == null ? null : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(m.price);
  return (
    <MarkableCard
      item={{ key: m.key, site: m.site, title: m.title, url: m.url, price: m.price, location: m.location }}
      mark={mark}
      title={
        <a
          href={m.url}
          target="_blank"
          rel="noopener noreferrer"
          className="line-clamp-2 text-[15px] font-semibold text-fg no-underline group-data-[opened=true]:text-muted"
        >
          {m.title}
        </a>
      }
    >
      <div className="flex flex-wrap items-center gap-1.5 text-[14px]">
        <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[12px] font-bold text-muted">{m.site}</span>
        {price && <span className="font-black tabular-nums">{price}</span>}
      </div>
      <p className="text-[13px] text-muted">
        {m.location}
        {m.location && m.date ? " · " : ""}
        {m.date && <TimeAgo iso={m.date} />}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {m.parts.map((p) => (
          <span key={p} className="rounded-full bg-ok-bg px-2.5 py-0.5 text-[12px] font-bold text-ok">
            {p}
          </span>
        ))}
      </div>
      <div className="pt-1">
        <a href={m.url} target="_blank" rel="noopener noreferrer" className={`${ui.secondary} w-fit`}>
          Open on {m.site}
        </a>
      </div>
    </MarkableCard>
  );
}

async function HotParts({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser("ebay");
  const { part: partParam, sort: sortParam, order: orderParam } = await searchParams;
  const order: PartOrder = partOrders.find((o) => o === orderParam) ?? "new";
  const sort = listingSort(sortParam);
  const collapsed = await hotPartsCollapsed();
  const supabase = await createSupabaseServerClient();
  const load = (cols: string) =>
    supabase.from("ebay_part_numbers").select(cols).order("created_at", { ascending: false }).returns<HotPart[]>();
  // brand comes from migration 0013 and favorite from 0014; until they run, load the list without them.
  let { data, error } = await load("id, part_number, normalized, note, brand, enabled, favorite");
  const favoriteColumn = !error;
  if (error) ({ data, error } = await load("id, part_number, normalized, note, brand, enabled"));
  const brandColumn = !error;
  if (error) ({ data, error } = await load("id, part_number, normalized, note, enabled"));
  if (error) return <p className={ui.alert}>Couldn&apos;t load your part numbers. Try again in a minute.</p>;
  // Hidden (paused) parts go to the bottom of the list and aren't searched.
  const unordered = (data ?? []).filter((p) => p.enabled !== false);
  // Hidden parts are searched too, only so their rows can show a count; their listings stay out of the list below.
  const [{ matches: found, failed }, ignoredListings] = await Promise.all([
    findHotMatches(supabase, data ?? []),
    ignoredKeys(supabase),
  ]);
  // Listings ignored one by one (the eye button) are left out, and not counted; they're on the Ignored tab.
  const allMatches = found.filter((m) => !ignoredListings.has(m.key));
  const count = (p: HotPart) => allMatches.filter((m) => m.parts.includes(p.part_number)).length;
  const liveNumbers = new Set(unordered.map((p) => p.part_number));
  const matches = allMatches
    .map((m) => ({ ...m, parts: m.parts.filter((n) => liveNumbers.has(n)) }))
    .filter((m) => m.parts.length > 0);
  const live = orderParts(unordered, order, count);
  const hidden = orderParts((data ?? []).filter((p) => p.enabled === false), order, count);
  const parts = [...live, ...hidden];
  const favorites = parts.filter((p) => p.favorite);
  const copyText = parts
    .map((p) => [p.part_number, p.brand, p.note].filter(Boolean).join(" · "))
    .join("\n");

  // Selected parts (tap to add or remove one); listings below show only theirs.
  const wanted = new Set((Array.isArray(partParam) ? partParam.join(",") : (partParam ?? "")).split(",").filter(Boolean));
  const picked = live.filter((p) => wanted.has(p.normalized));
  const pickedIds = new Set(picked.map((p) => p.id));
  const pickedNumbers = new Set(picked.map((p) => p.part_number));
  const rows = (picked.length > 0 ? matches.filter((m) => m.parts.some((n) => pickedNumbers.has(n))) : matches)
    .sort(compareListings<HotMatch>(sort, (m) => m.date))
    .slice(0, 200);
  const marks = await loadMarks(supabase, rows.map((m) => m.key));
  const href = (p: { part?: string[]; sort?: string; order?: PartOrder }) =>
    tabHref("/ebay/parts", {
      part: (p.part ?? picked.map((x) => x.normalized)).join(",") || null,
      sort: (p.sort ?? sort) === "price" ? "price" : null,
      order: (p.order ?? order) === "new" ? null : (p.order ?? order),
    });
  const pickedLabel =
    picked.length === 0
      ? null
      : picked.length <= 3
      ? picked.map((x) => x.part_number).join(", ")
      : `${picked.length} selected parts`;

  const row = (p: HotPart) => {
    const on = pickedIds.has(p.id);
    return (
      <HotPartRow
        key={p.id}
        part={{
          id: p.id,
          part_number: p.part_number,
          brand: p.brand ?? null,
          note: p.note,
          hidden: p.enabled === false,
          favorite: favoriteColumn ? Boolean(p.favorite) : null,
        }}
        count={count(p)}
        on={on}
        href={href({ part: on ? picked.filter((x) => x.id !== p.id).map((x) => x.normalized) : [...picked.map((x) => x.normalized), p.normalized] })}
        brandColumn={brandColumn}
      />
    );
  };

  return (
    <>
      {/* Favorites: hearted parts, also in the full list below. Folded away with it. */}
      {favoriteColumn && !collapsed && parts.length > 0 && (
        <section className={`${ui.card} flex flex-col gap-3 p-4`}>
          <h2 className="text-[15px] font-black">
            Favorites <span className="font-semibold text-muted">({favorites.length})</span>
          </h2>
          {favorites.length === 0 ? (
            <p className="text-[14px] text-muted">Tap the heart on a part below to keep it here.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">{favorites.map(row)}</ul>
          )}
        </section>
      )}
      <section className={`${ui.card} flex flex-col gap-3 ${collapsed ? "px-4 py-2" : "p-4"}`}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[15px] font-black">
            Your hot parts <span className="font-semibold text-muted">({parts.length}{hidden.length > 0 ? ` · ${hidden.length} hidden` : ""})</span>
          </h2>
          <div className="flex items-center gap-2">
            {parts.length > 0 && !collapsed && <CopyButton text={copyText} label="Copy all" />}
            <CollapseButton collapsed={collapsed} />
          </div>
        </div>
        {collapsed ? null : parts.length === 0 ? (
          <p className="text-[14px] text-muted">No part numbers yet. Add one above to see every listing that mentions it.</p>
        ) : (
          <>
          {(parts.length > 1 || picked.length > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              {parts.length > 1 ? (
                <SortSelect
                  label="Sort part list"
                  value={order}
                  options={[
                    { value: "new", label: "Newest added", href: href({ order: "new" }) },
                    { value: "listings", label: "Most listings", href: href({ order: "listings" }) },
                    { value: "az", label: "A–Z", href: href({ order: "az" }) },
                    ...(brandColumn ? [{ value: "brand", label: "Brand", href: href({ order: "brand" }) }] : []),
                  ]}
                />
              ) : (
                <span />
              )}
              {/* Only while parts are selected: back to listings for every part. */}
              {picked.length > 0 && (
                <Link href={href({ part: [] })} className={`${ui.secondary} w-fit`}>
                  Unselect all ({picked.length})
                </Link>
              )}
            </div>
          )}
          {parts.length > 1 && picked.length === 0 && (
            <p className="-mt-1 text-[13px] text-muted">Tap parts to see only their listings below; tap again to unselect.</p>
          )}
          <ul className="flex flex-col divide-y divide-line">
            {parts.map(row)}
          </ul>
          </>
        )}
        {!collapsed && !brandColumn && (
          <p className="text-[13px] text-muted">To save brands, run migration 0013 in Supabase.</p>
        )}
        {!collapsed && !favoriteColumn && (
          <p className="text-[13px] text-muted">To favorite parts with a heart, run migration 0014 in Supabase.</p>
        )}
      </section>

      {parts.length > 0 && (
        <>
          <div className="flex flex-col gap-1">
            <h2 className="text-[15px] font-black">
              {pickedLabel ? `Listings with ${pickedLabel}` : "Listings with any hot part"}{" "}
              <span className="font-semibold text-muted">({rows.length})</span>
            </h2>
            {picked.length > 0 && (
              <Link href={href({ part: [] })} className="w-fit text-[14px] font-semibold">
                Unselect all
              </Link>
            )}
          </div>
          <SortLinks sort={sort} newestHref={href({ sort: "new" })} priceHref={href({ sort: "price" })} />
          {failed > 0 && <p className={ui.alert}>Some sources couldn&apos;t be searched just now. Reload to try again.</p>}
          {rows.length === 0 ? (
            <p className={`${ui.card} p-6 text-center text-[14px] text-muted`}>
              No listings mention {picked.length === 1 ? "this part number" : "these part numbers"} yet. New ones show up here as the watchers find them.
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {rows.map((m) => (
                <MatchCard key={m.key} m={m} mark={marks.get(m.key) ?? noMark} />
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}

export default function HotPartsPage({ searchParams }: PageProps<"/ebay/parts">) {
  return (
    <EbayShell active="parts">
      <Suspense fallback={null}>
        <PartsTop />
      </Suspense>
      <Suspense fallback={<p className="text-[14px] text-muted">Searching every source…</p>}>
        <HotParts searchParams={searchParams} />
      </Suspense>
    </EbayShell>
  );
}
