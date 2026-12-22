# RailSamay

Train delay tracker for Indian Railways that explains *why* a train is late, station by station.
Built for the Atobic Forward Deployed Engineer assignment (Dec 2026).

- **Passenger:** pick a train and destination, see scheduled vs expected arrival, tap the delay to see what caused it, get alerts when the ETA moves.
- **Station master:** enter the real arrival and departure at their own station (one tap for "now"). The app recalculates every later station and alerts passengers who saved that trip.
- **Supervisor:** can report at any station. **Admin:** approves station master requests and loads data.

## Data (real, no made-up delays)

| What | Source | Licence / cost |
|---|---|---|
| Current timetables 12015, 12016, 12956, 12985, 12986, 12958 (all call at Jaipur) | etrain.info, confirmtkt.com and trainspnrstatus.com cross-checks (Dec 22, 2026), then RailRadar | seeded once in `supabase/schema.sql` |
| Live and past 28 days of real times | RailRadar API (crowd-sourced GPS, not official NTES) | free plan, 500 requests a month, no overage charges |
| Weather at each halt (context only) | Open-Meteo archive | free, CC BY 4.0 |

NTES and IRCTC have no public API, so they are not used. A replay is a private copy of a real past run (see below); anything a reviewer adds on a replay is labelled "Simulation on a real run".

## How the delay is worked out

For each halt, in order:

- expected arrival = max(scheduled arrival, expected departure from previous halt + running time)
- expected departure = max(scheduled departure, expected arrival + minimum dwell)

**Running time** is the *median* of real past running times for that stretch (needs 5 or more samples), so it is a typical time, not the fastest possible. The app never assumes a late train will run faster than its typical time. With fewer than 5 samples it falls back to the scheduled time less 5% (labelled). Before any report, a halt shows the real median delay with its p25 to p75 range (10 or more past runs).

A station master's entry beats the live feed. Within one source, the latest entry wins; corrections are new rows that point at the row they replace, so nothing is overwritten.

**Breakdown:** the change in delay between two reports is credited to the reason given at the later report. A feed-only change reads "Cause not reported (live feed)". After the last report, the rest is marked as an expected estimate. The parts always add up to the total.

**Scope of the cascade:** the same train downstream, plus the rake link 12015 to 12016 (60 min turnaround). Other trains on the same track are not modelled.

## Accuracy check

`lib/stats.ts` builds running times from the **earlier two thirds** of real past runs and tests on the **later third**. For each test run it knows only the real departure from the middle halt and predicts the arrival at the destination. It reports mean absolute error, the share within 10 minutes and the number of runs on each side, against the simple rule "carry the current delay forward". Results show on each run page, on `/insights/[train]` and on `/admin`. Every first report at a halt also logs the predicted vs actual time in `prediction_log`.

## Auth and permissions

Supabase Auth with email and password. Sign-up is open to anyone; a new account is a passenger. Ready-made accounts are real Supabase users, not mocked. Roles and station assignments are enforced in Postgres with Row Level Security, so the API cannot be used to get around them:

- a station master can write only at assigned stations, and cannot pose as the live feed or promote themselves
- reports cannot be edited or deleted, only corrected by a new row
- replays are private to the reviewer who made them; reset deletes only their own
- one-click reviewer accounts (passenger, Jaipur station master, supervisor) are real accounts signed in on the server from Vercel environment variables; they report only on their own replays, so a reviewer's test delay never reaches passengers on a live train. Admin has no one-click button.

Tests: `npx vitest run` (cascade, breakdown, backtest) and `tests/sql/rls_test.sql` (permissions, run against a Postgres with `tests/sql/supabase_stub.sql`).

## Decisions

- **Rules, not ML or an LLM:** 28 days of runs is too little to train a model honestly, and a rule a station master can check by hand is easier to trust. The backtest shows whether the rule beats the naive baseline. An LLM would add cost and invent reasons; the reasons here come from the person at the station.
- **No Redis, queues or microservices:** a few trains and a few users fit in one Postgres. Realtime and Cron come with Supabase, so there is nothing extra to run.
- **Supabase + Vercel free tiers:** real auth, RLS, Realtime and Cron in one place, with no card needed.
- **Synthetic runs only as a labelled fallback:** for a train with fewer than 10 real past runs, an admin can add generated runs (fog-prone winter mornings, signal and crossing incidents, timetable recovery). They are flagged in the database, labelled on every screen, replaced when real data arrives, and never used in the accuracy check.
- **Live polling budget:** only 12015 and 12016 are polled live, hourly (about 16 calls a day). The app stops at 450 calls a month, under RailRadar's 500.
- **Reason only when it matters:** the station master is asked for a reason only when the station lost more than 5 minutes; carried-over delay is filled in automatically.

## Setup

1. Create a Supabase project. In SQL Editor run `supabase/schema.sql`.
2. Authentication > Providers > Email: turn **Confirm email** off (Supabase's built-in mail only reaches team members).
3. Authentication > Users > Add user, with "Auto confirm user", for admin, passenger, station master and supervisor. Put their emails in `supabase/roles.sql` and run it.
4. Import this repo into Vercel and set the variables from `.env.example`. Create VAPID keys with `npx web-push generate-vapid-keys` (optional, for phone alerts).
5. Sign in as admin, open `/admin`, press **Test: load timetables only** (3 requests, checks the key works), then **Load trains** with 28 past days (about 87 requests).
6. Put your Vercel URL and `CRON_SECRET` in `supabase/cron.sql` and run it.

## Environment variables

`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RAILRADAR_API_KEY`, `RAILRADAR_MONTHLY_CAP` (450), `LIVE_TRAINS` (12015,12016), `CRON_SECRET`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, and for one-click sign-in `DEMO_PASSENGER_EMAIL`, `DEMO_PASSENGER_PASSWORD`, `DEMO_STATION_MASTER_EMAIL`, `DEMO_STATION_MASTER_PASSWORD`, `DEMO_SUPERVISOR_EMAIL`, `DEMO_SUPERVISOR_PASSWORD`.
