-- RailSamay database: tables, permissions (Row Level Security) and real timetable seed.
-- Paste this whole file into the Supabase SQL Editor and press Run, once.

create extension if not exists pgcrypto;

-- ---------- Reference data (real timetables) ----------
create table if not exists public.stations (
  code text primary key,
  name text not null,
  lat double precision,
  lng double precision
);

create table if not exists public.trains (
  number text primary key,
  name text not null,
  return_train text,
  min_turnaround int not null default 60,      -- minutes needed before the return train can leave
  source text not null,                        -- where the timetable came from
  fetched_at timestamptz not null default now()
);

create table if not exists public.train_stops (
  train text not null references public.trains(number) on delete cascade,
  seq int not null,
  station text not null references public.stations(code),
  day int not null default 1,
  sched_arr int,                               -- minutes after 00:00 IST on day 1; null at origin
  sched_dep int,                               -- null at destination
  km int,
  platform text,
  min_dwell int not null default 2,
  primary key (train, seq)
);

create table if not exists public.train_runs (
  id uuid primary key default gen_random_uuid(),
  train text not null references public.trains(number) on delete cascade,
  run_date date not null,                      -- date the train leaves its origin (IST)
  status text not null default 'scheduled' check (status in ('scheduled','running','completed','cancelled','diverted')),
  exception text,
  feed_checked_at timestamptz,
  kind text not null default 'live' check (kind in ('live','replay')),
  owner uuid references auth.users(id) on delete cascade,   -- replays belong to one reviewer
  replay_of date,                                           -- the real past run being replayed
  created_at timestamptz not null default now(),
  check ((kind = 'live' and owner is null) or (kind = 'replay' and owner is not null and replay_of is not null))
);
create unique index if not exists one_live_run on public.train_runs(train, run_date) where kind = 'live';

-- ---------- Facts: real reported times (append-only) ----------
create table if not exists public.run_events (
  id bigserial primary key,
  run_id uuid not null references public.train_runs(id) on delete cascade,
  seq int not null,
  kind text not null check (kind in ('arr','dep')),
  actual_at timestamptz not null,
  source text not null check (source in ('station_master','live_feed')),
  reason text,
  note text,
  entered_by uuid references auth.users(id),
  entered_at timestamptz not null default now(),
  replaces bigint references public.run_events(id)
);
create index if not exists run_events_run on public.run_events(run_id);
create unique index if not exists run_events_feed_once on public.run_events(run_id, seq, kind) where source = 'live_feed';

-- ---------- Real history (from past runs) ----------
create table if not exists public.history_runs (
  train text not null references public.trains(number) on delete cascade,
  run_date date not null,
  seq int not null,
  arr_delay int,
  dep_delay int,
  primary key (train, run_date, seq)
);
-- Labelled synthetic runs fill in only where real history is thin; never used in the accuracy check.
alter table public.history_runs add column if not exists synthetic boolean not null default false;
create table if not exists public.stretch_stats (
  train text not null references public.trains(number) on delete cascade,
  from_seq int not null,
  median_run int not null,
  samples int not null,
  primary key (train, from_seq)
);
create table if not exists public.halt_stats (
  train text not null references public.trains(number) on delete cascade,
  seq int not null,
  median_delay int not null,
  p25 int not null,
  p75 int not null,
  samples int not null,
  primary key (train, seq)
);

