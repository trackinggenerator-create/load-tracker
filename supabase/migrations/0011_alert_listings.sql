-- Alerts inbox for the eBay Watcher login: listings taken from the saved-search alert emails that
-- marketplaces send to the watcher's Gmail (GovDeals and Craigslist to start).
-- Paste this whole file into Supabase > SQL Editor and click Run (after 0010).

-- One row per listing found in an alert email. Rows older than 90 days are deleted when the inbox is read.
create table public.alert_listings (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source text not null check (source in ('govdeals', 'craigslist')),
  item_id text not null check (char_length(item_id) <= 100),
  title text not null check (char_length(title) <= 300),
  url text not null check (url ~ '^https://([a-z0-9-]+\.)*(govdeals\.com|craigslist\.org)/'),
  price numeric(12, 2) check (price >= 0),
  location text check (char_length(location) <= 80),
  alert_name text check (char_length(alert_name) <= 200),  -- the email's subject, usually the saved search
  emailed_at timestamptz,                                    -- when the alert email arrived
  first_seen timestamptz not null default now(),
  matched_parts text[] not null default '{}',
  primary key (owner_id, source, item_id)
);
create index alert_listings_emailed_idx on public.alert_listings (owner_id, emailed_at desc);

-- Where the inbox reader left off, so each email is read once, and what happened on the last check.
create table public.alert_inbox_checks (
  owner_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  checked_at timestamptz not null default now(),
  ok boolean not null default true,
  error text check (char_length(error) <= 300),
  uid_validity text,          -- the Gmail folder's id; if it changes, the reader starts over
  last_uid bigint,            -- highest email number already read
  new_listings integer not null default 0,
  unreadable integer not null default 0   -- alert emails with no listing link the reader recognised
);


-- Row Level Security: only the eBay account, and only its own rows.
alter table public.alert_listings enable row level security;
alter table public.alert_inbox_checks enable row level security;

create policy "eBay user reads own alert listings" on public.alert_listings
  for select to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user adds alert listings" on public.alert_listings
  for insert to authenticated with check (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user updates own alert listings" on public.alert_listings
  for update to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()))
  with check (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user deletes own alert listings" on public.alert_listings
  for delete to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));

create policy "eBay user reads own inbox checks" on public.alert_inbox_checks
  for select to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user adds inbox checks" on public.alert_inbox_checks
  for insert to authenticated with check (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user updates own inbox checks" on public.alert_inbox_checks
  for update to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()))
  with check (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user deletes own inbox checks" on public.alert_inbox_checks
  for delete to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
