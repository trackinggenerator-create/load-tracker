-- eBay saved-search alert emails feed the Alerts tab too (after GovDeals and Craigslist).
-- Paste this whole file into Supabase > SQL Editor and click Run (after 0015).
-- Each eBay row links to https://www.ebay.com/itm/<item number>. Row Level Security is unchanged.

-- Drop the old source and url checks from 0011, whatever Postgres named them.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.alert_listings'::regclass and contype = 'c'
      and (pg_get_constraintdef(oid) like '%source%govdeals%' or pg_get_constraintdef(oid) like '%url%craigslist%')
  loop
    execute format('alter table public.alert_listings drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.alert_listings
  add constraint alert_listings_source_check check (source in ('govdeals', 'craigslist', 'ebay'));

alter table public.alert_listings
  add constraint alert_listings_url_check check (
    url ~ '^https://([a-z0-9-]+\.)*(govdeals\.com|craigslist\.org)/'
    or url ~ '^https://www\.ebay\.com/itm/[0-9]+$'
  );
