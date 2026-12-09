-- Auto "Arrived": when the truck is stopped near the delivery city, the load is marked Arrived.
-- 24 hours later it closes out as Delivered (drops off the customer's page, stays in My loads).
-- Paste this into Supabase > SQL Editor and click Run.

alter table public.loads
  add column arrived_at timestamptz,
  -- The delivery city's map point, found from the Delivery field the first time it's needed.
  add column delivery_lat double precision,
  add column delivery_lng double precision;
