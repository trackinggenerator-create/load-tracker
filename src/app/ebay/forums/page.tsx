import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { refreshForumFeeds, type FeedStatus } from "@/lib/forum-refresh";
import { PostCard, type Post } from "@/components/forum-post-card";
import { EbayShell } from "@/components/ebay-shell";
import { TimeAgo } from "@/components/time-ago";
import { CheckNowButton } from "@/components/check-now-button";
import { ui } from "@/components/ui";
import { HiddenNote } from "@/components/hidden-note";
import { applyIgnoreWords } from "@/lib/ignore-words";
import { checkForumsNow } from "./actions";

/** Newest post first; posts with no date go last. */
function byPosted(a: Post, b: Post) {
  return (b.posted_at ?? "").localeCompare(a.posted_at ?? "");
}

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
  const { show, hidden } = await searchParams;
  const view = show === "all" || show === "parts" ? show : "sale";
  const showHidden = hidden === "1";

  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from("forum_posts")
    .select("source, post_id, title, url, author, kind, location, price, preview, posted_at, first_seen, matched_parts")
    .order("posted_at", { ascending: false, nullsFirst: false })
    .limit(400);
  if (view === "sale") query = query.or("kind.is.null,kind.neq.WTB");
  if (view === "parts") query = query.neq("matched_parts", "{}");
  const [{ data, error }, { data: ignore }] = await Promise.all([
    query.returns<Post[]>(),
    supabase.from("ignore_words").select("word"),
  ]);
  const split = applyIgnoreWords(data ?? [], (ignore ?? []).map((r) => r.word as string));
  const rows = (showHidden ? [...split.shown, ...split.hidden].sort(byPosted) : split.shown).slice(0, 150);
  const base = view === "sale" ? "/ebay/forums" : `/ebay/forums?show=${view}`;
  const toggle = showHidden ? base : `${base}${base.includes("?") ? "&" : "?"}hidden=1`;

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
      <div className="flex gap-2 overflow-x-auto">
        {filter("For sale", "/ebay/forums", view === "sale")}
        {filter("Everything", "/ebay/forums?show=all", view === "all")}
        {filter("Part numbers", "/ebay/forums?show=parts", view === "parts")}
      </div>
      <HiddenNote count={split.hidden.length} showing={showHidden} href={toggle} />
      {error ? (
        <p className={ui.alert}>Couldn&apos;t load forum posts. If this is a new setup, run migration 0010 in Supabase.</p>
      ) : rows.length === 0 ? (
        <p className={`${ui.card} p-6 text-center text-[14px] text-muted`}>
          {view === "parts"
            ? "No forum posts mention a watched part number yet."
            : split.hidden.length > 0
              ? "Every post here was hidden by your ignore words."
              : "No forum posts yet."}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((p) => (
            <PostCard key={`${p.source}:${p.post_id}`} p={p} ignored={p.ignored} />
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
        For Sale threads from the ServeTheHome forums, newest first. New posts are fetched when you open this page, at most every
        15 minutes.
      </p>
      <Suspense fallback={<p className="text-[14px] text-muted">Checking the forums…</p>}>
        <PostList searchParams={searchParams} />
      </Suspense>
    </EbayShell>
  );
}
