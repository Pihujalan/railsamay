"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { saveTrip } from "@/app/actions";
import { breakdown, fmt, type HaltResult, type Part } from "@/lib/cascade";
import { browserClient } from "@/lib/supabase/browser";

const tone = (d: number | null) =>
  d === null ? "bg-slate-100 text-slate-600" : d <= 5 ? "bg-emerald-100 text-emerald-800" : d <= 30 ? "bg-amber-100 text-amber-800" : "bg-rose-100 text-rose-800";
const signed = (d: number | null) => (d === null ? "" : d === 0 ? "On time" : `${d > 0 ? "+" : ""}${d} min`);
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
const statusText: Record<string, string> = { reported: "Reported by station", feed: "Live feed (real)", expected: "Expected", history: "Usual, from past runs" };
const kindStyle: Record<Part["kind"], string> = { reported: "border-indigo-500", feed: "border-sky-500", expected: "border-dashed border-slate-400" };

type Props = {
  runId: string;
  train: { number: string; name: string; source: string };
  run: { simulated: boolean; date: string; kind: string; replayOf: string | null; status: string; exception: string | null; feedCheckedAt: string | null };
  results: HaltResult[];
  originReason?: string;
  historyRuns: number;
  savedSeqs: number[];
  initialStop?: number;
  initialWhy?: number; // open the 'why late' breakdown at this halt (deep link from an alert)
  lastReport: { source: string; enteredAt: string | null; seq: number } | null;
  nowMin: number | null;
  backtest: { method: string; mae: number; runs: number; within10: number | null; trainRuns: number | null }[];
  predictions: { seq: number; kind: string; predicted: string | null; actual: string }[];
};

