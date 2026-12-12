import Link from "next/link";

/** "4 hidden by your ignore words · Show them" under a tab's filters. */
export function HiddenNote({ count, showing, href }: { count: number; showing: boolean; href: string }) {
  if (count === 0 && !showing) return null;
  return (
    <p className="text-[13px] text-muted">
      {showing ? "Showing everything, including listings your ignore words would hide." : `${count} hidden by your ignore words.`}{" "}
      <Link href={href} className="font-semibold text-accent">
        {showing ? "Hide them" : "Show them"}
      </Link>
      {" · "}
      <Link href="/ebay/ignore" className="font-semibold text-accent">
        Edit ignore words
      </Link>
    </p>
  );
}

/** A small badge on a card that an ignore word would have hidden. */
export function IgnoredBadge({ word }: { word: string }) {
  return <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[12px] font-bold text-muted">Ignored: {word}</span>;
}
