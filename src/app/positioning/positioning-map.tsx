"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";

export type MapSpot = { lat: number; lng: number; label: string };
export type MapTruck = MapSpot & { number: number; detail: string };

function badge(text: string, bg: string, size = 28, square = false) {
  return L.divIcon({
    className: "",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div style="width:${size}px;height:${size}px;border-radius:${square ? "6px" : "50%"};background:${bg};color:#fff;border:3px solid #fff;box-shadow:0 1px 5px rgba(0,0,0,.45);display:grid;place-items:center;font:800 12px/1 system-ui,sans-serif">${text}</div>`,
  });
}

/** Trucks as numbered pins (same numbers as the list), the pickup (P) and the delivery (D). */
export default function PositioningMap({ pickup, delivery, trucks }: { pickup: MapSpot; delivery: MapSpot | null; trucks: MapTruck[] }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!box.current || map.current) return;
    map.current = L.map(box.current).setView([37.5, -96], 4);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => {
      map.current?.remove();
      map.current = null;
      layer.current = null;
    };
  }, []);

  useEffect(() => {
    const m = map.current;
    const g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    const points: L.LatLngExpression[] = [];
    for (const t of trucks) {
      L.marker([t.lat, t.lng], { icon: badge(String(t.number), "#1d4ed8"), title: t.label, zIndexOffset: 100 - t.number })
        .bindTooltip(`${t.number}. ${t.label} · ${t.detail}`)
        .addTo(g);
      points.push([t.lat, t.lng]);
    }
    L.marker([pickup.lat, pickup.lng], { icon: badge("P", "#0f1b33", 32, true), title: `Pickup: ${pickup.label}`, zIndexOffset: 1000 })
      .bindTooltip(`Pickup: ${pickup.label}`)
      .addTo(g);
    points.push([pickup.lat, pickup.lng]);
    if (delivery) {
      L.marker([delivery.lat, delivery.lng], { icon: badge("D", "#157347", 32, true), title: `Delivery: ${delivery.label}`, zIndexOffset: 900 })
        .bindTooltip(`Delivery: ${delivery.label}`)
        .addTo(g);
      L.polyline(
        [
          [pickup.lat, pickup.lng],
          [delivery.lat, delivery.lng],
        ],
        { color: "#157347", weight: 3, dashArray: "6 6", opacity: 0.8 },
      ).addTo(g);
      points.push([delivery.lat, delivery.lng]);
    }
    m.fitBounds(L.latLngBounds(points), { padding: [36, 36], maxZoom: 9 });
  }, [pickup, delivery, trucks]);

  return <div ref={box} className="z-0 h-[320px] overflow-hidden rounded-card border border-line sm:h-[420px]" aria-label="Map of trucks, pickup and delivery" />;
}
