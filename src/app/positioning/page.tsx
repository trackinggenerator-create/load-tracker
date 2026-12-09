import type { Metadata } from "next";
import { BrokerShell } from "@/components/broker-shell";
import { TruckPositioning } from "./truck-positioning";

export const metadata: Metadata = { title: "Truck positioning" };
// Driving miles for a long list can take a few seconds.
export const maxDuration = 60;

export default function PositioningPage() {
  return (
    <BrokerShell active="positioning">
      <p className="text-[14px] text-muted">
        Paste the trucks you have (or read them from a photo or PDF), enter the pickup city, and see how far each truck is.
      </p>
      <TruckPositioning />
    </BrokerShell>
  );
}
