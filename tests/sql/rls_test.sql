\set ON_ERROR_STOP on
-- Three real-style users
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-00000000000a','admin@test'),
 ('00000000-0000-0000-0000-00000000000b','updater@test'),
 ('00000000-0000-0000-0000-00000000000c','passenger@test');
update public.profiles set role='admin' where email='admin@test';
update public.profiles set role='station_master' where email='updater@test';
insert into public.station_assignments values ('00000000-0000-0000-0000-00000000000b','JP');
select count(*) as runs from public.train_runs;

set role authenticated;
-- Updater at Jaipur can report Jaipur on 12015
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.run_events (run_id, seq, kind, actual_at, source, reason, entered_by)
select id, 8, 'arr', now(), 'station_master', 'Signal failure', '00000000-0000-0000-0000-00000000000b' from public.train_runs where train='12015' limit 1;
\echo 'OK: Jaipur updater wrote Jaipur'
-- Updater cannot report Ajmer (seq 10)
do $$ begin
  insert into public.run_events (run_id, seq, kind, actual_at, source, entered_by)
  select id, 10, 'arr', now(), 'station_master', '00000000-0000-0000-0000-00000000000b' from public.train_runs where train='12015' limit 1;
  raise exception 'FAIL: Ajmer write was allowed';
exception when insufficient_privilege then raise notice 'OK: Ajmer write refused';
end $$;
-- Updater cannot fake a live feed row
do $$ begin
  insert into public.run_events (run_id, seq, kind, actual_at, source, entered_by)
  select id, 8, 'arr', now(), 'live_feed', '00000000-0000-0000-0000-00000000000b' from public.train_runs where train='12015' limit 1;
  raise exception 'FAIL: feed impersonation allowed';
exception when insufficient_privilege then raise notice 'OK: feed impersonation refused';
end $$;
-- Updater cannot delete or edit reports (append-only)
update public.run_events set reason='edited';
delete from public.run_events;
reset role;
select count(*) as events_after_edit_attempts, max(reason) as reason from public.run_events;
set role authenticated;
-- Passenger cannot write any report or promote themselves
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  insert into public.run_events (run_id, seq, kind, actual_at, source, entered_by)
  select id, 8, 'arr', now(), 'station_master', '00000000-0000-0000-0000-00000000000c' from public.train_runs where train='12015' limit 1;
  raise exception 'FAIL: passenger write allowed';
exception when insufficient_privilege then raise notice 'OK: passenger write refused';
end $$;
update public.profiles set role='admin' where id='00000000-0000-0000-0000-00000000000c';
do $$ begin
  insert into public.station_assignments values ('00000000-0000-0000-0000-00000000000c','AII');
  raise exception 'FAIL: self-assignment allowed';
exception when insufficient_privilege then raise notice 'OK: self-assignment refused';
end $$;
insert into public.role_requests (user_id, station, employee_id) values ('00000000-0000-0000-0000-00000000000c','AII','EMP1');
\echo 'OK: passenger can request a role'
select count(*) as visible_profiles from public.profiles;
-- Admin can write any station
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.run_events (run_id, seq, kind, actual_at, source, entered_by)
select id, 10, 'arr', now(), 'station_master', '00000000-0000-0000-0000-00000000000a' from public.train_runs where train='12015' limit 1;
\echo 'OK: admin can correct any station'
reset role;
select role from public.profiles where email='passenger@test';
-- Supervisor can report any station on live runs
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000d','supervisor@test'),('00000000-0000-0000-0000-00000000000e','reviewer2@test');
update public.profiles set role='supervisor' where email in ('supervisor@test','reviewer2@test');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
insert into public.run_events (run_id, seq, kind, actual_at, source, entered_by)
select id, 5, 'arr', now(), 'station_master', '00000000-0000-0000-0000-00000000000d' from public.train_runs where train='12015' and kind='live' limit 1;
\echo 'OK: supervisor wrote Alwar'
-- Supervisor makes a private replay and reports on it
insert into public.train_runs (train, run_date, kind, owner, replay_of) values ('12015', current_date, 'replay', '00000000-0000-0000-0000-00000000000d', current_date - 3);
insert into public.run_events (run_id, seq, kind, actual_at, source, entered_by)
select id, 5, 'arr', now(), 'station_master', '00000000-0000-0000-0000-00000000000d' from public.train_runs where kind='replay' limit 1;
\echo 'OK: reviewer wrote on own replay'
-- A second reviewer cannot see or write the first reviewer's replay
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000e';
select count(*) as replays_seen_by_other_reviewer from public.train_runs where kind='replay';
do $$ declare rid uuid; begin
  reset role; select id into rid from public.train_runs where kind='replay' limit 1; set role authenticated;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000e', false);
  insert into public.run_events (run_id, seq, kind, actual_at, source, entered_by) values (rid, 6, 'arr', now(), 'station_master', '00000000-0000-0000-0000-00000000000e');
  raise exception 'FAIL: other reviewer wrote on a replay';
