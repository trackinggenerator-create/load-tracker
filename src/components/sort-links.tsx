import Link from "next/link";

/** "Sort: Newest · Price: high to low" under a listings tab's filters. */
export function SortLinks({ sort, newestHref, priceHref }: { sort: "new" | "price"; newestHref: string; priceHref: string }) {
  const item = (label: string, href: string, on: boolean) => (
    <Link
      href={href}
      aria-current={on ? "true" : undefined}
      className={`flex min-h-11 items-center rounded-full px-3 font-semibold no-underline ${
        on ? "bg-surface-2 text-fg" : "text-muted hover:text-fg"
      }`}
    >
      {label}
    </Link>
  );
  return (
    <nav aria-label="Sort listings" className="-my-1 flex flex-wrap items-center gap-1 text-[14px]">
      <span className="pr-1 text-muted">Sort:</span>
      {item("Newest", newestHref, sort === "new")}
      {item("Price: high to low", priceHref, sort === "price")}
    </nav>
  );
}
