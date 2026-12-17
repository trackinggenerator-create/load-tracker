import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { refreshForumFeeds, type FeedStatus } from "@/lib/forum-refresh";
import { PostCard, postKey, type Post } from "@/components/forum-post-card";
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
import { checkForumsNow } from "./actions";

export const metadata: Metadata = { title: "Forum listings" };

function Status({ feeds }: { feeds: FeedStatus[] }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-[13px] text-muted">
          {feeds.map((f) => (
            <span key={f.source} className="block">
              {f.name}: {f.checked_at ? <>checked <TimeAgo iso={f.checked_at} /></> : "not checked yet"}
              {f.ok && f.new_posts > 0 ? ` · ${f.new_posts} new` : ""}
            </span>
          ))}
        </p>
        <form action={checkForumsNow}>
          <CheckNowButton />
        </form>
      </div>
      {feeds
        .filter((f) => !f.ok && f.error)
        .map((f) => (
          <p key={f.source} className={ui.alert}>
            Couldn&apos;t read {f.name} on the last check: {f.error}. The posts below are from earlier checks.
          </p>
        ))}
    </div>
  );
}

async function PostList({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser("ebay");
  const feeds = await refreshForumFeeds();
  const { show, hidden, q, sort: sortParam } = await searchParams;
  const view = show === "all" || show === "parts" ? show : "sale";
  const showHidden = hidden === "1";
  const words = searchWords(q);
  const searchText = words.join(" ");
  const showParam = view === "sale" ? null : view;
  const sort = listingSort(sortParam);

  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from("forum_posts")
    .select("source, post_id, title, url, author, kind, location, price, preview, posted_at, first_seen, matched_parts");
  query = (sort === "price" ? query.order("price", { ascending: false, nullsFirst: false }) : query)
    .order("posted_at", { ascending: false, nullsFirst: false })
    .limit(400);
  if (view === "sale") query = query.or("kind.is.null,kind.neq.WTB");
  if (view === "parts") query = query.neq("matched_parts", "{}");
  for (const w of words) query = query.or(wordFilter(w, ["title", "location", "preview"]));
  const [{ data, error }, { data: ignore }, ignoredListings] = await Promise.all([
    query.returns<Post[]>(),
    supabase.from("ignore_words").select("word"),
    ignoredKeys(supabase),
  ]);
  // Threads ignored one by one (the eye button) are left out; they're on the Ignored tab.
  const kept = (data ?? []).filter((p) => !ignoredListings.has(postKey(p)));
  const split = applyIgnoreWords(kept, (ignore ?? []).map((r) => r.word as string));
  const order = compareListings<(typeof split.shown)[number]>(sort, (r) => r.posted_at);
  const rows = (showHidden ? [...split.shown, ...split.hidden].sort(order) : split.shown).slice(0, 150);
  const marks = await loadMarks(supabase, rows.map(postKey));
  const href = (p: { show?: string | null; hidden?: boolean; q?: string; sort?: string }) =>
    tabHref("/ebay/forums", {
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
      <Status feeds={feeds} />
      <SearchBox
        path="/ebay/forums"
        q={searchText}
        keep={{ show: showParam, sort: sort === "price" ? "price" : null, hidden: showHidden ? "1" : null }}
        clearHref={href({ show: showParam, hidden: showHidden, q: "" })}
        placeholder="Search titles, posts, locations"
      />
      <div className="flex gap-2 overflow-x-auto">
        {filter("For sale", href({ hidden: showHidden }), view === "sale")}
        {filter("Everything", href({ show: "all", hidden: showHidden }), view === "all")}
        {filter("Part numbers", href({ show: "parts", hidden: showHidden }), view === "parts")}
      </div>
      <SortLinks
        sort={sort}
        newestHref={href({ show: showParam, hidden: showHidden, sort: "new" })}
        priceHref={href({ show: showParam, hidden: showHidden, sort: "price" })}
      />
      {words.length > 0 && !error && (
        <p className="text-[13px] text-muted">
          {rows.length === 150 ? "150+" : rows.length} {rows.length === 1 ? "post matches" : "posts match"} &ldquo;{searchText}&rdquo;
        </p>
      )}
      <HiddenNote count={split.hidden.length} showing={showHidden} href={toggle} />
      {error ? (
        <p className={ui.alert}>Couldn&apos;t load forum posts. If this is a new setup, run migration 0010 in Supabase.</p>
      ) : rows.length === 0 ? (
        <p className={`${ui.card} p-6 text-center text-[14px] text-muted`}>
          {words.length > 0
            ? "No posts match your search."
            : view === "parts"
            ? "No forum posts mention a watched part number yet."
            : split.hidden.length > 0
              ? "Every post here was hidden by your ignore words."
              : "No forum posts yet."}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((p) => (
            <PostCard key={`${p.source}:${p.post_id}`} p={p} ignored={p.ignored} mark={marks.get(postKey(p))} />
          ))}
        </ul>
      )}
    </>
  );
}

export default function ForumsPage({ searchParams }: PageProps<"/ebay/forums">) {
  return (
    <EbayShell active="forums">
      <p className="text-[14px] text-muted">
        For Sale threads from the ServeTheHome forums, and posts on r/homelabsales and r/hardwareswap that name a focus word or a
        watched part number, newest first. New posts are fetched when you open this page, at most every
        15 minutes.
      </p>
      <Suspense fallback={<p className="text-[14px] text-muted">Checking the forums…</p>}>
        <PostList searchParams={searchParams} />
      </Suspense>
    </EbayShell>
  );
}
