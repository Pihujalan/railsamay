-- RailSamay: let the three one-click reviewer accounts share replays, so a reviewer can watch a
-- journey as the passenger and report on it as station staff. Safe to run more than once.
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

grant execute on function public.sees_replay(uuid) to authenticated, service_role;
drop policy if exists read_runs on public.train_runs;
create policy read_runs on public.train_runs for select to authenticated using (kind = 'live' or public.sees_replay(owner) or public.is_admin());
select 'shared replays on' as result;
