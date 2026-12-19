import { Suspense } from "react";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { huntSites, MAX_HOURS, PS_BATCHES, siteReady } from "@/lib/hunt";
import { EbayShell } from "@/components/ebay-shell";
import { HuntPanel } from "@/components/hunt-panel";

export const metadata: Metadata = { title: "Hunt" };

/** The search form, once the signed-in eBay account is confirmed; which sites have their keys is read here. */
async function Hunt() {
  await requireUser("ebay");
  const sites = huntSites.map((s) => ({ ...s, ...siteReady(s.id) }));
  return <HuntPanel sites={sites} maxHours={MAX_HOURS} psBatches={PS_BATCHES} />;
}

export default function HuntPage() {
  return (
    <EbayShell active="hunt">
      <Suspense fallback={<p className="text-[14px] text-muted">Loading…</p>}>
        <Hunt />
      </Suspense>
    </EbayShell>
  );
}
