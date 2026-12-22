import type { SupabaseClient } from "@supabase/supabase-js";
import { buildStats, type PastRun } from "./stats";
import { computeRun, type Halt, type HaltResult, type HaltStats, type Report, type StretchStats } from "./cascade";

// ---- IST time helpers: the timetable is in minutes after 00:00 IST on the run date ----
export const runMidnight = (runDate: string) => Date.parse(`${runDate}T00:00:00+05:30`);
export const minutesOf = (iso: string, runDate: string) => Math.round((Date.parse(iso) - runMidnight(runDate)) / 60000);
export const isoOf = (minutes: number, runDate: string) => new Date(runMidnight(runDate) + minutes * 60000).toISOString();
export const nowMinutes = (runDate: string) => Math.round((Date.now() - runMidnight(runDate)) / 60000);
export const todayIST = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);

export type RunBundle = {
  run: { id: string; train: string; run_date: string; status: string; exception: string | null; feed_checked_at: string | null };
  train: { number: string; name: string; return_train: string | null; min_turnaround: number; source: string };
  halts: Halt[];
  reports: (Report & { id: number })[];
  results: HaltResult[];
  originReason?: string;
  historyRuns: number;
  stretch: StretchStats;
  history: HaltStats;
  coords: Record<number, { lat: number; lng: number }>;
  originReadyAt: { at: number; reason: string } | null;
  syntheticRuns: number; // past runs behind the estimates that are labelled synthetic
  replaySynthetic: boolean; // this replay copies a synthetic run
};

export async function loadRun(sb: SupabaseClient, runId: string, extra: Report[] = [], depth = 0): Promise<RunBundle | null> {
  const { data: run } = await sb.from("train_runs").select("*").eq("id", runId).single();
  if (!run) return null;
  const [{ data: train }, { data: stops }, { data: events }, { data: st }, { data: hs }] = await Promise.all([
    sb.from("trains").select("*").eq("number", run.train).single(),
    sb.from("train_stops").select("seq, station, sched_arr, sched_dep, min_dwell, platform, stations(name, lat, lng)").eq("train", run.train).order("seq"),
    sb.from("run_events").select("*").eq("run_id", runId).order("entered_at"),
    sb.from("stretch_stats").select("*").eq("train", run.train),
    sb.from("halt_stats").select("*").eq("train", run.train),
  ]);
  const coords: Record<number, { lat: number; lng: number }> = Object.fromEntries(
    (stops ?? []).filter((s: any) => s.stations?.lat != null && s.stations?.lng != null).map((s: any) => [s.seq, { lat: Number(s.stations.lat), lng: Number(s.stations.lng) }]),
  );
  const halts: Halt[] = (stops ?? []).map((s: any) => ({
    seq: s.seq,
    code: s.station,
    name: s.stations?.name ?? s.station,
    schedArr: s.sched_arr,
    schedDep: s.sched_dep,
    minDwell: s.min_dwell,
    platform: s.platform,
  }));
  const reports = (events ?? []).map((e: any) => ({
    id: e.id,
    seq: e.seq,
    kind: e.kind,
    at: minutesOf(e.actual_at, run.run_date),
    source: e.source,
    reason: e.reason,
    note: e.note,
    enteredAt: e.entered_at,
    enteredBy: e.entered_by,
  }));
  let stretch: StretchStats = Object.fromEntries((st ?? []).map((r: any) => [r.from_seq, { medianRun: r.median_run, samples: r.samples }]));
  let history: HaltStats = Object.fromEntries(
    (hs ?? []).map((r: any) => [r.seq, { median: r.median_delay, p25: r.p25, p75: r.p75, samples: r.samples }]),
  );
  // Replay: rebuild the statistics WITHOUT the day being replayed, so the model never sees
  // that day's later stations (no future-data leakage).
  if (run.kind === "replay" && run.replay_of) {
    const { data: hist } = await sb.from("history_runs").select("*").eq("train", run.train).neq("run_date", run.replay_of);
    const byDate: Record<string, PastRun> = {};
    for (const h of hist ?? []) (byDate[h.run_date] ??= { runDate: h.run_date, byseq: {} }).byseq[h.seq] = { arr: h.arr_delay, dep: h.dep_delay };
    const built = buildStats(halts, Object.values(byDate));
    stretch = Object.fromEntries(built.stretch.map((r) => [r.from_seq, { medianRun: r.median_run, samples: r.samples }]));
    history = Object.fromEntries(built.haltStats.map((r) => [r.seq, { median: r.median_delay, p25: r.p25, p75: r.p75, samples: r.samples }]));
  }

  // How many of the past runs behind the estimates are labelled synthetic (only used where real history is thin).
  const { data: dates } = await sb.from("history_dates").select("run_date, synthetic").eq("train", run.train);
  const synthDates = new Set((dates ?? []).filter((d: any) => d.synthetic).map((d: any) => d.run_date));
  const syntheticRuns = synthDates.size;
  const replaySynthetic = run.kind === "replay" && !!run.replay_of && synthDates.has(run.replay_of);

  // Rake link: if the incoming train (same train set) is late into our origin, we can't leave on time.
  let originReadyAt: { at: number; reason: string } | null = null;
  const incoming = train?.return_train;
  // Follow the rake link one level only: 12015 and 12016 point at each other.
  if (incoming && depth === 0 && reports.length === 0 && run.kind === "live") {
    const { data: inRun } = await sb.from("train_runs").select("id").eq("train", incoming).eq("run_date", run.run_date).maybeSingle();
    if (inRun && halts.length) {
      const inBundle = await loadRun(sb, inRun.id, [], depth + 1);
      const end = inBundle?.results.find((r) => r.code === halts[0].code);
      if (end?.expArr != null && end.arrStatus !== "history" && end.schedArr !== null && halts[0].schedDep !== null && end.schedArr < halts[0].schedDep) {
        const ready = end.expArr + (train?.min_turnaround ?? 60);
        if (halts[0].schedDep !== null && ready > halts[0].schedDep && (inBundle?.reports.length ?? 0) > 0) {
          originReadyAt = { at: ready, reason: `Incoming train ${incoming} reached ${halts[0].name} late` };
        }
      }
    }
  }

  const all = [...reports, ...extra];
  const results = computeRun(halts, all, stretch, history, { originReadyAt });
  return {
    run,
    train: train!,
    halts,
    reports,
    results,
    originReason: originReadyAt?.reason,
    historyRuns: Math.max(0, ...Object.values(history).map((h) => h.samples)),
    stretch,
    coords,
    history,
    originReadyAt,
    syntheticRuns,
    replaySynthetic,
  };
}

export const REASONS = [
  "Signal failure",
  "Crossing or precedence to another train",
  "Platform not free",
  "Loco or technical fault",
  "Weather or fog",
  "Chain pulling",
  "Track work",
  "Late running from earlier stations",
  "Other",
] as const;
