import { Suspense } from "react";
import type { Metadata } from "next";
import { EbayShell } from "@/components/ebay-shell";
import { MarkedListingList } from "@/components/marked-listing-list";

export const metadata: Metadata = { title: "Saved listings" };

export default function SavedPage() {
  return (
    <EbayShell active="saved">
      <p className="text-[14px] text-muted">
        Listings you saved with the heart on the Alerts, Forums and Hot parts tabs, newest first. Tap the heart again to remove one.
      </p>
      <Suspense fallback={<p className="text-[14px] text-muted">Loading saved listings…</p>}>
        <MarkedListingList which="saved" />
      </Suspense>
    </EbayShell>
  );
}
