import Form from "next/form";
import Link from "next/link";
import { ui } from "./ui";

/**
 * Keyword search for a listings tab. Submits as ?q=… on the same tab and keeps the current filter
 * (passed in `keep`, e.g. { show: "craigslist" }).
 */
export function SearchBox({
  path,
  q,
  keep,
  clearHref,
  placeholder,
}: {
  path: string;
  q: string;
  keep: Record<string, string | null>;
  clearHref: string;
  placeholder: string;
}) {
  return (
    <Form action={path} replace className="flex gap-2" role="search">
      {Object.entries(keep).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <label htmlFor="listing-search" className="sr-only">
        Search listings
      </label>
      <input
        id="listing-search"
        name="q"
        type="search"
        defaultValue={q}
        key={q}
        maxLength={100}
        autoComplete="off"
        enterKeyHint="search"
        placeholder={placeholder}
        className={ui.input}
      />
      <button type="submit" className={`${ui.secondary} flex-none`}>
        Search
      </button>
      {q && (
        <Link href={clearHref} className={`${ui.secondary} flex flex-none items-center no-underline`}>
          Clear
        </Link>
      )}
    </Form>
  );
}
