import { alertSources, type AlertSource } from "@/lib/alert-email";
import { IgnoredBadge } from "./hidden-note";
import { TimeAgo } from "./time-ago";
import { ui } from "./ui";

export type AlertRow = {
  source: AlertSource;
  item_id: string;
  title: string;
  url: string;
  price: number | null;
  location: string | null;
  alert_name: string | null;
  emailed_at: string | null;
  first_seen: string;
  matched_parts: string[];
};

/** One listing from a GovDeals, Craigslist or eBay alert email, on the Alerts tab. */
export function AlertListingCard({ l, ignored = null }: { l: AlertRow; ignored?: string | null }) {
  const site = alertSources[l.source]?.name ?? "the site";
  const price = l.price == null ? null : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(l.price);
  return (
    <li className={`${ui.card} flex flex-col gap-1.5 p-3`}>
      <a href={l.url} target="_blank" rel="noopener noreferrer" className="line-clamp-2 text-[15px] font-semibold text-fg no-underline">
        {l.title}
      </a>
      <div className="flex flex-wrap items-center gap-1.5 text-[14px]">
        <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[12px] font-bold text-muted">{site}</span>
        {price && <span className="font-black tabular-nums">{price}</span>}
        {l.location && <span className="text-muted">{l.location}</span>}
        {ignored && <IgnoredBadge word={ignored} />}
      </div>
      <p className="text-[13px] text-muted [overflow-wrap:anywhere]">
        {l.alert_name ? `${l.alert_name} · ` : ""}
        <TimeAgo iso={l.emailed_at ?? l.first_seen} />
      </p>
      {l.matched_parts.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {l.matched_parts.map((part) => (
            <span key={part} className="rounded-full bg-ok-bg px-2.5 py-0.5 text-[12px] font-bold text-ok">
              Part number: {part}
            </span>
          ))}
        </div>
      )}
      <div className="pt-1">
        <a href={l.url} target="_blank" rel="noopener noreferrer" className={`${ui.secondary} w-fit`}>
          Open on {site}
        </a>
      </div>
    </li>
  );
}
