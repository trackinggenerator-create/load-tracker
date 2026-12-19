-- Finds from the /hunt command for the eBay Watcher login: listings Claude found while browsing sites with no API
-- (Facebook Marketplace, OfferUp…) in Isaac's own browser, saved by `node scripts/hunt.mjs save`. The Hunt tab
-- lists them under "Found by /hunt". Rows older than 90 days are deleted on the next save.
-- Paste this whole file into Supabase > SQL Editor and click Run (after 0018).

create table public.hunt_finds (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Same key style as listing_marks, so opened, saved and ignored marks work on these too.
  key text not null check (key ~ '^(alert|forum|ebay):[a-z0-9_-]+(:[A-Za-z0-9_.-]+)?$' and char_length(key) <= 160),
  site text not null check (char_length(site) <= 40),
  title text not null check (char_length(title) <= 300),
  url text not null check (url ~ '^https://' and char_length(url) <= 500),
  price numeric(12, 2) check (price >= 0),
  location text check (char_length(location) <= 80),
  listed_at timestamptz,                          -- when the site says it was listed, if it says
  found_at timestamptz not null default now(),    -- when /hunt first found it
  parts text[] not null default '{}',             -- hot part numbers it names
  words text[] not null default '{}',             -- search words it matched, when no part number
  primary key (owner_id, key)
);
create index hunt_finds_found_idx on public.hunt_finds (owner_id, found_at desc);

alter table public.hunt_finds enable row level security;

create policy "eBay user reads own hunt finds" on public.hunt_finds
  for select to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user adds hunt finds" on public.hunt_finds
  for insert to authenticated with check (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user changes own hunt finds" on public.hunt_finds
  for update to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()))
  with check (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user deletes own hunt finds" on public.hunt_finds
  for delete to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
