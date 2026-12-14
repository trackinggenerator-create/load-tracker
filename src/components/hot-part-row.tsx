"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { removeHotPart, updateHotPart, type PartResult } from "@/app/ebay/parts/actions";
import { ui } from "./ui";

type Part = { id: string; part_number: string; brand: string | null; note: string | null };

function SaveButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={ui.primary}>
      {pending ? "Saving…" : "Save"}
    </button>
  );
}

/** One hot part: tap to see its listings, Edit to change it, × to remove it. */
export function HotPartRow({
  part,
  count,
  on,
  href,
  brandColumn,
}: {
  part: Part;
  count: number;
  on: boolean;
  href: string;
  /** False until migration 0013 adds the brand column. */
  brandColumn: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [result, action] = useActionState<PartResult, FormData>(async (prev, form) => {
    const saved = await updateHotPart(prev, form);
    if (saved?.ok) setEditing(false);
    return saved;
  }, null);

  if (editing) {
    return (
      <li className="py-2">
        <form action={action} className="flex flex-col gap-2">
          <input type="hidden" name="id" value={part.id} />
          <input type="hidden" name="had_brand" value={brandColumn ? "1" : ""} />
          <label className="flex flex-col gap-1">
            <span className={ui.label}>Part number</span>
            <input
              name="part_number"
              defaultValue={part.part_number}
              required
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={60}
              className={ui.input}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={ui.label}>Brand (optional)</span>
            <input name="brand" defaultValue={part.brand ?? ""} autoComplete="off" maxLength={60} className={ui.input} />
          </label>
          <label className="flex flex-col gap-1">
            <span className={ui.label}>Note (optional)</span>
            <input name="note" defaultValue={part.note ?? ""} autoComplete="off" maxLength={200} className={ui.input} />
          </label>
          {result && !result.ok && <p className={ui.alert}>{result.message}</p>}
          <div className="flex gap-2">
            <SaveButton />
            <button type="button" onClick={() => setEditing(false)} className={ui.secondary}>
              Cancel
            </button>
          </div>
        </form>
      </li>
    );
  }

  const label = count === 1 ? "listing" : "listings";
  return (
    <li className="flex items-center gap-1 py-1">
      <Link
        href={href}
        aria-current={on ? "true" : undefined}
        className={`flex min-h-11 min-w-0 flex-1 flex-col justify-center rounded-[10px] px-2 no-underline ${on ? "bg-surface-2" : ""}`}
      >
        <span className="flex items-baseline gap-2">
          <span className="truncate text-[15px] font-bold text-fg">{part.part_number}</span>
          {part.brand && <span className="truncate text-[13px] font-semibold text-fg">{part.brand}</span>}
          <span className="flex-none text-[13px] text-muted">
            {count} {label}
          </span>
        </span>
        {part.note && <span className="truncate text-[13px] text-muted">{part.note}</span>}
      </Link>
      <button
        type="button"
        onClick={() => setEditing(true)}
        aria-label={`Edit ${part.part_number}`}
        className="flex min-h-11 items-center rounded-full px-3 text-[14px] font-semibold text-muted hover:text-fg"
      >
        Edit
      </button>
      <form action={removeHotPart}>
        <input type="hidden" name="id" value={part.id} />
        <button
          type="submit"
          aria-label={`Remove ${part.part_number}`}
          className="flex size-11 items-center justify-center rounded-full text-[18px] leading-none text-muted hover:text-fg"
        >
          ×
        </button>
      </form>
    </li>
  );
}
