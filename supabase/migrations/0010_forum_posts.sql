-- Forum listings for the eBay Watcher login: "For Sale" threads read from a forum's public RSS feed.
-- The first source is ServeTheHome's "For Sale / For Trade / Want to Buy" forum.
-- Paste this whole file into Supabase > SQL Editor and click Run (after 0009).

-- One row per forum thread. Kept small: title, a short preview and what was picked out of them.
-- Rows older than 90 days are deleted when the feed is checked.
create table public.forum_posts (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source text not null check (source in ('sth')),
  post_id text not null check (char_length(post_id) <= 100),
  title text not null check (char_length(title) <= 300),
  url text not null check (url ~ '^https://forums\.servethehome\.com/'),
  author text check (char_length(author) <= 100),
  kind text check (kind in ('FS', 'WTB', 'FT', 'FREE')),  -- for sale, want to buy, for trade, free
  location text check (char_length(location) <= 80),
  price numeric(12, 2) check (price >= 0),                -- only when the title names one ("- $150")
  preview text check (char_length(preview) <= 400),
  posted_at timestamptz,
  first_seen timestamptz not null default now(),
  matched_parts text[] not null default '{}',             -- watched part numbers found in the title or post
  primary key (owner_id, source, post_id)
);
create index forum_posts_posted_idx on public.forum_posts (owner_id, posted_at desc);

-- When each feed was last checked, so opening the page reads the feed at most every 15 minutes.
create table public.forum_feed_checks (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source text not null check (source in ('sth')),
  checked_at timestamptz not null default now(),
  ok boolean not null default true,
  error text check (char_length(error) <= 300),
  new_posts integer not null default 0,
  primary key (owner_id, source)
);


-- Row Level Security: only the eBay account, and only its own rows.
alter table public.forum_posts enable row level security;
alter table public.forum_feed_checks enable row level security;

create policy "eBay user reads own forum posts" on public.forum_posts
  for select to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user adds forum posts" on public.forum_posts
  for insert to authenticated with check (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user updates own forum posts" on public.forum_posts
  for update to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()))
  with check (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user deletes own forum posts" on public.forum_posts
  for delete to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));

create policy "eBay user reads own feed checks" on public.forum_feed_checks
  for select to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user adds feed checks" on public.forum_feed_checks
  for insert to authenticated with check (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user updates own feed checks" on public.forum_feed_checks
  for update to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()))
  with check (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
create policy "eBay user deletes own feed checks" on public.forum_feed_checks
  for delete to authenticated using (owner_id = (select auth.uid()) and (select public.is_ebay_user()));
