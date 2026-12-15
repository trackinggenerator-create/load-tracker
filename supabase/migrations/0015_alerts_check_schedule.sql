-- Alerts tab: read the alert emails every 10 minutes, even when nobody has the tab open.
-- Paste this whole file into Supabase > SQL Editor and click Run (after 0014).
--
-- The database's scheduler (pg_cron) calls the site's /api/alerts/check every 10 minutes (pg_net).
-- The call carries a random token that is made here and kept in Supabase Vault; the site checks it with
-- alerts_check_token_ok() below, so the token is never copied into the app, Vercel or anywhere else.
-- No new table, so no new Row Level Security: the site reads and saves with the rules from 0011.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- The token: 64 random hex characters, made once. Running this file again keeps the same token.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'alerts_check_token') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'alerts_check_token',
      'Bearer token for the site''s /api/alerts/check (scheduled alert email check)'
    );
  end if;
end $$;

-- True when the token matches. Only the site's secret key (service_role) may ask.
create or replace function public.alerts_check_token_ok(token text) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from vault.decrypted_secrets
    where name = 'alerts_check_token' and decrypted_secret = token
  )
$$;
revoke all on function public.alerts_check_token_ok(text) from public, anon, authenticated;
grant execute on function public.alerts_check_token_ok(text) to service_role;

-- Every 10 minutes. Scheduling the same name again replaces the job, so this file can be run twice.
select cron.schedule(
  'read-alert-emails',
  '*/10 * * * *',
  $job$
  select net.http_post(
    url := 'https://load-tracker-gilt.vercel.app/api/alerts/check',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'alerts_check_token')
    ),
    timeout_milliseconds := 10000
  );
  $job$
);

-- To stop it: select cron.unschedule('read-alert-emails');
-- To see recent runs: select status, return_message, start_time from cron.job_run_details order by start_time desc limit 10;
