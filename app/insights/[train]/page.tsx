import Link from "next/link";
import { currentUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function Insights({ params }: { params: Promise<{ train: string }> }) {
  const { train } = await params;
  const { sb } = await currentUser();
  const [{ data: t }, { data: stops }, { data: st }, { data: hs }, { data: hist }, { data: bt }, { data: allTrains }] = await Promise.all([
    sb.from("trains").select("*").eq("number", train).single(),
    sb.from("train_stops").select("seq, station, sched_arr, sched_dep, stations(name)").eq("train", train).order("seq"),
    sb.from("stretch_stats").select("*").eq("train", train),
    sb.from("halt_stats").select("*").eq("train", train),
    sb.from("history_runs").select("run_date, seq, arr_delay, synthetic").eq("train", train),
    sb.from("backtest").select("*").eq("train", train),
    sb.from("trains").select("number, name").order("number"),
  ]);
  const name = (seq: number) => (stops ?? []).find((s: any) => s.seq === seq) as any;
  // Each stretch: how much later the train usually is at the next halt than at this one, from the
  // median arrival delays over real past runs (dwell included). Same numbers as the why panel uses.
  void st;
  const med = new Map((hs ?? []).map((h: any) => [h.seq, h]));
  const ordered = (stops ?? []) as any[];
  const bars = ordered.slice(1).map((b, i) => {
    const a = ordered[i];
    const ha: any = i === 0 ? { median_delay: 0, samples: Infinity } : med.get(a.seq), hb: any = med.get(b.seq);
    if (!ha || !hb) return null;
    return { label: `${a.stations?.name ?? a.station} to ${b.stations?.name ?? b.station}`, change: hb.median_delay - ha.median_delay, samples: Math.min(ha.samples, hb.samples) };
  }).filter((x): x is { label: string; change: number; samples: number } => Boolean(x) && x!.samples >= 5);
  const max = Math.max(5, ...bars.map((b) => Math.abs(b.change)));
  const last = (stops ?? []).at(-1) as any;
  const worst = (hist ?? []).filter((h) => h.seq === last?.seq && h.arr_delay != null).sort((x, y) => (y.arr_delay ?? 0) - (x.arr_delay ?? 0)).slice(0, 5);
  const runs = new Set((hist ?? []).filter((h) => !h.synthetic).map((h) => h.run_date)).size;
  const synth = new Set((hist ?? []).filter((h) => h.synthetic).map((h) => h.run_date)).size;
  return (
    <div className="space-y-5">
      <div className="intro"><h1>{train} {t?.name}</h1><p>Where this train usually loses and makes up time, from real past runs.</p></div>
      <nav className="flex flex-wrap gap-2" aria-label="Other trains">
        {(allTrains ?? []).map((x: any) => <Link key={x.number} href={`/insights/${x.number}`} className={`status ${x.number === train ? "ok" : "plain"}`}>{x.number}</Link>)}
      </nav>
      <p className="text-sm text-slate-600">From {runs} real past runs (RailRadar){synth ? ` and ${synth} labelled synthetic runs, added because real data is thin` : ""}. This shows <b>where</b> time is lost or gained, not <b>why</b>: with this few runs we can&apos;t prove a cause. Reasons come only from station staff.</p>
      {bars.length === 0 && <p className="card text-sm">No real history loaded yet.</p>}
      <div className="card space-y-2">
        {bars.map((b) => (
          <div key={b.label} className="text-sm">
            <div className="flex justify-between"><span>{b.label}</span><span className={b.change > 0 ? "text-rose-700" : "text-emerald-700"}>{b.change > 0 ? "+" : b.change < 0 ? "−" : ""}{Math.abs(b.change)} min · {b.samples} runs</span></div>
            <div className="relative h-2 rounded bg-slate-100">
              <div className={`absolute top-0 h-2 rounded ${b.change > 0 ? "bg-rose-500" : "bg-emerald-500"}`} style={{ left: b.change > 0 ? "50%" : `${50 - (Math.abs(b.change) / max) * 50}%`, width: `${(Math.abs(b.change) / max) * 50}%` }} />
              <div className="absolute left-1/2 top-[-2px] h-3 w-px bg-slate-400" />
            </div>
          </div>
        ))}
        {bars.length > 0 && <p className="text-xs text-slate-500">Bar = how much later (red) or earlier (green) the train usually is at the next station than at this one, stops included. Medians of real past runs; stretches with fewer than 5 runs are left out.</p>}
      </div>
      {(hs ?? []).length > 0 && (
        <div className="card text-sm">
          <h2 className="mb-1 font-semibold">Usual arrival delay by halt</h2>
          {(hs ?? []).sort((a, b) => a.seq - b.seq).map((h) => (
            <div key={h.seq} className="flex justify-between"><span>{name(h.seq)?.stations?.name}</span><span>median {h.median_delay} min (middle half {h.p25} to {h.p75}) · {h.samples} runs</span></div>
          ))}
        </div>
      )}
      {worst.length > 0 && (
        <div className="card text-sm">
          <h2 className="mb-1 font-semibold">Latest real runs at {last?.stations?.name}, worst first</h2>
          {worst.map((w) => <div key={w.run_date} className="flex justify-between"><span>{w.run_date}</span><span>+{w.arr_delay} min</span></div>)}
        </div>
      )}
      {(bt ?? []).length > 0 && (() => {
        const rs = (bt ?? []).find((b: any) => b.method === "railsamay"), cf = (bt ?? []).find((b: any) => b.method !== "railsamay");
        return (
          <section className="panel workpanel">
            <h2 className="mb-1 text-base font-extrabold">How accurate is it?</h2>
            <p className="subline mb-3">A fair test: estimates built only from the earlier runs, checked against the later {rs?.runs ?? cf?.runs} runs at the last station.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {rs && <div className="rounded-md border border-slate-200 p-3"><small className="subline">RailSamay</small><div className="text-2xl font-extrabold text-indigo-700">{Number(rs.mae)} min</div><small className="subline">average error · {rs.within_10 ?? "?"}% within 10 min</small></div>}
              {cf && <div className="rounded-md border border-slate-200 p-3"><small className="subline">Simple guess: today&apos;s delay stays the same</small><div className="text-2xl font-extrabold text-slate-700">{Number(cf.mae)} min</div><small className="subline">average error · {cf.within_10 ?? "?"}% within 10 min</small></div>}
            </div>
            {rs && cf && <p className="subline mt-2">{Number(rs.mae) < Number(cf.mae) ? `RailSamay is ${Math.round((1 - Number(rs.mae) / Number(cf.mae)) * 100)}% closer than the simple guess on this train.` : "On this train RailSamay is about as good as the simple guess, and the site says so."}</p>}
          </section>
        );
      })()}
    </div>
  );
}
