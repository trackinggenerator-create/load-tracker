-- Listing marks for the eBay Watcher login: which listings were opened, saved (heart) or ignored, on the
-- Alerts, Forums and Hot parts tabs. Saved listings show on the Saved tab, ignored ones on the Ignored tab.
-- A copy of the title, link and price is kept, so a saved listing stays after its alert row is cleared at 90 days.
-- Paste this whole file into Supabase > SQL Editor and click Run (after 0016).

create table public.listing_marks (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Same key on every tab: "alert:<source>:<item>", "forum:<source>:<post>" or "ebay:<item>".
  key text not null check (key ~ '^(alert|forum|ebay):[a-z0-9_-]+(:[A-Za-z0-9_.-]+)?$' and char_length(key) <= 160),
  site text not null check (char_length(site) <= 40),
  title text not null check (char_length(title) <= 300),
  url text not null check (url ~ '^https://' and char_length(url) <= 500),
  price numeric(12, 2) check (price >= 0),
  location text check (char_length(location) <= 80),
  opened_at timestamptz,
  saved_at timestamptz,
  ignored_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (owner_id, key)
);
create index listing_marks_saved_idx on public.listing_marks (owner_id, saved_at desc) where saved_at is not null;
create index listing_marks_ignored_idx on public.listing_marks (owner_id, ignored_at desc) where ignored_at is not null;

alter table public.listing_marks enable row level security;

create policy "eBay user reads own listing marks" on public.listing_marks
  for select to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user adds listing marks" on public.listing_marks
  for insert to authenticated with check (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user changes own listing marks" on public.listing_marks
  for update to authenticated
  using (owner_id = (select auth.uid()) and (select public.is_ebay_user()))
  with check (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user deletes own listing marks" on public.listing_marks
  for delete to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
