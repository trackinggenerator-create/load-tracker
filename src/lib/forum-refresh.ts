import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { forumSources, matchParts, parseFeed, type ForumSource } from "@/lib/forum-feed";

/** Opening the page reads a feed at most this often; "Check now" at most once a minute. */
const EVERY_MS = 15 * 60_000;
const NOW_MS = 60_000;
const KEEP_DAYS = 90;
/** A plain name for the app; nothing about the user. */
const USER_AGENT = "BrokerTools-ForumWatcher/1.0 (+RSS reader, checks every 15 min)";

export type FeedStatus = {
  source: ForumSource;
  name: string;
  checked_at: string | null;
  ok: boolean;
  error: string | null;
  new_posts: number;
};

/**
 * Reads each forum's RSS feed if it hasn't been read recently, and saves new threads for the signed-in
 * eBay account (through Row Level Security, like everything else on these pages). Returns when each was
 * last checked. Errors are saved and shown on the page; they never break it.
 */
export async function refreshForumFeeds({ force = false } = {}): Promise<FeedStatus[]> {
  const supabase = await createSupabaseServerClient();
  const sources = Object.keys(forumSources) as ForumSource[];
  const { data: checks } = await supabase.from("forum_feed_checks").select("source, checked_at, ok, error, new_posts");

  return Promise.all(
    sources.map(async (source): Promise<FeedStatus> => {
      const name = forumSources[source].name;
      const last = checks?.find((c) => c.source === source);
      const age = last ? Date.now() - new Date(last.checked_at).getTime() : Infinity;
      if (age < (force ? NOW_MS : EVERY_MS)) return { source, name, ...last } as FeedStatus;

      const checked_at = new Date().toISOString();
      // Claim this check first, so two page loads at once don't both read the feed.
      await supabase.from("forum_feed_checks").upsert({ source, checked_at }, { onConflict: "owner_id,source" });

      let ok = true;
      let error: string | null = null;
      let new_posts = 0;
      try {
        const res = await fetch(forumSources[source].feed, {
          headers: { "User-Agent": USER_AGENT, Accept: "application/rss+xml, application/xml" },
          signal: AbortSignal.timeout(8000),
          cache: "no-store",
        });
        if (!res.ok) throw new Error(`${name} answered ${res.status}`);
        const posts = parseFeed(await res.text(), source);
        if (posts.length === 0) throw new Error(`${name}'s feed had no posts`);

        const [{ data: parts }, { data: known }] = await Promise.all([
          supabase.from("ebay_part_numbers").select("part_number, normalized").eq("enabled", true),
          supabase.from("forum_posts").select("post_id").eq("source", source).in("post_id", posts.map((p) => p.post_id)),
        ]);
        const seen = new Set((known ?? []).map((k) => k.post_id));
        new_posts = posts.filter((p) => !seen.has(p.post_id)).length;

        // Existing threads are updated too, so a title changed to "[SOLD]" shows. first_seen is kept.
        const rows = posts.map(({ text, ...p }) => ({ ...p, source, matched_parts: matchParts(text, parts ?? []) }));
        const { error: saveError } = await supabase.from("forum_posts").upsert(rows, { onConflict: "owner_id,source,post_id" });
        if (saveError) throw new Error(`Couldn't save posts: ${saveError.message}`);

        const cutoff = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString();
        await supabase.from("forum_posts").delete().eq("source", source).lt("first_seen", cutoff);
      } catch (e) {
        ok = false;
        error = (e instanceof Error ? (e.name === "TimeoutError" ? `${name} didn't answer in time` : e.message) : String(e)).slice(0, 300);
      }

      await supabase.from("forum_feed_checks").upsert({ source, checked_at, ok, error, new_posts }, { onConflict: "owner_id,source" });
      return { source, name, checked_at, ok, error, new_posts };
    }),
  );
}