-- ---------- People and permissions ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  role text not null default 'passenger' check (role in ('passenger','station_master','supervisor','admin'))
);
-- Shared one-click reviewer accounts: real accounts, but their reports go only on their own replays,
-- so a reviewer's test delay can never reach real passengers on a live train.
alter table public.profiles add column if not exists demo boolean not null default false;
create table if not exists public.station_assignments (
  user_id uuid not null references public.profiles(id) on delete cascade,
  station text not null references public.stations(code),
  primary key (user_id, station)
);
create table if not exists public.role_requests (
  id bigserial primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  station text not null references public.stations(code),
  employee_id text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  decided_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

-- ---------- Alerts ----------
create table if not exists public.saved_trips (
  id bigserial primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  run_id uuid not null references public.train_runs(id) on delete cascade,
  dest_seq int not null,
  last_alerted_eta int,
  last_alerted_at timestamptz,
  near_alert_sent boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, run_id, dest_seq)
);
create table if not exists public.notifications (
  id bigserial primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  trip_id bigint references public.saved_trips(id) on delete cascade,
  title text not null,
  body text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create table if not exists public.push_subscriptions (
  id bigserial primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null
);
create table if not exists public.backtest (
  train text not null references public.trains(number) on delete cascade,
  method text not null,                 -- 'carry_forward' or 'railsamay'
  mae numeric not null,                 -- mean absolute error at the destination, minutes
  runs int not null,
  computed_at timestamptz not null default now(),
  primary key (train, method)
);
alter table public.backtest add column if not exists within_10 int;      -- % of test runs predicted within 10 min
alter table public.backtest add column if not exists train_runs int;     -- earlier runs used to build the model
-- What we predicted for a halt just before its real time arrived (predicted vs actual).
create table if not exists public.prediction_log (
  id bigserial primary key,
  run_id uuid not null references public.train_runs(id) on delete cascade,
  seq int not null,
  kind text not null check (kind in ('arr','dep')),
  predicted_at timestamptz,
  actual_at timestamptz not null,
  logged_at timestamptz not null default now()
);
create table if not exists public.api_usage (
  month text primary key,
  used int not null default 0
);

-- ---------- Helper functions ----------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin')
$$;

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid()
$$;

create or replace function public.sees_replay(p_owner uuid) returns boolean
language sql stable security definer set search_path = public as $$
  -- A replay is visible to its owner, and the one-click reviewer accounts share theirs with each other,
  -- so a reviewer can watch a journey as the passenger and report on it as station staff.
  select p_owner = auth.uid()
      or (coalesce((select demo from public.profiles where id = auth.uid()), false)
          and coalesce((select demo from public.profiles where id = p_owner), false))
$$;

-- Who may add a time at halt p_seq of run p_run:
--   live runs:   admin or supervisor anywhere; a station master only at their assigned stations
--   replay runs: the reviewer who owns the replay (reviewer accounts share theirs), staff role only (same station rule)
--   one-click reviewer accounts (profiles.demo): replays only, never live runs
create or replace function public.can_report(p_run uuid, p_seq int) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.train_runs r
    join public.train_stops s on s.train = r.train and s.seq = p_seq
    where r.id = p_run
      and (r.kind = 'live' or public.sees_replay(r.owner))
      and not (r.kind = 'live' and coalesce((select p.demo from public.profiles p where p.id = auth.uid()), false))
      and (
        public.my_role() in ('admin','supervisor')
        or (public.my_role() = 'station_master'
            and exists (select 1 from public.station_assignments a where a.user_id = auth.uid() and a.station = s.station))
      )
  )
$$;

-- Creates today's and yesterday's runs (IST) so overnight trains are covered.
create or replace function public.ensure_runs() returns void
language sql security definer set search_path = public as $$
  insert into public.train_runs (train, run_date)
  select t.number, d.day
  from public.trains t
  cross join (values ((now() at time zone 'Asia/Kolkata')::date),
                     ((now() at time zone 'Asia/Kolkata')::date - 1)) as d(day)
  where not exists (select 1 from public.train_runs r where r.train = t.number and r.run_date = d.day and r.kind = 'live')
$$;

create or replace function public.bump_api_usage(p_month text, p_cap int) returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  insert into public.api_usage (month, used) values (p_month, 0) on conflict (month) do nothing;
  update public.api_usage set used = used + 1 where month = p_month and used < p_cap returning used into v;
  return coalesce(v, -1);   -- -1 means the cap is reached
end $$;
-- Explicit grants, because newer Supabase projects no longer expose new tables to the API by default.
-- Row Level Security (enabled on every table below) still decides which rows each user can touch.
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
grant execute on function public.is_admin(), public.my_role(), public.can_report(uuid, int), public.ensure_runs(), public.sees_replay(uuid) to authenticated, service_role;
grant execute on function public.bump_api_usage(text, int) to service_role;
revoke execute on function public.bump_api_usage(text, int) from public, anon, authenticated;

