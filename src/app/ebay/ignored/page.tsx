import { Suspense } from "react";
import type { Metadata } from "next";
import { EbayShell } from "@/components/ebay-shell";
import { MarkedListingList } from "@/components/marked-listing-list";

export const metadata: Metadata = { title: "Ignored listings" };

export default function IgnoredPage() {
  return (
    <EbayShell active="ignored">
      <p className="text-[14px] text-muted">
        Listings you hid with the eye button. They don&apos;t show on the Alerts, Forums or Hot parts tabs. Tap the eye again to put
        one back.
      </p>
      <Suspense fallback={<p className="text-[14px] text-muted">Loading ignored listings…</p>}>
        <MarkedListingList which="ignored" />
      </Suspense>
    </EbayShell>
  );
}
