-- "Not arrived yet": after the broker undoes an automatic arrival, don't mark it Arrived again
-- until the truck has moved (or this time passes).
-- Paste this into Supabase > SQL Editor and click Run.

alter table public.loads
  add column arrival_snoozed_until timestamptz;
