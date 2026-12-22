import { NextResponse } from "next/server";
import type { Halt } from "@/lib/cascade";
import { parseLive, parseTimetable, QuotaReached, railradar } from "@/lib/railradar";
import { minutesOf, todayIST } from "@/lib/run";
import { buildStats, type PastRun } from "@/lib/stats";
import { adminClient } from "@/lib/supabase/admin";
import { currentUser } from "@/lib/supabase/server";

export const maxDuration = 300;

// Admin only: load today's real timetable and real past runs from RailRadar.
// Request budget: 1 per train for the timetable + 1 per train per past day.
export async function POST(req: Request) {
  const { profile } = await currentUser();
  if (profile?.role !== "admin") return NextResponse.json({ error: "Admins only." }, { status: 403 });
  const { trains = ["12015", "12016", "12956"], days = 28, timetable = true } = await req.json().catch(() => ({}));
  const db = adminClient();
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
      // Real past runs.
      const { data: stops } = await db.from("train_stops").select("seq, station, sched_arr, sched_dep, min_dwell").eq("train", train).order("seq");
      const halts: Halt[] = (stops ?? []).map((s: any) => ({ seq: s.seq, code: s.station, name: s.station, schedArr: s.sched_arr, schedDep: s.sched_dep, minDwell: s.min_dwell }));
      const seqByCode = Object.fromEntries(halts.map((h) => [h.code, h]));
      const past: PastRun[] = [];
      for (let d = 1; d <= Number(days); d++) {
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
          await db.from("history_runs").upsert(Object.entries(byseq).map(([seq, v]) => ({ train, run_date: runDate, seq: Number(seq), arr_delay: v.arr, dep_delay: v.dep })));
        }
      }
      const { data: hist } = await db.from("history_runs").select("*").eq("train", train);
      const all: Record<string, PastRun> = {};
      for (const h of hist ?? []) (all[h.run_date] ??= { runDate: h.run_date, byseq: {} }).byseq[h.seq] = { arr: h.arr_delay, dep: h.dep_delay };
      const stats = buildStats(halts, Object.values(all));
      await db.from("stretch_stats").delete().eq("train", train);
      await db.from("halt_stats").delete().eq("train", train);
      if (stats.stretch.length) await db.from("stretch_stats").insert(stats.stretch.map((s) => ({ train, ...s })));
      if (stats.haltStats.length) await db.from("halt_stats").insert(stats.haltStats.map((s) => ({ train, ...s })));
      for (const b of stats.backtest) if (b.mae !== null) await db.from("backtest").upsert({ train, method: b.method, mae: b.mae, within_10: b.within_10, runs: b.runs, train_runs: b.train_runs, computed_at: new Date().toISOString() });
      log.push(`${train}: ${Object.keys(all).length} real past runs stored; backtest ${stats.backtest.map((b) => `${b.method} MAE ${b.mae ?? "n/a"} min, ${b.within_10 ?? "n/a"}% within 10 min (${b.train_runs} earlier runs to build, ${b.runs} later runs to test)`).join(", ")}`);
    }
  } catch (e) {
    if (e instanceof QuotaReached) log.push(`Stopped: ${e.message}`);
    else log.push(`Stopped: ${(e as Error).message}`);
  }
  await db.rpc("ensure_runs");
  return NextResponse.json({ log });
}