export default function RunView(p: Props) {
  const router = useRouter();
  const [dest, setDest] = useState<number>(p.initialStop ?? p.results.at(-1)!.seq);
  const [open, setOpen] = useState<{ seq: number; which: "arr" | "dep" } | null>(p.initialWhy ? { seq: p.initialWhy, which: "arr" } : null);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);

  // Live: when any real time lands on this run, re-render with the recalculated cascade.
  useEffect(() => {
    const sb = browserClient();
    const ch = sb
      .channel(`run-${p.runId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "run_events", filter: `run_id=eq.${p.runId}` }, () => router.refresh())
      .subscribe();
    const t = setInterval(() => router.refresh(), 60000);
    return () => { sb.removeChannel(ch); clearInterval(t); };
  }, [p.runId, router]);

  const d = p.results.find((r) => r.seq === dest)!;
  const parts = useMemo(() => (open ? breakdown(p.results, open.seq, open.which, p.originReason) : []), [open, p.results, p.originReason]);
  const openHalt = open ? p.results.find((r) => r.seq === open.seq) : null;
  const lastName = p.lastReport ? p.results.find((r) => r.seq === p.lastReport!.seq)?.name : null;
  const updated = p.lastReport?.enteredAt ? new Date(p.lastReport.enteredAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : null;
  const feedAge = p.run.feedCheckedAt ? (Date.now() - Date.parse(p.run.feedCheckedAt)) / 60000 : null;
  const running = p.nowMin !== null && p.nowMin >= (p.results[0].schedDep ?? 0) && p.nowMin <= (p.results.at(-1)!.expArr ?? 0) + 30;
  const stale = running && (feedAge === null || feedAge > 45) && (!p.lastReport || (Date.now() - Date.parse(p.lastReport.enteredAt ?? "")) / 60000 > 45);
  const saved = p.savedSeqs.includes(dest);
  const bt = Object.fromEntries(p.backtest.map((b) => [b.method, b]));

  return (
    <div className="space-y-4">
      {p.run.kind === "replay" && (
        <div className="rounded-xl bg-violet-50 p-3 text-sm text-violet-900 ring-1 ring-violet-200">
          {p.run.simulated ? <><b>Simulation on a real run</b> of {p.run.replayOf}: real recorded times up to where you started, plus delays you added.</> : <>Replay of the real run on <b>{p.run.replayOf}</b>: real recorded times up to where you started.</>} Only you can see it. Add a delay from the Station page.
        </div>
      )}
      {p.run.exception && <div className="rounded-xl bg-rose-50 p-3 text-sm text-rose-900 ring-1 ring-rose-200">Live feed reports: {p.run.exception}. Expected times may not apply.</div>}

      <div className="card space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="label">{p.train.number} · {p.train.name} · {p.run.date}</div>
            <label className="mt-1 block text-sm text-slate-600">
              Your stop{" "}
              <select value={dest} onChange={(e) => setDest(Number(e.target.value))} className="ml-1 rounded-lg border border-slate-300 px-2 py-1 text-sm font-semibold text-slate-900">
                {p.results.slice(1).map((r) => <option key={r.seq} value={r.seq}>{r.name}</option>)}
              </select>
            </label>
          </div>
          <button
            className={saved ? "btn-ghost" : "btn-primary"}
            disabled={saved || pending}
            onClick={() => start(async () => { const r = await saveTrip(p.runId, dest); setMsg(r?.error ?? "Saved. You'll get alerts when this changes."); })}
          >
            {saved ? "Alerts on" : "Save + alerts"}
          </button>
        </div>
        <div className="grid grid-cols-3 items-end gap-2">
          <div><div className="label">Scheduled</div><div className="text-2xl font-bold">{fmt(d.schedArr)}</div></div>
          <div>
            <div className="label">{d.arrStatus === "reported" || d.arrStatus === "feed" ? "Actual" : "Expected"}</div>
            <div className="text-2xl font-bold">{fmt(d.expArr)}</div>
            {d.range && <div className="text-xs text-slate-500">Usually {fmt(d.range.low)} to {fmt(d.range.high)} ({d.range.samples} past runs)</div>}
          </div>
          <button onClick={() => setOpen({ seq: d.seq, which: "arr" })} className={`chip justify-self-start text-sm ${tone(d.arrDelay)} hover:ring-2 hover:ring-indigo-300`}>
            {signed(d.arrDelay)} · why?
          </button>
        </div>
        <div className="text-xs text-slate-500">
          {d.arrStatus === "history"
            ? `No report yet for this run. Estimate = median of ${p.historyRuns} real past runs.`
            : p.lastReport
              ? `Last real update: ${lastName}, ${updated}, ${p.lastReport.source === "station_master" ? "station staff" : "live feed"}.`
              : "No real report yet. Times follow the timetable."}
          {stale && <span className="ml-1 font-semibold text-amber-700"> No fresh data for 45+ min; treat this as an estimate.</span>}
        </div>
        {msg && <p className="text-sm text-indigo-700">{msg}</p>}
      </div>

      <div className="card">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-semibold">Stop by stop</h2>
          <Link href={`/insights/${p.train.number}`} className="text-xs text-indigo-700 underline">Where this train usually loses time</Link>
        </div>
        <ol className="relative space-y-0">
          {p.results.map((r, i) => {
            const isDest = r.seq === dest;
            const st = r.arrStatus ?? r.depStatus;
            const real = st === "reported" || st === "feed";
            return (
              <li key={r.seq} className={`grid grid-cols-[1.25rem_1fr_auto] gap-2 py-2 ${isDest ? "rounded-lg bg-indigo-50 px-1" : ""}`}>
                <span className={`mt-1 h-3 w-3 rounded-full ${real ? "bg-indigo-600" : "border-2 border-slate-300 bg-white"}`} />
                <div>
                  <div className="text-sm font-medium">{r.name} <span className="text-xs text-slate-400">{r.code}{r.platform ? ` · PF ${r.platform}` : ""}</span></div>
                  <div className="text-xs text-slate-500">
                    {r.schedArr !== null && <>arr {fmt(r.schedArr)} → {fmt(r.expArr)} </>}
                    {r.schedDep !== null && <>· dep {fmt(r.schedDep)} → {fmt(r.expDep)}</>}
                    <span className="ml-1 text-slate-400">{st ? statusText[st] : ""}</span>
                    {p.predictions.filter((x) => x.seq === r.seq && x.kind === "arr" && x.predicted).map((x) => (
                      <span key={x.actual} className="ml-1 text-slate-500">· we predicted {clock(x.predicted!)}, actual {clock(x.actual)}</span>
                    ))}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1">
                  {i > 0 && <button onClick={() => setOpen({ seq: r.seq, which: "arr" })} className={`chip ${tone(r.arrDelay)}`}>{signed(r.arrDelay)}</button>}
                  {i === 0 && <button onClick={() => setOpen({ seq: r.seq, which: "dep" })} className={`chip ${tone(r.depDelay)}`}>{signed(r.depDelay)}</button>}
                </div>
              </li>
            );
          })}
        </ol>
      </div>

      {bt.railsamay && bt.carry_forward && (
        <p className="text-xs text-slate-500">
          Accuracy check: built from {bt.railsamay.trainRuns ?? "?"} earlier real runs, tested on {bt.railsamay.runs} later ones. RailSamay&apos;s error at the destination averages {bt.railsamay.mae} min ({bt.railsamay.within10 ?? "?"}% within 10 min), against {bt.carry_forward.mae} min ({bt.carry_forward.within10 ?? "?"}%) for simply carrying the current delay forward.
        </p>
      )}

      {open && openHalt && (
        <div className="fixed inset-0 z-30 flex items-end bg-slate-900/40 sm:items-center sm:justify-center" onClick={() => setOpen(null)}>
          <div className="w-full max-w-md rounded-t-2xl bg-white p-5 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="label">Why late at {openHalt.name}?</div>
            <div className="mt-1 text-2xl font-bold">{signed(open.which === "arr" ? openHalt.arrDelay : openHalt.depDelay)}</div>
            <ul className="mt-3 space-y-2">
              {parts.length === 0 && <li className="text-sm text-slate-500">No delay here.</li>}
              {parts.map((x, i) => (
                <li key={i} className={`border-l-4 pl-3 ${kindStyle[x.kind]}`}>
                  <div className="flex justify-between text-sm font-medium"><span>{x.label}</span><span>{x.minutes > 0 ? "+" : ""}{x.minutes} min</span></div>
                  <div className="text-xs text-slate-500">
                    {x.reason} · {x.kind === "reported" ? "reported by station staff" : x.kind === "feed" ? "real time from live feed" : "estimate from real running times"}
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-slate-500">Solid line: confirmed by station staff. Blue: real observed time, cause not reported. Dashed: estimate. The parts always add up to the total.</p>
            <button onClick={() => setOpen(null)} className="btn-ghost mt-4 w-full">Close</button>
          </div>
        </div>
      )}
    </div>
  );
}