-- ---------- Row Level Security ----------
alter table public.stations enable row level security;
alter table public.trains enable row level security;
alter table public.train_stops enable row level security;
alter table public.train_runs enable row level security;
alter table public.run_events enable row level security;
alter table public.history_runs enable row level security;
alter table public.stretch_stats enable row level security;
alter table public.halt_stats enable row level security;
alter table public.profiles enable row level security;
alter table public.station_assignments enable row level security;
alter table public.role_requests enable row level security;
alter table public.saved_trips enable row level security;
alter table public.notifications enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.api_usage enable row level security;
alter table public.backtest enable row level security;
alter table public.prediction_log enable row level security;
drop policy if exists read_predlog on public.prediction_log;
create policy read_predlog on public.prediction_log for select to authenticated
  using (exists (select 1 from public.train_runs r where r.id = run_id));
drop policy if exists read_backtest on public.backtest;
create policy read_backtest on public.backtest for select to authenticated using (true);

-- Signed-in users read reference data and reports. Writes to reference data: server only.
drop policy if exists read_stations on public.stations;
create policy read_stations on public.stations for select to authenticated using (true);
drop policy if exists read_trains on public.trains;
create policy read_trains on public.trains for select to authenticated using (true);
drop policy if exists read_stops on public.train_stops;
create policy read_stops on public.train_stops for select to authenticated using (true);
-- Live runs are public to signed-in users; a replay is visible only to the reviewer who made it.
drop policy if exists read_runs on public.train_runs;
create policy read_runs on public.train_runs for select to authenticated using (kind = 'live' or public.sees_replay(owner) or public.is_admin());
drop policy if exists make_replay on public.train_runs;
create policy make_replay on public.train_runs for insert to authenticated with check (kind = 'replay' and owner = auth.uid());
drop policy if exists reset_replay on public.train_runs;
create policy reset_replay on public.train_runs for delete to authenticated using (kind = 'replay' and owner = auth.uid());
drop policy if exists read_history on public.history_runs;
create policy read_history on public.history_runs for select to authenticated using (true);
drop policy if exists read_stretch on public.stretch_stats;
create policy read_stretch on public.stretch_stats for select to authenticated using (true);
drop policy if exists read_haltstats on public.halt_stats;
create policy read_haltstats on public.halt_stats for select to authenticated using (true);

drop policy if exists read_events on public.run_events;
create policy read_events on public.run_events for select to authenticated
  using (exists (select 1 from public.train_runs r where r.id = run_id));
-- The key rule: only a station master assigned to that station (or an admin) can add a time.
drop policy if exists report_own_station on public.run_events;
create policy report_own_station on public.run_events for insert to authenticated
  with check (source = 'station_master' and entered_by = auth.uid() and public.can_report(run_id, seq));
-- No update or delete policies: reports are append-only; corrections are new rows.

drop policy if exists own_profile on public.profiles;
create policy own_profile on public.profiles for select to authenticated using (id = auth.uid() or public.is_admin());
drop policy if exists admin_sets_role on public.profiles;
create policy admin_sets_role on public.profiles for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists see_assignments on public.station_assignments;
create policy see_assignments on public.station_assignments for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists admin_assigns on public.station_assignments;
create policy admin_assigns on public.station_assignments for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists ask_role on public.role_requests;
create policy ask_role on public.role_requests for insert to authenticated with check (user_id = auth.uid() and status = 'pending' and decided_by is null);
drop policy if exists see_requests on public.role_requests;
create policy see_requests on public.role_requests for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists admin_decides on public.role_requests;
create policy admin_decides on public.role_requests for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists own_trips on public.saved_trips;
create policy own_trips on public.saved_trips for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists own_notifications on public.notifications;
create policy own_notifications on public.notifications for select to authenticated using (user_id = auth.uid());
drop policy if exists read_own_notifications on public.notifications;
create policy read_own_notifications on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists own_push on public.push_subscriptions;
create policy own_push on public.push_subscriptions for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists admin_usage on public.api_usage;
create policy admin_usage on public.api_usage for select to authenticated using (public.is_admin());

-- Live screens: push new reports and alerts to open browsers.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.run_events; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.notifications; exception when duplicate_object then null; end;
  end if;
end $$;

