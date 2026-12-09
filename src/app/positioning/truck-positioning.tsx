"use client";

import { useMemo, useRef, useState, useTransition, type ClipboardEvent, type DragEvent } from "react";
import dynamic from "next/dynamic";
import { ui } from "@/components/ui";
import { cleanTruckList, truckMiles, type MilesResult, type TruckMiles } from "./actions";
import type { MapTruck } from "./positioning-map";
import { readTextFromFile } from "./read-file";

// The map library needs the browser, so it loads only there.
const PositioningMap = dynamic(() => import("./positioning-map"), {
  ssr: false,
  loading: () => <div className="h-[320px] animate-pulse rounded-card bg-surface-2 sm:h-[420px]" />,
});

const statusText: Record<string, string> = { fixed: "text-accent", guessed: "text-warn", unknown: "text-bad" };

/** "$2,450" / "2450" → 2450; blank or nonsense → null. */
function money(text: string): number | null {
  const n = Number(text.replace(/[$,\s]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}
const perMile = (rate: number, miles: number) => (miles > 0 ? `$${(rate / miles).toFixed(2)}/mi` : "");

type Ranked = TruckMiles & { rank: number | null; total: number | null };

export function TruckPositioning() {
  const [pickup, setPickup] = useState("");
  const [delivery, setDelivery] = useState("");
  const [rateText, setRateText] = useState("");
  const [withinText, setWithinText] = useState("");
  // The map starts hidden; "Show map" opens it. The "within" filter starts blank (any distance).
  const [showMap, setShowMap] = useState(false);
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
    startMeasure(async () => setResult(await truckMiles(pickup, list, delivery)));
  }

  const rate = money(rateText);
  const within = money(withinText);
  const loaded = result?.ok ? (result.delivery?.loadedMiles ?? null) : null;

  // Each truck with its place in line (closest = 1) and total miles (empty + loaded).
  const ranked: Ranked[] = useMemo(() => {
    if (!result?.ok) return [];
    let n = 0;
    return result.trucks.map((t) => ({
      ...t,
      rank: t.miles != null ? ++n : null,
      total: t.miles != null && loaded != null ? t.miles + loaded : null,
    }));
  }, [result, loaded]);
  const shown = useMemo(() => (within != null ? ranked.filter((t) => t.miles != null && t.miles <= within) : ranked), [ranked, within]);
  // Kept steady between keystrokes so the map only re-frames when the trucks shown change.
  const mapTrucks: MapTruck[] = useMemo(
    () =>
      shown
        .filter((t) => t.rank != null && t.lat != null && t.lng != null)
        .map((t) => ({ number: t.rank!, lat: t.lat!, lng: t.lng!, label: t.label ?? t.input, detail: `${t.miles} mi to pickup` })),
    [shown],
  );
  const mapEnds = useMemo(() => {
    if (!result?.ok || result.pickup.lat == null || result.pickup.lng == null) return null;
    const d = result.delivery;
    return {
      pickup: { lat: result.pickup.lat, lng: result.pickup.lng, label: result.pickup.label ?? "" },
      delivery: d?.lat != null && d.lng != null ? { lat: d.lat, lng: d.lng, label: d.label ?? "" } : null,
    };
  }, [result]);

  async function copyResults() {
    if (!result?.ok) return;
    const text = shown
      .filter((t) => t.label)
      .map((t) => {
        const parts = [t.miles != null ? `${t.miles} mi empty` : "no route"];
        if (t.total != null) parts.push(`${t.total} mi total`);
        if (t.total != null && rate != null) parts.push(perMile(rate, t.total));
        return `${t.label}${t.extra ? ` (${t.extra})` : ""} - ${parts.join(", ")}`;
      })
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
      <section className={`${ui.card} grid grid-cols-1 gap-3 p-4 sm:grid-cols-2`}>
        <div className="flex flex-col gap-1.5">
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
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="delivery" className={ui.label}>
            Delivery city <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            id="delivery"
            value={delivery}
            onChange={(e) => setDelivery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && measure()}
            placeholder="For loaded and total miles"
            autoComplete="off"
            className={ui.input}
          />
        </div>
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <label htmlFor="rate" className={ui.label}>
            Load rate <span className="font-normal text-muted">(optional, shows $/mile)</span>
          </label>
          <input
            id="rate"
            value={rateText}
            onChange={(e) => setRateText(e.target.value)}
            inputMode="decimal"
            placeholder="e.g. $2,400"
            autoComplete="off"
            className={`${ui.input} sm:max-w-[16rem]`}
          />
        </div>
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
        <section className={`${ui.card} flex flex-col gap-3 p-4`}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex flex-col">
              <h2 className="text-[17px] font-black">Closest to {result.pickup.label}</h2>
              <span className="text-[13px] text-muted">
                {result.kind === "driving" ? "Truck driving miles" : "Straight-line miles"} · closest first
              </span>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setShowMap(!showMap)} className={ui.secondary}>
                {showMap ? "Hide map" : "Show map"}
              </button>
              <button type="button" onClick={copyResults} className={ui.secondary}>
                Copy results
              </button>
            </div>
          </div>

          {result.delivery && (
            <p className="rounded-[10px] bg-surface-2 px-3 py-2 text-[14px]">
              <span className="text-muted">Loaded </span>
              <span className="font-bold tabular-nums">{result.delivery.loadedMiles?.toLocaleString()} mi</span>
              <span className="text-muted"> to {result.delivery.label}</span>
              {rate != null && result.delivery.loadedMiles ? (
                <>
                  <span className="text-muted"> · </span>
                  <span className="font-bold tabular-nums">{perMile(rate, result.delivery.loadedMiles)}</span>
                  <span className="text-muted"> loaded</span>
                </>
              ) : null}
            </p>
          )}
          {result.note && <p className="rounded-[10px] bg-warn-bg px-3 py-2 text-[13px] text-warn">{result.note}</p>}

          <div className="flex flex-wrap items-center gap-2 text-[14px]">
            <label htmlFor="within" className="text-muted">
              Only trucks within
            </label>
            <input
              id="within"
              value={withinText}
              onChange={(e) => setWithinText(e.target.value)}
              inputMode="numeric"
              placeholder="any"
              className="min-h-10 w-20 rounded-[10px] border border-line bg-surface px-2 text-center text-[16px] text-fg tabular-nums"
            />
            <span className="text-muted">miles of pickup</span>
            {within != null && (
              <span className="text-[13px] text-muted">
                · showing {shown.length} of {ranked.length}
                <button type="button" onClick={() => setWithinText("")} className="ml-2 font-semibold text-accent">
                  Show all
                </button>
              </span>
            )}
          </div>

          {showMap && mapEnds && <PositioningMap pickup={mapEnds.pickup} delivery={mapEnds.delivery} trucks={mapTrucks} />}

          {shown.length === 0 && <p className="py-2 text-[14px] text-muted">No trucks within {within} miles.</p>}
          <ol className="flex flex-col divide-y divide-line">
            {shown.map((t, i) => (
              <li key={`${i}-${t.input}`} className="flex items-center gap-3 py-2.5">
                <span
                  className={`grid h-7 w-7 flex-none place-items-center rounded-full text-[12px] font-bold tabular-nums ${
                    t.rank != null ? "bg-accent text-on-accent" : "bg-surface-2 text-muted"
                  }`}
                >
                  {t.rank ?? "?"}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={`truncate font-semibold ${t.label ? "" : "text-bad"}`}>{t.label ?? t.input}</span>
                  {t.extra && <span className="truncate text-[13px] text-muted">{t.extra}</span>}
                  {t.note && <span className={`text-[12px] ${statusText[t.status] ?? "text-muted"}`}>{t.note}</span>}
                </span>
                <span className="flex flex-none flex-col items-end text-right tabular-nums">
                  {t.miles != null ? (
                    <>
                      <span>
                        <span className="text-[17px] font-black">{t.miles.toLocaleString()}</span>
                        <span className="text-[13px] text-muted"> mi</span>
                      </span>
                      {t.total != null && (
                        <span className="text-[12px] text-muted">
                          {t.total.toLocaleString()} total{rate != null ? ` · ${perMile(rate, t.total)}` : ""}
                        </span>
                      )}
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
