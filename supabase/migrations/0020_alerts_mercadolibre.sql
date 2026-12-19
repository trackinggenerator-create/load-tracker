-- Mercado Libre México listings on the Alerts tab, found by the scheduled check through Mercado Libre's API
-- (it sends no alert emails). Paste this whole file into Supabase > SQL Editor and click Run (after 0019).

-- alert_listings: allow the new source and links on mercadolibre.com.mx.
alter table public.alert_listings drop constraint if exists alert_listings_source_check;
alter table public.alert_listings
  add constraint alert_listings_source_check check (source in ('govdeals', 'craigslist', 'ebay', 'mercadolibre'));

alter table public.alert_listings drop constraint if exists alert_listings_url_check;
alter table public.alert_listings
  add constraint alert_listings_url_check check (
    url ~ '^https://([a-z0-9-]+\.)*(govdeals\.com|craigslist\.org)/'
    or url ~ '^https://www\.ebay\.com/itm/[0-9]+$'
    or url ~ '^https://([a-z0-9-]+\.)*mercadolibre\.com\.mx/'
  );

-- When Mercado Libre was last searched for each eBay account, and how it went. Written only by the scheduled
-- check (secret key); the eBay account can read its own row for the status line on the Alerts tab.
create table public.mercadolibre_checks (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  checked_at timestamptz not null default now(),
  ok boolean not null default true,
  error text check (char_length(error) <= 300),
  new_listings integer not null default 0
);

alter table public.mercadolibre_checks enable row level security;

create policy "eBay user reads own Mercado Libre check" on public.mercadolibre_checks
  for select to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