exception when insufficient_privilege then raise notice 'OK: other reviewer refused';
end $$;
-- Reset deletes only own replay
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
delete from public.train_runs;  -- RLS limits this to own replays
reset role;
select kind, count(*) from public.train_runs group by kind order by kind;
-- One-click reviewer station master (demo): refused on live runs, allowed on own replay
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000f','demo-sm@test');
update public.profiles set role='station_master', demo=true where email='demo-sm@test';
insert into public.station_assignments values ('00000000-0000-0000-0000-00000000000f','JP');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000f';
do $$ begin
  insert into public.run_events (run_id, seq, kind, actual_at, source, entered_by)
  select id, 8, 'arr', now(), 'station_master', '00000000-0000-0000-0000-00000000000f' from public.train_runs where train='12015' and kind='live' limit 1;
  raise exception 'FAIL: demo account wrote on a live run';
exception when insufficient_privilege then raise notice 'OK: demo account refused on live run';
end $$;
insert into public.train_runs (train, run_date, kind, owner, replay_of) values ('12015', current_date, 'replay', '00000000-0000-0000-0000-00000000000f', current_date - 4);
insert into public.run_events (run_id, seq, kind, actual_at, source, entered_by)
select id, 8, 'arr', now(), 'station_master', '00000000-0000-0000-0000-00000000000f' from public.train_runs where kind='replay' and owner='00000000-0000-0000-0000-00000000000f' limit 1;
\echo 'OK: demo account wrote on its own replay'
-- A demo account cannot clear its own demo flag
update public.profiles set demo=false where id='00000000-0000-0000-0000-00000000000f';
reset role;
select demo as demo_flag_still_set from public.profiles where email='demo-sm@test';
-- Reviewer accounts share replays: a demo passenger sees the demo station master's replay and can watch it,
-- a demo supervisor can report on it, a regular user still sees nothing.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000010','demo-p@test'),('00000000-0000-0000-0000-000000000011','demo-sv@test');
update public.profiles set demo=true where email='demo-p@test';
update public.profiles set role='supervisor', demo=true where email='demo-sv@test';
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000010';
select count(*) as shared_replays_seen_by_demo_passenger from public.train_runs where kind='replay';
insert into public.saved_trips (user_id, run_id, dest_seq)
select '00000000-0000-0000-0000-000000000010', id, 11 from public.train_runs where kind='replay' limit 1;
\echo 'OK: demo passenger watches a shared replay'
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
insert into public.run_events (run_id, seq, kind, actual_at, source, entered_by)
select id, 9, 'arr', now(), 'station_master', '00000000-0000-0000-0000-000000000011' from public.train_runs where kind='replay' limit 1;
\echo 'OK: demo supervisor reported on a shared replay'
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000e';
select count(*) as replays_seen_by_regular_user from public.train_runs where kind='replay';
reset role;
