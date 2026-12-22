import { NextResponse } from "next/server";
import { fanOut } from "@/lib/alerts";
import { parseLive, QuotaReached, railradar } from "@/lib/railradar";
import { isoOf, loadRun, minutesOf, nowMinutes } from "@/lib/run";
import { adminClient } from "@/lib/supabase/admin";

export const maxDuration = 120;

// Called every hour by Supabase Cron. Imports real observed times for live runs that are moving now.
// Budget: RailRadar's free plan is 500 requests a month. Only the trains in LIVE_TRAINS are polled live
// (default 12015,12016: about 16 calls a day); the others still get history, insights and staff reports.
export async function POST(req: Request) {
  if (!process.env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  }
  const db = adminClient();
  await db.rpc("ensure_runs");
  const { data: runs } = await db.from("train_runs").select("id, train, run_date, status").eq("kind", "live").in("status", ["scheduled", "running"]);
  const log: string[] = [];
  const liveTrains = (process.env.LIVE_TRAINS ?? "12015,12016").split(",").map((x) => x.trim());
  for (const run of runs ?? []) {
    if (!liveTrains.includes(run.train)) continue;
    const bundle = await loadRun(db, run.id);
    if (!bundle || bundle.halts.length < 2) continue;
    const now = nowMinutes(run.run_date);
    const start = bundle.halts[0].schedDep ?? 0;
    const end = bundle.results[bundle.results.length - 1].expArr ?? bundle.halts[bundle.halts.length - 1].schedArr ?? 0;
    if (now < start - 15) continue; // not started
    if (now > end + 90) { await db.from("train_runs").update({ status: "completed" }).eq("id", run.id); continue; }
    try {
      const r = await railradar(`/trains/${run.train}/live`, { date: run.run_date, haltsOnly: "true" });
      await db.from("train_runs").update({ feed_checked_at: new Date().toISOString(), status: "running" }).eq("id", run.id);
      if (!r.ok) { log.push(`${run.train} ${run.run_date}: HTTP ${r.status}`); continue; }
      const { observed, exception } = parseLive(r.body);
      if (exception) await db.from("train_runs").update({ exception, status: /cancel/i.test(exception) ? "cancelled" : /divert/i.test(exception) ? "diverted" : "running" }).eq("id", run.id);
      let added = 0;
      for (const o of observed) {
        const h = bundle.halts.find((x) => x.code === o.code);
        if (!h) continue;
        for (const kind of ["arr", "dep"] as const) {
          const x = o[kind];
          const sched = kind === "arr" ? h.schedArr : h.schedDep;
          if (!x || sched === null) continue;
          const at = x.iso ? minutesOf(x.iso, run.run_date) : x.delay != null ? sched + x.delay : null;
          if (at === null) continue;
          const { data: prev } = await db.from("run_events").select("id, actual_at").eq("run_id", run.id).eq("seq", h.seq).eq("kind", kind).eq("source", "live_feed").maybeSingle();
          if (prev && minutesOf(prev.actual_at, run.run_date) === at) continue;
          if (prev) await db.from("run_events").update({ actual_at: isoOf(at, run.run_date), entered_at: new Date().toISOString() }).eq("id", prev.id);
          else await db.from("run_events").insert({ run_id: run.id, seq: h.seq, kind, actual_at: isoOf(at, run.run_date), source: "live_feed" });
          added++;
        }
      }
      if (added || exception) await fanOut(run.id);
      log.push(`${run.train} ${run.run_date}: ${added} new real times`);
    } catch (e) {
      log.push(e instanceof QuotaReached ? `Live feed paused: ${e.message}` : `${run.train}: ${(e as Error).message}`);
      if (e instanceof QuotaReached) break;
    }
  }
  return NextResponse.json({ log });
}
