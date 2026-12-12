-- Ignore words for the eBay Watcher login: listings whose title contains one of these words or phrases
-- are hidden on the Alerts and Forums tabs (a listing that matches a watched part number is always shown).
-- Paste this whole file into Supabase > SQL Editor and click Run (after 0011).

create table public.ignore_words (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  word text not null check (char_length(word) between 2 and 40 and word = lower(word)),
  created_at timestamptz not null default now(),
  primary key (owner_id, word)
);

alter table public.ignore_words enable row level security;

create policy "eBay user reads own ignore words" on public.ignore_words
  for select to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user adds ignore words" on public.ignore_words
  for insert to authenticated with check (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user deletes own ignore words" on public.ignore_words
  for delete to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));

-- Starter list for the eBay login, from the noise the first Craigslist alerts brought in
-- (CB radios, security cameras, gaming laptops, office desktops, Nintendo and light switches).
-- Same list as recommendedIgnoreWords in src/lib/ignore-words.ts; remove any on the Ignore words tab.
insert into public.ignore_words (owner_id, word)
select u.id, w.word
from auth.users u
cross join unnest(array[
  'laptop', 'notebook', 'chromebook', 'macbook', 'imac', 'ipad', 'tablet', 'ultrabook',
  'thinkpad', 'latitude', 'elitebook', 'zbook', 'surface pro',
  'gaming pc', 'gaming laptop', 'optiplex', 'all-in-one',
  'cb', 'walkie talkie', 'ham radio', 'two-way radio', 'yaesu', 'baofeng', 'security camera', 'x10', 'vcr',
  'nintendo', 'light switch', 'dimmer', 'toggle switch', 'transfer switch',
  'for parts', 'parts only', 'not working', 'broken'
]) as w (word)
where u.raw_app_meta_data ->> 'role' = 'ebay'
on conflict do nothing;
