-- Run AFTER the app is live on Vercel. Pulls fresh live times every hour.
-- Replace YOUR_APP_URL (e.g. https://railsamay.vercel.app) and YOUR_CRON_SECRET
-- (the same value you put in Vercel as CRON_SECRET).
-- Hourly x 2 live trains (12015, 12016) is about 16 RailRadar calls a day. The history load uses
-- about 90 once. The app itself stops at RAILRADAR_MONTHLY_CAP (450), so the free plan is never exceeded.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('railsamay-import') where exists (select 1 from cron.job where jobname = 'railsamay-import');

select cron.schedule('railsamay-import', '0 * * * *', $$
  select net.http_post(
    url := 'YOUR_APP_URL/api/cron/import',
    headers := jsonb_build_object('Authorization', 'Bearer YOUR_CRON_SECRET', 'Content-Type', 'application/json'),
    body := '{}'::jsonb
  );
$$);

-- New runs for each day
select cron.unschedule('railsamay-runs') where exists (select 1 from cron.job where jobname = 'railsamay-runs');
select cron.schedule('railsamay-runs', '35 18 * * *', $$ select public.ensure_runs(); $$);  -- 00:05 IST
