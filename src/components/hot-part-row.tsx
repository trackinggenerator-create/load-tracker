"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { removeHotPart, setHotPartFavorite, setHotPartHidden, updateHotPart, type PartResult } from "@/app/ebay/parts/actions";
import { CopyIconButton } from "./copy-button";
import { ui } from "./ui";

/** favorite is null until migration 0014 adds the column; then the heart shows. */
type Part = { id: string; part_number: string; brand: string | null; note: string | null; hidden: boolean; favorite: boolean | null };

/** Heart button: filled when the part is a favorite. */
function HeartButton({ id, partNumber, favorite }: { id: string; partNumber: string; favorite: boolean }) {
  return (
    <form action={setHotPartFavorite} className="sm:order-3">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="favorite" value={favorite ? "" : "1"} />
      <button
        type="submit"
        aria-pressed={favorite}
        aria-label={favorite ? `Remove ${partNumber} from favorites` : `Add ${partNumber} to favorites`}
        title={favorite ? "Remove from favorites" : "Add to favorites"}
        className={`flex size-11 flex-none items-center justify-center rounded-full sm:size-9 ${favorite ? "text-bad" : "text-muted hover:text-fg"}`}
      >
        <svg viewBox="0 0 24 24" className="size-5" fill={favorite ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 20.5s-7.5-4.6-9.2-9.4C1.6 7.7 3.8 4.5 7.2 4.5c2 0 3.6 1.1 4.8 2.8 1.2-1.7 2.8-2.8 4.8-2.8 3.4 0 5.6 3.2 4.4 6.6-1.7 4.8-9.2 9.4-9.2 9.4z" />
        </svg>
      </button>
    </form>
  );
}

function SaveButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={ui.primary}>
      {pending ? "Saving…" : "Save"}
    </button>
  );
}

/** One hot part: tap to see its listings, heart it, copy its number, Hide to pause it, Edit to change it, × to remove it. */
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
  const number = (
    <span className={`text-[15px] font-bold leading-5 [overflow-wrap:anywhere] ${part.hidden ? "text-muted line-through" : "text-fg"}`}>
      {part.part_number}
    </span>
  );
  const numberClass =
    "flex min-h-11 min-w-0 flex-1 items-center rounded-[10px] px-2 no-underline sm:order-1 sm:min-h-9 sm:max-w-[45%] sm:flex-none";
  // Phones: two lines, the part number and its copy button on top (so long numbers fit at 375px),
  // then the brand, listing count and note with Hide, Edit and × below.
  // From 640px up: one line, in the order number · brand/count/note · copy · Hide · Edit · ×.
  return (
    <li className={`flex flex-col py-1 sm:flex-row sm:items-center sm:gap-0.5 sm:py-0.5 ${part.hidden ? "opacity-60" : ""}`}>
      <div className="flex items-center gap-1 sm:contents">
        {part.hidden ? (
          // A hidden part finds no listings, so there's nothing to open.
          <div className={numberClass}>{number}</div>
        ) : (
          <Link href={href} aria-current={on ? "true" : undefined} className={`${numberClass} ${on ? "bg-accent/10 ring-2 ring-inset ring-accent" : ""}`}>
            {number}
          </Link>
        )}
        {part.favorite !== null && <HeartButton id={part.id} partNumber={part.part_number} favorite={part.favorite} />}
        <CopyIconButton text={part.part_number} label={`Copy ${part.part_number}`} className="sm:order-3 sm:size-9" />
      </div>
      <div className="flex items-center gap-0.5 sm:contents">
        <span className="min-w-0 flex-1 truncate px-2 text-[13px] text-muted sm:order-2">
          {part.brand && <span className="font-semibold text-fg">{part.brand} · </span>}
          {[part.hidden ? "Hidden" : `${count} ${label}`, part.note].filter(Boolean).join(" · ")}
        </span>
        <form action={setHotPartHidden} className="sm:order-4">
          <input type="hidden" name="id" value={part.id} />
          <input type="hidden" name="hide" value={part.hidden ? "" : "1"} />
          <button
            type="submit"
            aria-label={`${part.hidden ? "Show" : "Hide"} ${part.part_number}`}
            className="flex min-h-11 items-center rounded-full px-2 text-[14px] font-semibold text-muted hover:text-fg sm:min-h-9"
          >
            {part.hidden ? "Show" : "Hide"}
          </button>
        </form>
        <button
          type="button"
          onClick={() => setEditing(true)}
          aria-label={`Edit ${part.part_number}`}
          className="flex min-h-11 items-center rounded-full px-2 text-[14px] font-semibold text-muted hover:text-fg sm:order-4 sm:min-h-9"
        >
          Edit
        </button>
        <form action={removeHotPart} className="sm:order-4">
          <input type="hidden" name="id" value={part.id} />
          <button
            type="submit"
            aria-label={`Remove ${part.part_number}`}
            className="flex size-11 items-center justify-center rounded-full text-[18px] leading-none text-muted hover:text-fg sm:size-9"
          >
            ×
          </button>
        </form>
      </div>
    </li>
  );
}
