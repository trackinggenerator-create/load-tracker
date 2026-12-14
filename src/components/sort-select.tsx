"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

/** "Sort: [dropdown]" that opens the chosen option's link without scrolling the page. */
export function SortSelect({
  label,
  value,
  options,
}: {
  label: string;
  value: string;
  options: { value: string; label: string; href: string }[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <label className="flex items-center gap-2 text-[14px]">
      <span className="text-muted">Sort:</span>
      <span className="sr-only">{label}</span>
      <select
        value={value}
        disabled={pending}
        onChange={(e) => {
          const href = options.find((o) => o.value === e.target.value)?.href;
          if (href) startTransition(() => router.push(href, { scroll: false }));
        }}
        className="min-h-11 rounded-full border border-line bg-surface px-3 pr-8 text-[14px] font-semibold text-fg focus:border-accent focus:outline-2 focus:outline-accent/30 disabled:opacity-60"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
