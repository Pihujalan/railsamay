-- Three more real trains that call at Jaipur. Halts and times from confirmtkt.com and
-- trainspnrstatus.com schedule pages, read 2026-12-22; the admin timetable load then replaces
-- them with RailRadar's copy. Safe to run more than once, before or after schema.sql.

-- Columns added after the first schema.sql, so this file works on an older database too.
alter table public.history_runs add column if not exists synthetic boolean not null default false;
alter table public.profiles add column if not exists demo boolean not null default false;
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

select public.ensure_runs();
select number, name, (select count(*) from public.train_stops s where s.train = t.number) as halts from public.trains t order by number;
