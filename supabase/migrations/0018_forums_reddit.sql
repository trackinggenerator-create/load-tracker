-- Forums tab: posts from Reddit's sale subreddits (r/homelabsales, r/hardwareswap) next to ServeTheHome.
-- Paste this whole file into Supabase > SQL Editor and click Run (after 0017), before adding the Reddit keys.
-- Reddit rows link to https://www.reddit.com/r/<subreddit>/comments/<id>/… Row Level Security is unchanged.

-- Drop the old source and url checks from 0010, whatever Postgres named them.
do $$
declare c record;
begin
  for c in
    select conrelid::regclass as tbl, conname from pg_constraint
    where conrelid in ('public.forum_posts'::regclass, 'public.forum_feed_checks'::regclass) and contype = 'c'
      and (pg_get_constraintdef(oid) like '%source%sth%' or pg_get_constraintdef(oid) like '%url%servethehome%')
  loop
    execute format('alter table %s drop constraint %I', c.tbl, c.conname);
  end loop;
end $$;

alter table public.forum_posts
  add constraint forum_posts_source_check check (source in ('sth', 'reddit'));
alter table public.forum_feed_checks
  add constraint forum_feed_checks_source_check check (source in ('sth', 'reddit'));

alter table public.forum_posts
  add constraint forum_posts_url_check check (
    url ~ '^https://forums\.servethehome\.com/'
    or url ~ '^https://www\.reddit\.com/r/[A-Za-z0-9_]+/comments/[a-z0-9]+/'
  );
