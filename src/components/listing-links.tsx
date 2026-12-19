import { CopyButton } from "./copy-button";
import { ui } from "./ui";

/** "Open on <site>" and "Copy link" under a listing card. */
export function ListingLinks({ url, site }: { url: string; site: string }) {
  return (
    <div className="flex flex-wrap gap-2 pt-1">
      <a href={url} target="_blank" rel="noopener noreferrer" className={`${ui.secondary} w-fit`}>
        Open on {site}
      </a>
      <CopyButton text={url} label="Copy link" />
    </div>
  );
}
