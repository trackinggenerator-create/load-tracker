"use client";

import { useEffect, useMemo, useState } from "react";
import type { HotMatch } from "@/lib/hot-parts";
import { noMark, type Mark } from "@/lib/listing-marks";
import { HotMatchCard } from "./hot-match-card";
import { ui } from "./ui";

export type HuntSiteInfo = { id: string; name: string; about: string; ready: boolean; why: string | null };

type SiteState = { status: "idle" | "running" | "done" | "failed"; found: number; note: string | null };

const periods = [
  { hours: 24, label: "24 hours" },
  { hours: 48, label: "48 hours" },
  { hours: 72, label: "3 days" },
  { hours: 168, label: "7 days" },
];

const STORE = "hunt-settings";

/** Pick a period and sites, then search them all at once; each site's listings appear as it finishes. */
export function HuntPanel({ sites, maxHours, psBatches }: { sites: HuntSiteInfo[]; maxHours: number; psBatches: number }) {
  const [hours, setHours] = useState(48);
  const [custom, setCustom] = useState("");
  const [useCustom, setUseCustom] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(sites.filter((s) => s.ready).map((s) => s.id)));
  const [states, setStates] = useState<Record<string, SiteState>>({});
  const [matches, setMatches] = useState<Map<string, HotMatch>>(new Map());
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [running, setRunning] = useState(false);
  const [searchedHours, setSearchedHours] = useState<number | null>(null);
  const [siteFilter, setSiteFilter] = useState<string | null>(null);

  // The last period and sites chosen on this phone or computer.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? "null") as { hours?: number; custom?: boolean; sites?: string[] } | null;
      if (!saved) return;
      if (typeof saved.hours === "number" && saved.hours >= 1 && saved.hours <= maxHours) {
        setHours(saved.hours);
        if (saved.custom) {
          setUseCustom(true);
          setCustom(String(saved.hours));
        }
      }
      if (Array.isArray(saved.sites)) setPicked(new Set(saved.sites.filter((id) => sites.some((s) => s.id === id && s.ready))));
    } catch {
      // Nothing saved, or it can't be read: keep the defaults.
    }
  }, [sites, maxHours]);

  const customHours = Number(custom);
  const customOk = Number.isInteger(customHours) && customHours >= 1 && customHours <= maxHours;
  const chosenHours = useCustom ? (customOk ? customHours : null) : hours;

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const search = async () => {
    if (chosenHours == null || picked.size === 0 || running) return;
    const chosen = sites.filter((s) => s.ready && picked.has(s.id));
    try {
      localStorage.setItem(STORE, JSON.stringify({ hours: chosenHours, custom: useCustom, sites: [...picked] }));
    } catch {
      // Private browsing: settings just aren't remembered.
    }
    setRunning(true);
    setSearchedHours(chosenHours);
    setSiteFilter(null);
    setMatches(new Map());
    setMarks({});
    setStates(Object.fromEntries(chosen.map((s) => [s.id, { status: "running", found: 0, note: null }])));

    const add = (found: HotMatch[], newMarks: Record<string, Mark>) => {
      setMatches((prev) => {
        const next = new Map(prev);
        for (const m of found) {
          const had = next.get(m.key);
          next.set(m.key, had ? { ...m, date: m.date ?? had.date, parts: [...new Set([...had.parts, ...m.parts])] } : m);
        }
        return next;
      });
      setMarks((prev) => ({ ...prev, ...newMarks }));
    };

    const ask = async (site: string, batch?: number) => {
      const res = await fetch("/api/hunt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ site, hours: chosenHours, batch }),
      });
      const body = (await res.json().catch(() => ({}))) as { matches?: HotMatch[]; marks?: Record<string, Mark>; note?: string | null; error?: string };
      if (!res.ok) throw new Error(body.error || `The search failed (${res.status}).`);
      return { matches: body.matches ?? [], marks: body.marks ?? {}, note: body.note ?? null };
    };

    await Promise.all(
      chosen.map(async (s) => {
        try {
          let found = 0;
          const notes: string[] = [];
          // Public Surplus is searched a third of the part list at a time, one after another.
          const batches = s.id === "publicsurplus" ? Array.from({ length: psBatches }, (_, i) => i) : [undefined];
          for (const b of batches) {
            const r = await ask(s.id, b);
            found += r.matches.length;
            if (r.note && !notes.includes(r.note)) notes.push(r.note);
            add(r.matches, r.marks);
            setStates((prev) => ({ ...prev, [s.id]: { status: "running", found, note: null } }));
          }
          setStates((prev) => ({ ...prev, [s.id]: { status: "done", found, note: notes.join(" ") || null } }));
        } catch (e) {
          setStates((prev) => ({ ...prev, [s.id]: { status: "failed", found: 0, note: e instanceof Error ? e.message : "The search failed." } }));
        }
      }),
    );
    setRunning(false);
  };

  const all = useMemo(() => [...matches.values()].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "")), [matches]);
  const shown = siteFilter ? all.filter((m) => m.site === siteFilter) : all;
  const siteNames = [...new Set(all.map((m) => m.site))];
  const periodLabel = (h: number) => (h % 24 === 0 ? `${h / 24} day${h === 24 ? "" : "s"}` : `${h} hour${h === 1 ? "" : "s"}`);

  return (
    <>
      <section className={`${ui.card} flex flex-col gap-4 p-4`}>
        <p className="text-[14px] text-muted">
          Searches the sites you pick for every hot part number (hidden ones left out) listed in the period you choose. Nothing runs
          until you press Search.
        </p>

        <fieldset className="flex flex-col gap-2">
          <legend className={`${ui.label} mb-2`}>Listed in the last</legend>
          <div className="flex flex-wrap gap-2">
            {periods.map((p) => {
              const on = !useCustom && hours === p.hours;
              return (
                <button
                  key={p.hours}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    setUseCustom(false);
                    setHours(p.hours);
                  }}
                  className={`min-h-11 rounded-full border px-4 text-[14px] font-semibold ${on ? "border-accent bg-accent text-on-accent" : "border-line text-fg"}`}
                >
                  {p.label}
                </button>
              );
            })}
            <button
              type="button"
              aria-pressed={useCustom}
              onClick={() => setUseCustom(true)}
              className={`min-h-11 rounded-full border px-4 text-[14px] font-semibold ${useCustom ? "border-accent bg-accent text-on-accent" : "border-line text-fg"}`}
            >
              Custom
            </button>
          </div>
          {useCustom && (
            <label className="flex flex-col gap-1.5">
              <span className={ui.label}>Hours (1 to {maxHours})</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={maxHours}
                step={1}
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                placeholder="e.g. 12"
                className={`${ui.input} max-w-40`}
              />
              {custom !== "" && !customOk && <span className="text-[13px] text-bad">Enter a whole number of hours from 1 to {maxHours}.</span>}
            </label>
          )}
        </fieldset>

        <fieldset className="flex flex-col gap-1">
          <legend className={`${ui.label} mb-1`}>Sites</legend>
          {sites.map((s) => (
            <label key={s.id} className={`flex min-h-12 items-start gap-3 py-1.5 ${s.ready ? "" : "opacity-60"}`}>
              <input
                type="checkbox"
                checked={s.ready && picked.has(s.id)}
                disabled={!s.ready}
                onChange={() => toggle(s.id)}
                className="mt-0.5 size-5 flex-none accent-accent"
              />
              <span className="flex min-w-0 flex-col">
                <span className="text-[15px] font-semibold">{s.name}</span>
                <span className="text-[13px] text-muted">{s.ready ? s.about : s.why}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <button type="button" onClick={search} disabled={running || chosenHours == null || picked.size === 0} className={ui.primary}>
          {running ? "Searching…" : "Search now"}
        </button>
      </section>

      {Object.keys(states).length > 0 && (
        <section className={`${ui.card} flex flex-col divide-y divide-line px-4`} aria-live="polite">
          {sites
            .filter((s) => states[s.id])
            .map((s) => {
              const st = states[s.id];
              return (
                <div key={s.id} className="flex flex-col gap-0.5 py-2.5">
                  <div className="flex items-center justify-between gap-3 text-[14px]">
                    <span className="font-semibold">{s.name}</span>
                    <span className={st.status === "failed" ? "font-semibold text-bad" : "text-muted"}>
                      {st.status === "running"
                        ? st.found > 0
                          ? `Searching… ${st.found} so far`
                          : "Searching…"
                        : st.status === "failed"
                        ? "Couldn't search"
                        : `${st.found} found`}
                    </span>
                  </div>
                  {st.note && <p className={`text-[13px] ${st.status === "failed" ? "text-bad" : "text-muted"}`}>{st.note}</p>}
                </div>
              );
            })}
        </section>
      )}

      {searchedHours != null && (
        <>
          <h2 className="text-[15px] font-black">
            Listed in the last {periodLabel(searchedHours)} <span className="font-semibold text-muted">({shown.length})</span>
          </h2>
          {siteNames.length > 1 && (
            <nav aria-label="Show one site" className="-my-1 flex flex-wrap items-center gap-1 text-[14px]">
              {[null, ...siteNames].map((name) => (
                <button
                  key={name ?? "all"}
                  type="button"
                  aria-pressed={siteFilter === name}
                  onClick={() => setSiteFilter(name)}
                  className={`flex min-h-11 items-center rounded-full px-3 font-semibold ${siteFilter === name ? "bg-surface-2 text-fg" : "text-muted hover:text-fg"}`}
                >
                  {name ?? "All sites"}
                </button>
              ))}
            </nav>
          )}
          {shown.length === 0 ? (
            <p className={`${ui.card} p-6 text-center text-[14px] text-muted`}>
              {running ? "Searching…" : "No hot parts listed in this period on the sites searched."}
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {shown.map((m) => (
                <HotMatchCard key={m.key} m={m} mark={marks[m.key] ?? noMark} />
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}
