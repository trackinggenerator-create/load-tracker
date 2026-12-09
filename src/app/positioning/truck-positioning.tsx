"use client";

import { useRef, useState, useTransition, type ClipboardEvent, type DragEvent } from "react";
import { ui } from "@/components/ui";
import { cleanTruckList, truckMiles, type MilesResult } from "./actions";
import { readTextFromFile } from "./read-file";

const statusText: Record<string, string> = { fixed: "text-accent", guessed: "text-warn", unknown: "text-bad" };

export function TruckPositioning() {
  const [pickup, setPickup] = useState("");
  const [list, setList] = useState("");
  const [result, setResult] = useState<MilesResult | null>(null);
  const [message, setMessage] = useState<{ text: string; tone: "ok" | "bad" | "muted" } | null>(null);
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [cleaning, startClean] = useTransition();
  const [measuring, startMeasure] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);

  const lineCount = list.split("\n").filter((l) => /[A-Za-z]{2}/.test(l)).length;

  function clean(text = list) {
    startClean(async () => {
      const r = await cleanTruckList(text);
      setList(r.text);
      const problems = r.places.filter((p) => p.status === "unknown").length;
      const fixed = r.places.filter((p) => p.status === "fixed" || p.status === "guessed").length;
      const parts = [
        `${r.places.length} truck${r.places.length === 1 ? "" : "s"} cleaned up`,
        fixed ? `${fixed} spelling fix${fixed === 1 ? "" : "es"}` : "",
        r.removed ? `${r.removed} line${r.removed === 1 ? "" : "s"} with no town removed` : "",
      ].filter(Boolean);
      setMessage({
        text: `${parts.join(", ")}.${problems ? ` ${problems} town${problems === 1 ? "" : "s"} couldn't be found and stayed as typed.` : ""}`,
        tone: problems ? "bad" : "ok",
      });
    });
  }

  async function readFile(file: File) {
    setReading(true);
    setMessage({ text: "Starting…", tone: "muted" });
    try {
      const text = await readTextFromFile(file, (m) => setMessage({ text: m, tone: "muted" }));
      if (!text.trim()) {
        setMessage({ text: "No text found in that file. Try a sharper photo or a screenshot.", tone: "bad" });
        return;
      }
      // Add what was read under anything already there, then clean it all up.
      const combined = [list.trim(), text.trim()].filter(Boolean).join("\n");
      setList(combined);
      clean(combined);
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : "Couldn't read that file.", tone: "bad" });
    } finally {
      setReading(false);
    }
  }

  function onPaste(e: ClipboardEvent) {
    const file = [...e.clipboardData.files].find((f) => f.type.startsWith("image/") || f.type === "application/pdf");
    if (file) {
      e.preventDefault();
      void readFile(file);
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) void readFile(file);
  }

  function measure() {
    startMeasure(async () => setResult(await truckMiles(pickup, list)));
  }

  async function copyResults() {
    if (!result?.ok) return;
    const text = result.trucks
      .filter((t) => t.label)
      .map((t) => `${t.label} - ${t.miles != null ? `${t.miles} mi` : "no route"}`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setMessage({ text: "Results copied.", tone: "ok" });
    } catch {
      window.prompt("Copy the results:", text);
    }
  }

  const busy = reading || cleaning;

  return (
    <div className="flex flex-col gap-4" onPaste={onPaste}>
      <section className={`${ui.card} flex flex-col gap-1.5 p-4`}>
        <label htmlFor="pickup" className={ui.label}>
          Pickup city
        </label>
        <input
          id="pickup"
          value={pickup}
          onChange={(e) => setPickup(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && measure()}
          placeholder="e.g. Dallas, TX"
          autoComplete="off"
          className={ui.input}
        />
      </section>

      <section
        className={`${ui.card} flex flex-col gap-3 p-4 ${dragging ? "outline-2 outline-accent" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <div className="flex flex-wrap items-end justify-between gap-2">
          <label htmlFor="trucks" className={ui.label}>
            Truck list <span className="font-normal text-muted">(one City, ST per line)</span>
          </label>
          {lineCount > 0 && <span className="text-[13px] text-muted">{lineCount} trucks</span>}
        </div>
        <textarea
          id="trucks"
          value={list}
          onChange={(e) => setList(e.target.value)}
          rows={9}
          spellCheck={false}
          placeholder={"Atlanta, GA\nLaredo TX 143\nFt Worth, Tx\n…or paste a screenshot here"}
          className={`${ui.input} min-h-48 py-2.5 leading-relaxed`}
        />
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => fileInput.current?.click()} disabled={busy} className={ui.secondary}>
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 7h3l2-3h6l2 3h3v12H4z" />
              <circle cx="12" cy="13" r="3.5" />
            </svg>
            {reading ? "Reading…" : "Read photo or PDF"}
          </button>
          <button type="button" onClick={() => clean()} disabled={busy || !list.trim()} className={ui.secondary}>
            {cleaning ? "Cleaning…" : "Clean up list"}
          </button>
          {list && (
            <button
              type="button"
              onClick={() => {
                setList("");
                setResult(null);
                setMessage(null);
              }}
              disabled={busy}
              className={`${ui.secondary} text-muted`}
            >
              Clear
            </button>
          )}
          <input
            ref={fileInput}
            type="file"
            accept="image/*,application/pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void readFile(f);
            }}
          />
        </div>
        {message && (
          <p
            aria-live="polite"
            className={`text-[13px] ${message.tone === "ok" ? "text-ok" : message.tone === "bad" ? "font-semibold text-bad" : "text-muted"}`}
          >
            {message.text}
          </p>
        )}
        <p className="text-[12px] text-muted">You can also drop a photo or PDF here, or paste a screenshot with Ctrl+V.</p>
      </section>

      <button type="button" onClick={measure} disabled={measuring || busy} className={ui.primary}>
        {measuring ? "Working out the miles…" : "Get miles to pickup"}
      </button>

      {result && !result.ok && (
        <p role="alert" className={ui.alert}>
          {result.error}
        </p>
      )}

      {result?.ok && (
        <section className={`${ui.card} flex flex-col gap-2 p-4`}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex flex-col">
              <h2 className="text-[17px] font-black">Closest to {result.pickup.label}</h2>
              <span className="text-[13px] text-muted">
                {result.kind === "driving" ? "Truck driving miles" : "Straight-line miles"} · closest first
              </span>
            </div>
            <button type="button" onClick={copyResults} className={ui.secondary}>
              Copy results
            </button>
          </div>
          {result.note && <p className="rounded-[10px] bg-warn-bg px-3 py-2 text-[13px] text-warn">{result.note}</p>}
          <ol className="flex flex-col divide-y divide-line">
            {result.trucks.map((t, i) => (
              <li key={`${i}-${t.input}`} className="flex items-center gap-3 py-2.5">
                <span className="grid h-7 w-7 flex-none place-items-center rounded-full bg-surface-2 text-[12px] font-bold text-muted tabular-nums">
                  {t.label ? i + 1 : "?"}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={`truncate font-semibold ${t.label ? "" : "text-bad"}`}>{t.label ?? t.input}</span>
                  {t.note && <span className={`text-[12px] ${statusText[t.status] ?? "text-muted"}`}>{t.note}</span>}
                </span>
                <span className="flex-none text-right tabular-nums">
                  {t.miles != null ? (
                    <>
                      <span className="text-[17px] font-black">{t.miles.toLocaleString()}</span>
                      <span className="text-[13px] text-muted"> mi</span>
                    </>
                  ) : (
                    <span className="text-[13px] text-muted">{t.label ? "no route" : "not found"}</span>
                  )}
                </span>
              </li>
            ))}
          </ol>
          <p className="text-[11px] text-muted">
            Town data © GeoNames (CC BY 4.0){result.kind === "driving" ? " · Routes © openrouteservice.org, OpenStreetMap" : ""}.
          </p>
        </section>
      )}
    </div>
  );
}
