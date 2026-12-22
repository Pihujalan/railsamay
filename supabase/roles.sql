-- Run AFTER schema.sql, and after you have added the four users in
-- Supabase > Authentication > Users > Add user (tick "Auto confirm user").
-- Replace the four emails below with the ones you created. Run it again any time; it is safe.

update public.profiles set role = 'admin'          where email = 'ADMIN_EMAIL_HERE';
update public.profiles set role = 'passenger'      where email = 'PASSENGER_EMAIL_HERE';
update public.profiles set role = 'station_master' where email = 'STATION_MASTER_EMAIL_HERE';
update public.profiles set role = 'supervisor'     where email = 'SUPERVISOR_EMAIL_HERE';

-- The station master may report only at Jaipur (JP). The supervisor needs no assignment.
insert into public.station_assignments (user_id, station)
select id, 'JP' from public.profiles where email = 'STATION_MASTER_EMAIL_HERE'
on conflict do nothing;

-- The one-click reviewer accounts (passenger, station master, supervisor) report only on their own replays.
-- Admin is not a one-click account.
update public.profiles set demo = (email in ('PASSENGER_EMAIL_HERE', 'STATION_MASTER_EMAIL_HERE', 'SUPERVISOR_EMAIL_HERE'));

-- Check: you should see four rows with the right roles.
select email, role, demo,
  (select string_agg(station, ',') from public.station_assignments a where a.user_id = p.id) as stations
from public.profiles p order by role;
