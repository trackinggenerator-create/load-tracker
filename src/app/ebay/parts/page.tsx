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
import { TimeAgo } from "@/components/time-ago";
import { ui } from "@/components/ui";
import { removeHotPart } from "./actions";

export const metadata: Metadata = { title: "Hot parts" };

function MatchCard({ m }: { m: HotMatch }) {
  const price = m.price == null ? null : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(m.price);
  return (
    <li className={`${ui.card} flex flex-col gap-1.5 p-3`}>
      <a href={m.url} target="_blank" rel="noopener noreferrer" className="line-clamp-2 text-[15px] font-semibold text-fg no-underline">
        {m.title}
      </a>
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
    </li>
  );
}

async function HotParts({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser("ebay");
  const { part: partParam, sort: sortParam } = await searchParams;
  const sort = listingSort(sortParam);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("ebay_part_numbers")
    .select("id, part_number, normalized, note")
    .order("created_at", { ascending: false })
    .returns<HotPart[]>();
  if (error) return <p className={ui.alert}>Couldn&apos;t load your part numbers. Try again in a minute.</p>;
  const parts = data ?? [];
  const { matches, failed } = await findHotMatches(supabase, parts);

  const picked = parts.find((p) => p.normalized === (Array.isArray(partParam) ? partParam[0] : partParam)) ?? null;
  const count = (p: HotPart) => matches.filter((m) => m.parts.includes(p.part_number)).length;
  const rows = (picked ? matches.filter((m) => m.parts.includes(picked.part_number)) : matches)
    .sort(compareListings<HotMatch>(sort, (m) => m.date))
    .slice(0, 200);
  const href = (p: { part?: string | null; sort?: string }) =>
    tabHref("/ebay/parts", { part: p.part === undefined ? picked?.normalized : p.part, sort: (p.sort ?? sort) === "price" ? "price" : null });

  return (
    <>
      <section className={`${ui.card} flex flex-col gap-3 p-4`}>
        <h2 className="text-[15px] font-black">
          Your hot parts <span className="font-semibold text-muted">({parts.length})</span>
        </h2>
        {parts.length === 0 ? (
          <p className="text-[14px] text-muted">No part numbers yet. Add one above to see every listing that mentions it.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {parts.map((p) => {
              const on = picked?.id === p.id;
              return (
                <li key={p.id} className="flex items-center gap-2 py-1">
                  <Link
                    href={href({ part: on ? null : p.normalized })}
                    aria-current={on ? "true" : undefined}
                    className={`flex min-h-11 min-w-0 flex-1 flex-col justify-center rounded-[10px] px-2 no-underline ${on ? "bg-surface-2" : ""}`}
                  >
                    <span className="flex items-baseline gap-2">
                      <span className="truncate text-[15px] font-bold text-fg">{p.part_number}</span>
                      <span className="flex-none text-[13px] text-muted">
                        {count(p)} {count(p) === 1 ? "listing" : "listings"}
                      </span>
                    </span>
                    {p.note && <span className="truncate text-[13px] text-muted">{p.note}</span>}
                  </Link>
                  <form action={removeHotPart}>
                    <input type="hidden" name="id" value={p.id} />
                    <button
                      type="submit"
                      aria-label={`Remove ${p.part_number}`}
                      className="flex size-11 items-center justify-center rounded-full text-[18px] leading-none text-muted hover:text-fg"
                    >
                      ×
                    </button>
                  </form>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {parts.length > 0 && (
        <>
          <div className="flex flex-col gap-1">
            <h2 className="text-[15px] font-black">
              {picked ? `Listings with ${picked.part_number}` : "Listings with any hot part"}{" "}
              <span className="font-semibold text-muted">({rows.length})</span>
            </h2>
            {picked && (
              <Link href={href({ part: null })} className="w-fit text-[14px] font-semibold">
                Show all hot parts
              </Link>
            )}
          </div>
          <SortLinks sort={sort} newestHref={href({ sort: "new" })} priceHref={href({ sort: "price" })} />
          {failed > 0 && <p className={ui.alert}>Some sources couldn&apos;t be searched just now. Reload to try again.</p>}
          {rows.length === 0 ? (
            <p className={`${ui.card} p-6 text-center text-[14px] text-muted`}>
              No listings mention {picked ? "this part number" : "these part numbers"} yet. New ones show up here as the watchers find them.
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {rows.map((m) => (
                <MatchCard key={m.key} m={m} />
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
      <p className="text-[14px] text-muted">
        Part numbers you&apos;re hunting. This tab finds every listing that mentions one, from eBay, the alert emails and the
        forums, including ones found before you added it. Ignore words never hide these.
      </p>
      <HotPartForm />
      <Suspense fallback={<p className="text-[14px] text-muted">Searching every source…</p>}>
        <HotParts searchParams={searchParams} />
      </Suspense>
    </EbayShell>
  );
}
