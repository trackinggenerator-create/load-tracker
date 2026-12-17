"use client";

import { useState, useTransition, type MouseEvent, type ReactNode } from "react";
import { markListing, type MarkChange } from "@/app/ebay/mark-actions";
import type { Mark, MarkItem } from "@/lib/listing-marks";
import { ui } from "./ui";

function HeartIcon({ filled }: { filled: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="size-5" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 20.5s-7.5-4.6-9.2-9.4C1.6 7.7 3.8 4.5 7.2 4.5c2 0 3.6 1.1 4.8 2.8 1.2-1.7 2.8-2.8 4.8-2.8 3.4 0 5.6 3.2 4.4 6.6-1.7 4.8-9.2 9.4-9.2 9.4z" />
    </svg>
  );
}

function HideIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 3l18 18M10.6 5.1A10.4 10.4 0 0 1 12 5c5 0 9 4.5 10 7-.4 1-1.3 2.4-2.6 3.7M6.6 6.6C4.4 8 2.8 10.2 2 12c1 2.5 5 7 10 7 1.9 0 3.6-.6 5-1.5M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </svg>
  );
}

const iconButton = "flex size-11 flex-none items-center justify-center rounded-full";

/**
 * A listing card on the Alerts, Forums, Hot parts, Saved and Ignored tabs. Tapping one of its links marks it
 * "Opened"; the heart saves it to the Saved tab; the eye hides it and moves it to the Ignored tab.
 * The card changes straight away; the mark is saved in the background.
 */
export function MarkableCard({
  item,
  mark,
  title,
  children,
  className = "",
  removeWhen,
}: {
  item: MarkItem;
  mark: Mark;
  /** The title link, beside the heart and eye buttons. Give it `group-data-[opened=true]:text-muted` to grey it once opened. */
  title: ReactNode;
  children: ReactNode;
  className?: string;
  /** On the Saved tab the card goes away when unsaved; on the Ignored tab when shown again. */
  removeWhen?: "unsaved" | "unignored";
}) {
  const [opened, setOpened] = useState(mark.opened);
  const [saved, setSaved] = useState(mark.saved);
  const [ignored, setIgnored] = useState(mark.ignored);
  const [failed, setFailed] = useState(false);
  const [, startTransition] = useTransition();

  const send = (change: MarkChange, undo: () => void) =>
    startTransition(async () => {
      const ok = await markListing(item, change).catch(() => false);
      setFailed(!ok);
      if (!ok) undo();
    });

  const onClickCapture = (e: MouseEvent) => {
    const a = (e.target as HTMLElement).closest("a[href]");
    if (!a || a.getAttribute("href") !== item.url || opened) return;
    setOpened(true);
    // A failed "opened" mark isn't worth an error message; it's tried again on the next tap.
    startTransition(async () => {
      if (!(await markListing(item, "open").catch(() => false))) setOpened(false);
    });
  };

  const toggleSave = () => {
    const next = !saved;
    setSaved(next);
    send(next ? "save" : "unsave", () => setSaved(!next));
  };
  const toggleIgnore = () => {
    const next = !ignored;
    setIgnored(next);
    send(next ? "ignore" : "unignore", () => setIgnored(!next));
  };

  const gone = (removeWhen === "unsaved" && !saved) || (removeWhen === "unignored" && !ignored) || (!removeWhen && ignored);
  if (gone) {
    const message =
      removeWhen === "unsaved" ? "Removed from Saved." : removeWhen === "unignored" ? "Back in the lists." : "Listing ignored. It's on the Ignored tab.";
    return (
      <li className={`${ui.card} flex min-h-14 items-center justify-between gap-3 px-3 py-1.5 text-[14px] text-muted`}>
        <span className="min-w-0 truncate">{message}</span>
        <button
          type="button"
          onClick={removeWhen === "unsaved" ? toggleSave : toggleIgnore}
          className="min-h-11 flex-none px-2 font-semibold text-accent"
        >
          Undo
        </button>
      </li>
    );
  }

  return (
    <li onClickCapture={onClickCapture} data-opened={opened} className={`${ui.card} group flex flex-col gap-1.5 p-3 ${className}`}>
      <div className="-mt-1.5 -mr-1.5 flex items-start gap-1">
        <div className="min-w-0 flex-1 pt-1.5">{title}</div>
        <button
          type="button"
          onClick={toggleIgnore}
          aria-pressed={ignored}
          aria-label={ignored ? `Show again: ${item.title}` : `Ignore: ${item.title}`}
          title={ignored ? "Show in the lists again" : "Ignore this listing"}
          className={`${iconButton} ${ignored ? "text-fg" : "text-muted hover:text-fg"}`}
        >
          <HideIcon />
        </button>
        <button
          type="button"
          onClick={toggleSave}
          aria-pressed={saved}
          aria-label={saved ? `Remove from Saved: ${item.title}` : `Save: ${item.title}`}
          title={saved ? "Remove from Saved" : "Save this listing"}
          className={`${iconButton} ${saved ? "text-bad" : "text-muted hover:text-fg"}`}
        >
          <HeartIcon filled={saved} />
        </button>
      </div>
      {(opened || failed) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {opened && <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[12px] font-bold text-muted">✓ Opened</span>}
          {failed && <span className="text-[12px] font-semibold text-bad">Couldn&apos;t save that. Try again.</span>}
        </div>
      )}
      {children}
    </li>
  );
}
