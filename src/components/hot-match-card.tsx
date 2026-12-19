import type { HotMatch } from "@/lib/hot-parts";
import type { Mark } from "@/lib/listing-marks";
import { MarkableCard } from "./markable-card";
import { TimeAgo } from "./time-ago";
import { ui } from "./ui";

/** One listing with hot part numbers, on the Hot parts and Hunt tabs. */
export function HotMatchCard({ m, mark }: { m: HotMatch; mark: Mark }) {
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
