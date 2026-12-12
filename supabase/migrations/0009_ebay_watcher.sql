-- eBay watcher: a separate login (role "ebay") that sees only its own eBay tables.
-- Paste this whole file into Supabase > SQL Editor and click Run.
--
-- Roles live in each account's app_metadata, which only the server (or this SQL Editor) can change;
-- a user can't edit their own. Accounts with no role are brokers, so existing logins keep working.
--
-- To make an account the eBay login, run this once (replace the username), then log in again:
--   update auth.users
--   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"ebay"}'
--   where email = 'USERNAME@users.load-tracker.invalid';

-- Mark every existing account as a broker, so nothing changes for them.
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"broker"}'
where coalesce(raw_app_meta_data ->> 'role', '') = '';

-- True when the signed-in account has the eBay role (read from the login token, not from the table).
create or replace function public.is_ebay_user() returns boolean
language sql stable
set search_path = ''
as $$ select coalesce((select auth.jwt()) -> 'app_metadata' ->> 'role', '') = 'ebay' $$;


-- Saved searches: one eBay category and/or keywords, checked newest-first by the watcher.
create table public.ebay_searches (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  category_id integer check (category_id > 0),
  keywords text check (char_length(keywords) <= 200),
  min_price numeric(10, 2) check (min_price >= 0),
  max_price numeric(10, 2) check (max_price >= 0),
  buying_options text[] not null default '{FIXED_PRICE,AUCTION}',
  conditions text[] not null default '{}',
  -- Titles with any of these words are dropped before saving ("for parts", "broken").
  exclude_words text[] not null default '{}',
  require_words text[] not null default '{}',
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  check (category_id is not null or keywords is not null)
);
create unique index ebay_searches_owner_name_idx on public.ebay_searches (owner_id, lower(name));

-- Part numbers to watch. Any listing whose title contains one is emailed.
create table public.ebay_part_numbers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  part_number text not null check (char_length(part_number) between 2 and 60),
  -- "SFP-10G-SR" -> "SFP10GSR", so it matches however the seller writes it.
  normalized text generated always as (upper(regexp_replace(part_number, '[^A-Za-z0-9]', '', 'g'))) stored,
  note text check (char_length(note) <= 200),
  max_price numeric(10, 2) check (max_price >= 0),
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index ebay_part_numbers_owner_idx on public.ebay_part_numbers (owner_id, normalized);

-- Email rules. A listing is emailed when it matches any enabled rule; inside a rule every set condition must hold.
create table public.ebay_rules (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  enabled boolean not null default true,
  search_ids uuid[] not null default '{}',   -- empty = every search
  any_words text[] not null default '{}',
  all_words text[] not null default '{}',
  exclude_words text[] not null default '{}',
  min_price numeric(10, 2) check (min_price >= 0),
  max_price numeric(10, 2) check (max_price >= 0),
  include_shipping boolean not null default false,
  buying_options text[] not null default '{}',
  conditions text[] not null default '{}',
  min_seller_feedback numeric(5, 2) check (min_seller_feedback between 0 and 100),
  item_location_country text check (char_length(item_location_country) = 2),
  created_at timestamptz not null default now()
);
create unique index ebay_rules_owner_name_idx on public.ebay_rules (owner_id, lower(name));

-- Every new listing the watcher finds. Kept small (no raw eBay data); the watcher deletes rows after 30 days.
create table public.ebay_listings (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  item_id text not null check (char_length(item_id) <= 100),
  search_id uuid references public.ebay_searches (id) on delete set null,
  search_name text,
  title text not null,
  price numeric(12, 2),
  shipping numeric(12, 2),
  currency text,
  buying_options text[] not null default '{}',
  condition text,
  url text not null check (url ~ '^https://([a-z0-9-]+\.)*ebay\.[a-z.]+/'),
  image_url text,
  seller text,
  seller_feedback numeric(5, 2),
  location text,
  listed_at timestamptz,
  first_seen timestamptz not null default now(),
  baseline boolean not null default false,     -- already listed when the search first ran
  matched_rules text[] not null default '{}',  -- rule names (and "Part number: X") that matched
  emailed_at timestamptz,
  saved boolean not null default false,        -- starred on the web page
  primary key (owner_id, item_id)
);
create index ebay_listings_seen_idx on public.ebay_listings (owner_id, first_seen desc);
create index ebay_listings_search_idx on public.ebay_listings (owner_id, search_id, first_seen desc);


-- Row Level Security: only the eBay account, and only its own rows.
alter table public.ebay_searches enable row level security;
alter table public.ebay_part_numbers enable row level security;
alter table public.ebay_rules enable row level security;
alter table public.ebay_listings enable row level security;

create policy "eBay user reads own searches" on public.ebay_searches
  for select to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user adds searches" on public.ebay_searches
  for insert to authenticated with check (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user updates own searches" on public.ebay_searches
  for update to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()))
  with check (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user deletes own searches" on public.ebay_searches
  for delete to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));

create policy "eBay user reads own part numbers" on public.ebay_part_numbers
  for select to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user adds part numbers" on public.ebay_part_numbers
  for insert to authenticated with check (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user updates own part numbers" on public.ebay_part_numbers
  for update to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()))
  with check (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user deletes own part numbers" on public.ebay_part_numbers
  for delete to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));

create policy "eBay user reads own rules" on public.ebay_rules
  for select to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user adds rules" on public.ebay_rules
  for insert to authenticated with check (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user updates own rules" on public.ebay_rules
  for update to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()))
  with check (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user deletes own rules" on public.ebay_rules
  for delete to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));

-- The watcher logs in as the eBay account, so it saves and cleans up listings through these same rules.
create policy "eBay user reads own listings" on public.ebay_listings
  for select to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user adds listings" on public.ebay_listings
  for insert to authenticated with check (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user updates own listings" on public.ebay_listings
  for update to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()))
  with check (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user deletes own listings" on public.ebay_listings
  for delete to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
