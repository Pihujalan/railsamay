import { NextResponse } from "next/server";
import type { Halt } from "@/lib/cascade";
import { parseLive, parseTimetable, QuotaReached, railradar } from "@/lib/railradar";
import { minutesOf, todayIST } from "@/lib/run";
import { backtest, buildStats, type PastRun } from "@/lib/stats";
import { syntheticRun } from "@/lib/synthetic";
import { adminClient } from "@/lib/supabase/admin";
import { currentUser } from "@/lib/supabase/server";

export const maxDuration = 300;

// Admin only: load today's real timetable and real past runs from RailRadar.
// Request budget: 1 per train for the timetable + 1 per train per past day.
export async function POST(req: Request) {
  const { profile } = await currentUser();
  if (profile?.role !== "admin") return NextResponse.json({ error: "Admins only." }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const { days = 28, timetable = true, synthetic = null } = body;
  const db = adminClient();
  const trains: string[] = body.trains ?? ((await db.from("trains").select("number").order("number")).data ?? []).map((t: any) => t.number);
  const log: string[] = [];
  try {
    for (const train of trains as string[]) {
      if (timetable) {
        const r = await railradar(`/trains/${train}`, { haltsOnly: "true", includeCoordinates: "true" });
        const tt = r.ok ? parseTimetable(r.body) : null;
        const { count } = await db.from("run_events").select("id", { count: "exact", head: true }).in(
          "run_id",
          ((await db.from("train_runs").select("id").eq("train", train)).data ?? []).map((x: any) => x.id),
        );
        if (!tt) log.push(`${train}: timetable not returned (HTTP ${r.status}); kept the existing one`);
        else if ((count ?? 0) > 0) log.push(`${train}: timetable fetched but not replaced, because reports already exist`);
        else {
          await db.from("stations").upsert(tt.stops.map((s) => ({ code: s.code, name: s.name, lat: s.lat, lng: s.lng })));
          await db.from("trains").update({ name: tt.name || undefined, return_train: tt.returnTrain, source: "RailRadar API", fetched_at: new Date().toISOString() }).eq("number", train);
          await db.from("train_stops").delete().eq("train", train);
          await db.from("train_stops").insert(tt.stops.map((s, i) => ({ train, seq: i + 1, station: s.code, day: s.day, sched_arr: s.arr, sched_dep: s.dep, km: s.km, platform: s.platform })));
          log.push(`${train}: timetable loaded, ${tt.stops.length} halts`);
        }
      }
      if (synthetic === "rebuild") {
        // No RailRadar calls: recalculate running times, usual delays and the accuracy check from saved runs.
        await rebuild(db, train, log);
        continue;
      }
      if (synthetic) {
        // No RailRadar calls in this mode: only fill (or clear) labelled synthetic runs, then rebuild.
        await fillSynthetic(db, train, synthetic === "fill", log);
        await rebuild(db, train, log);
        continue;
      }
      // Real past runs.
      const { data: stops } = await db.from("train_stops").select("seq, station, sched_arr, sched_dep, min_dwell").eq("train", train).order("seq");
      const halts: Halt[] = (stops ?? []).map((s: any) => ({ seq: s.seq, code: s.station, name: s.station, schedArr: s.sched_arr, schedDep: s.sched_dep, minDwell: s.min_dwell }));
      const seqByCode = Object.fromEntries(halts.map((h) => [h.code, h]));
      const past: PastRun[] = [];
      for (let d = 1; d <= (timetable && Number(days) === 0 ? 0 : Number(days)); d++) {
        const runDate = new Date(Date.parse(todayIST()) - d * 86400000).toISOString().slice(0, 10);
        const r = await railradar(`/trains/${train}/live`, { date: runDate, haltsOnly: "true" });
        if (!r.ok) { log.push(`${train} ${runDate}: no data (HTTP ${r.status})`); continue; }
        const { observed } = parseLive(r.body);
        const byseq: PastRun["byseq"] = {};
        for (const o of observed) {
          const h = seqByCode[o.code];
          if (!h) continue;
          const delayOf = (x: { iso?: string; delay?: number } | undefined, sched: number | null) =>
            !x || sched === null ? null : x.iso ? minutesOf(x.iso, runDate) - sched : x.delay ?? null;
          byseq[h.seq] = { arr: delayOf(o.arr, h.schedArr), dep: delayOf(o.dep, h.schedDep) };
        }
        if (Object.keys(byseq).length) {
          past.push({ runDate, byseq });
          await db.from("history_runs").upsert(Object.entries(byseq).map(([seq, v]) => ({ train, run_date: runDate, seq: Number(seq), arr_delay: v.arr, dep_delay: v.dep, synthetic: false })));
        }
      }
      await rebuild(db, train, log);
    }
  } catch (e) {
    if (e instanceof QuotaReached) log.push(`Stopped: ${e.message}`);
    else log.push(`Stopped: ${(e as Error).message}`);
  }
  await db.rpc("ensure_runs");
  return NextResponse.json({ log });
}

async function haltsOf(db: ReturnType<typeof adminClient>, train: string): Promise<Halt[]> {
  const { data: stops } = await db.from("train_stops").select("seq, station, sched_arr, sched_dep, min_dwell").eq("train", train).order("seq");
  return (stops ?? []).map((s: any) => ({ seq: s.seq, code: s.station, name: s.station, schedArr: s.sched_arr, schedDep: s.sched_dep, minDwell: s.min_dwell }));
}

// Fill: only when a train has fewer than 10 real past runs, add synthetic runs for days with no real data,
// up to 21 runs in all. Clear: delete every synthetic run for the train.
async function fillSynthetic(db: ReturnType<typeof adminClient>, train: string, fill: boolean, log: string[]) {
  if (!fill) {
    await db.from("history_runs").delete().eq("train", train).eq("synthetic", true);
    log.push(`${train}: synthetic runs removed`);
    return;
  }
  const { data: hist } = await db.from("history_runs").select("run_date, synthetic").eq("train", train);
  const real = new Set((hist ?? []).filter((h) => !h.synthetic).map((h) => h.run_date));
  const synth = new Set((hist ?? []).filter((h) => h.synthetic).map((h) => h.run_date));
  if (real.size >= 10) { log.push(`${train}: ${real.size} real past runs, enough, so no synthetic runs added`); return; }
  const halts = await haltsOf(db, train);
  let added = 0;
  for (let d = 1; d <= 28 && real.size + synth.size + added < 21; d++) {
    const runDate = new Date(Date.parse(todayIST()) - d * 86400000).toISOString().slice(0, 10);
    if (real.has(runDate) || synth.has(runDate)) continue;
    const run = syntheticRun(train, runDate, halts);
    await db.from("history_runs").upsert(Object.entries(run.byseq).map(([seq, v]) => ({ train, run_date: runDate, seq: Number(seq), arr_delay: v.arr, dep_delay: v.dep, synthetic: true })));
    added++;
  }
  log.push(`${train}: ${real.size} real past runs, so ${added} labelled synthetic runs added (${synth.size + added} synthetic in all)`);
}

// Rebuild the estimates from all past runs, but run the accuracy check on REAL runs only.
async function rebuild(db: ReturnType<typeof adminClient>, train: string, log: string[]) {
  const halts = await haltsOf(db, train);
  const { data: hist } = await db.from("history_runs").select("*").eq("train", train);
  const all: Record<string, PastRun & { synthetic: boolean }> = {};
  for (const h of hist ?? []) (all[h.run_date] ??= { runDate: h.run_date, byseq: {}, synthetic: !!h.synthetic }).byseq[h.seq] = { arr: h.arr_delay, dep: h.dep_delay };
  const runs = Object.values(all);
  const realRuns = runs.filter((r) => !r.synthetic);
  const stats = buildStats(halts, runs);
  await db.from("stretch_stats").delete().eq("train", train);
  await db.from("halt_stats").delete().eq("train", train);
  if (stats.stretch.length) await db.from("stretch_stats").insert(stats.stretch.map((s) => ({ train, ...s })));
  if (stats.haltStats.length) await db.from("halt_stats").insert(stats.haltStats.map((s) => ({ train, ...s })));
  await db.from("backtest").delete().eq("train", train);
  const bt = realRuns.length >= 6 ? backtest([...halts].sort((a, b) => a.seq - b.seq), realRuns) : [];
  for (const b of bt) if (b.mae !== null) {
    const { error } = await db.from("backtest").insert({ train, method: b.method, mae: b.mae, within_10: b.within_10, runs: b.runs, train_runs: b.train_runs, computed_at: new Date().toISOString() });
    if (error) log.push(`${train}: accuracy check not saved (${error.message})`);
  }
  log.push(`${train}: ${realRuns.length} real and ${runs.length - realRuns.length} synthetic past runs; ` +
    (bt.length ? `accuracy check on real runs only: ${bt.map((b) => `${b.method} mean error ${b.mae ?? "n/a"} min, ${b.within_10 ?? "n/a"}% within 10 min`).join(", ")}` : "too few real runs for an honest accuracy check"));
}