-- ---------- Seed: real current timetables (replaced by RailRadar when an admin presses Load trains) ----------
insert into public.stations (code, name) values
  ('AII', 'Ajmer Jn'),
  ('AKV', 'Ankleshwar Jn'),
  ('AWR', 'Alwar'),
  ('BKI', 'Bandikui Jn'),
  ('BRC', 'Vadodara Jn'),
  ('BVI', 'Borivali'),
  ('BWM', 'Bhawani Mandi'),
  ('CMU', 'Chau Mahla'),
  ('DEC', 'Delhi Cantt'),
  ('DHD', 'Dahod'),
  ('DOZ', 'Daurai'),
  ('DPA', 'Durgapura'),
  ('GADJ', 'Gandhinagar Jaipur'),
  ('GGN', 'Gurgaon'),
  ('JP', 'Jaipur'),
  ('KOTA', 'Kota Jn'),
  ('KSG', 'Kishangarh'),
  ('MGN', 'Meghnagar'),
  ('MMCT', 'Mumbai Central'),
  ('NAD', 'Nagda Jn'),
  ('NDLS', 'New Delhi'),
  ('RE', 'Rewari'),
  ('RMA', 'Ramganj Mandi'),
  ('RTM', 'Ratlam Jn'),
  ('SGZ', 'Shamgarh'),
  ('ST', 'Surat'),
  ('SVA', 'Suwasra'),
  ('SWM', 'Sawai Madhopur'),
  ('VAPI', 'Vapi'),
  ('VMA', 'Vikramgarh Alot')
on conflict (code) do nothing;

insert into public.trains (number, name, return_train, source) values
  ('12015', 'Ajmer Shatabdi', '12016', 'etrain.info schedule page, read 2026-12-22 (cross-check copy)'),
  ('12016', 'Ajmer Shatabdi', '12015', 'etrain.info schedule page, read 2026-12-22 (cross-check copy)'),
  ('12956', 'Jaipur - Mumbai Central SF Express', null, 'etrain.info schedule page, read 2026-12-22 (cross-check copy)')
on conflict (number) do nothing;

insert into public.train_stops (train, seq, station, day, sched_arr, sched_dep, km) values
  ('12015', 1, 'NDLS', 1, null, 370, 0),
  ('12015', 2, 'DEC', 1, 398, 400, 16),
  ('12015', 3, 'GGN', 1, 416, 418, 32),
  ('12015', 4, 'RE', 1, 465, 467, 84),
  ('12015', 5, 'AWR', 1, 512, 515, 158),
  ('12015', 6, 'BKI', 1, 559, 561, 218),
  ('12015', 7, 'GADJ', 1, 616, 619, 303),
  ('12015', 8, 'JP', 1, 635, 645, 309),
  ('12015', 9, 'KSG', 1, 723, 725, 418),
  ('12015', 10, 'AII', 1, 770, 780, 443),
  ('12015', 11, 'DOZ', 1, 815, null, 450),
  ('12016', 1, 'DOZ', 1, null, 915, 0),
  ('12016', 2, 'AII', 1, 940, 950, 8),
  ('12016', 3, 'KSG', 1, 975, 977, 33),
  ('12016', 4, 'JP', 1, 1045, 1055, 142),
  ('12016', 5, 'GADJ', 1, 1066, 1069, 148),
  ('12016', 6, 'BKI', 1, 1127, 1129, 233),
  ('12016', 7, 'AWR', 1, 1174, 1177, 293),
  ('12016', 8, 'RE', 1, 1240, 1242, 367),
  ('12016', 9, 'GGN', 1, 1282, 1284, 418),
  ('12016', 10, 'DEC', 1, 1301, 1303, 435),
  ('12016', 11, 'NDLS', 1, 1350, null, 450),
  ('12956', 1, 'JP', 1, null, 840, 0),
  ('12956', 2, 'DPA', 1, 849, 852, 8),
  ('12956', 3, 'SWM', 1, 950, 965, 132),
  ('12956', 4, 'KOTA', 1, 1030, 1040, 240),
  ('12956', 5, 'RMA', 1, 1083, 1085, 312),
  ('12956', 6, 'BWM', 1, 1103, 1105, 340),
  ('12956', 7, 'SGZ', 1, 1128, 1130, 373),
  ('12956', 8, 'SVA', 1, 1143, 1145, 387),
  ('12956', 9, 'CMU', 1, 1158, 1160, 402),
  ('12956', 10, 'VMA', 1, 1183, 1185, 425),
  ('12956', 11, 'NAD', 1, 1235, 1237, 465),
  ('12956', 12, 'RTM', 1, 1270, 1280, 506),
  ('12956', 13, 'MGN', 1, 1341, 1343, 586),
  ('12956', 14, 'DHD', 1, 1367, 1369, 619),
  ('12956', 15, 'BRC', 2, 1496, 1506, 767),
  ('12956', 16, 'AKV', 2, 1559, 1561, 847),
  ('12956', 17, 'ST', 2, 1608, 1613, 896),
  ('12956', 18, 'VAPI', 2, 1678, 1680, 989),
  ('12956', 19, 'BVI', 2, 1787, 1790, 1129),
  ('12956', 20, 'MMCT', 2, 1855, null, 1159)
