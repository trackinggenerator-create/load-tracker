import Link from "next/link";

/** "Sort: A · B · C" links; the chosen one is highlighted. */
export function SortChoices({ label, options }: { label: string; options: { label: string; href: string; on: boolean }[] }) {
  return (
    <nav aria-label={label} className="-my-1 flex flex-wrap items-center gap-1 text-[14px]">
      <span className="pr-1 text-muted">Sort:</span>
      {options.map((o) => (
        <Link
          key={o.label}
          href={o.href}
          aria-current={o.on ? "true" : undefined}
          className={`flex min-h-11 items-center rounded-full px-3 font-semibold no-underline ${
            o.on ? "bg-surface-2 text-fg" : "text-muted hover:text-fg"
          }`}
        >
          {o.label}
        </Link>
      ))}
    </nav>
  );
}

/** "Sort: Newest · Price: high to low" under a listings tab's filters. */
export function SortLinks({ sort, newestHref, priceHref }: { sort: "new" | "price"; newestHref: string; priceHref: string }) {
  return (
    <SortChoices
      label="Sort listings"
      options={[
        { label: "Newest", href: newestHref, on: sort === "new" },
        { label: "Price: high to low", href: priceHref, on: sort === "price" },
      ]}
    />
  );
}
