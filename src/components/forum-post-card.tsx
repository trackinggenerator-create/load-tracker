import { forumSources, type ForumSource, type PostKind } from "@/lib/forum-feed";
import { noMark, type Mark } from "@/lib/listing-marks";
import { IgnoredBadge } from "./hidden-note";
import { MarkableCard } from "./markable-card";
import { TimeAgo } from "./time-ago";
import { ui } from "./ui";

export type Post = {
  source: ForumSource;
  post_id: string;
  title: string;
  url: string;
  author: string | null;
  kind: PostKind | null;
  location: string | null;
  price: number | null;
  preview: string | null;
  posted_at: string | null;
  first_seen: string;
  matched_parts: string[];
};

const kindLabel: Record<PostKind, string> = { FS: "For sale", WTB: "Want to buy", FT: "For trade", FREE: "Free" };

function Badge({ children, tone }: { children: string; tone: "ok" | "muted" | "bad" }) {
  const color = tone === "ok" ? "bg-ok-bg text-ok" : tone === "bad" ? "bg-bad-bg text-bad" : "bg-surface-2 text-muted";
  return <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-bold ${color}`}>{children}</span>;
}

/** The key a forum thread is marked (opened, saved, ignored) under; the Hot parts tab uses the same one. */
export const postKey = (p: Pick<Post, "source" | "post_id">) => `forum:${p.source}:${p.post_id}`;

/** One forum thread on the Forums tab. A title marked "[SOLD]" is shown faded. */
export function PostCard({ p, ignored = null, mark = noMark }: { p: Post; ignored?: string | null; mark?: Mark }) {
  const sold = /\bsold\b/i.test(p.title);
  const price = p.price == null ? null : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(p.price);
  const site = forumSources[p.source]?.name ?? "the forum";
  return (
    <MarkableCard
      item={{ key: postKey(p), site, title: p.title, url: p.url, price: p.price, location: p.location }}
      mark={mark}
      className={sold ? "opacity-60" : ""}
      title={
        <a
          href={p.url}
          target="_blank"
          rel="noopener noreferrer"
          className="line-clamp-2 text-[15px] font-semibold text-fg no-underline group-data-[opened=true]:text-muted"
        >
          {p.title}
        </a>
      }
    >
      <div className="flex flex-wrap items-center gap-1.5 text-[14px]">
        {sold ? <Badge tone="bad">Sold</Badge> : p.kind && <Badge tone={p.kind === "WTB" ? "muted" : "ok"}>{kindLabel[p.kind]}</Badge>}
        {price && <span className="font-black tabular-nums">{price}</span>}
        {p.location && <span className="text-muted">{p.location}</span>}
        {ignored && <IgnoredBadge word={ignored} />}
      </div>
      {p.preview && <p className="line-clamp-2 text-[13px] text-muted">{p.preview}</p>}
      <p className="text-[13px] text-muted">
        {[site, p.author].filter(Boolean).join(" · ")} · <TimeAgo iso={p.posted_at ?? p.first_seen} />
      </p>
      {p.matched_parts.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {p.matched_parts.map((part) => (
            <Badge key={part} tone="ok">{`Part number: ${part}`}</Badge>
          ))}
        </div>
      )}
      <div className="pt-1">
        <a href={p.url} target="_blank" rel="noopener noreferrer" className={`${ui.secondary} w-fit`}>
          Open on {site}
        </a>
      </div>
    </MarkableCard>
  );
}