on conflict (train, seq) do nothing;

select public.ensure_runs();

-- Three more real trains that call at Jaipur. Halts and times from confirmtkt.com and
-- trainspnrstatus.com schedule pages, read 2026-12-22; the admin timetable load then replaces
-- them with RailRadar's copy. Safe to run more than once.
insert into public.stations (code, name) values
  ('DEE', 'Delhi Sarai Rohilla'), ('DO', 'Dausa'), ('FA', 'Falna'), ('ABR', 'Abu Road'),
  ('PNU', 'Palanpur Jn'), ('MSH', 'Mahesana Jn'), ('SBIB', 'Sabarmati'),
  ('JP', 'Jaipur'), ('GADJ', 'Gandhinagar Jaipur'), ('AWR', 'Alwar'), ('GGN', 'Gurgaon'),
  ('DEC', 'Delhi Cantt'), ('NDLS', 'New Delhi'), ('AII', 'Ajmer Jn')
on conflict (code) do nothing;

insert into public.trains (number, name, return_train, source) values
  ('12985', 'Jaipur - Delhi Sarai Rohilla AC Double Decker', null, 'confirmtkt.com schedule page, read 2026-12-22'),
  ('12986', 'Delhi Sarai Rohilla - Jaipur AC Double Decker', '12985', 'trainspnrstatus.com schedule page, read 2026-12-22'),
  ('12958', 'Swarna Jayanti Rajdhani (New Delhi - Ahmedabad)', null, 'confirmtkt.com schedule page, read 2026-12-22')
on conflict (number) do nothing;

-- Times are minutes after 00:00 IST on the start day (day 2 adds 1440).
insert into public.train_stops (train, seq, station, day, sched_arr, sched_dep) values
  ('12985', 1, 'JP', 1, null, 345), ('12985', 2, 'GADJ', 1, 352, 355), ('12985', 3, 'DO', 1, 395, 397),
  ('12985', 4, 'AWR', 1, 458, 461), ('12985', 5, 'GGN', 1, 576, 578), ('12985', 6, 'DEC', 1, 593, 595),
  ('12985', 7, 'DEE', 1, 625, null),
  ('12986', 1, 'DEE', 1, null, 1045), ('12986', 2, 'DEC', 1, 1060, 1062), ('12986', 3, 'GGN', 1, 1078, 1080),
  ('12986', 4, 'AWR', 1, 1179, 1182), ('12986', 5, 'DO', 1, 1237, 1239), ('12986', 6, 'GADJ', 1, 1283, 1286),
  ('12986', 7, 'JP', 1, 1320, null),
  ('12958', 1, 'NDLS', 1, null, 1195), ('12958', 2, 'DEC', 1, 1223, 1225), ('12958', 3, 'GGN', 1, 1241, 1243),
  ('12958', 4, 'JP', 1, 1425, 1435), ('12958', 5, 'AII', 2, 1535, 1540), ('12958', 6, 'FA', 2, 1668, 1670),
  ('12958', 7, 'ABR', 2, 1733, 1740), ('12958', 8, 'PNU', 2, 1790, 1792), ('12958', 9, 'MSH', 2, 1838, 1840),
  ('12958', 10, 'SBIB', 2, 1925, null)
on conflict (train, seq) do nothing;


-- One row per past run (not per halt): fast, and stays under the API's 1000-row limit.
create or replace view public.history_dates with (security_invoker = true) as
  select train, run_date, bool_or(synthetic) as synthetic from public.history_runs group by train, run_date;
grant select on public.history_dates to authenticated, service_role;

-- Check: should show 6 trains and their stops.
select (select count(*) from public.trains) as trains, (select count(*) from public.train_stops) as stops, (select count(*) from public.train_runs) as runs;
