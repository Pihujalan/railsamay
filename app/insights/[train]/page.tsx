import Link from "next/link";
import Coach from "@/components/Coach";
import { currentUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function Insights({ params, searchParams }: { params: Promise<{ train: string }>; searchParams: Promise<{ tour?: string }> }) {
  const { train } = await params;
  const { tour } = await searchParams;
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
      {tour === "4" && (
        <Coach
          label="Usual delays"
          steps={[
            { target: "train-switch", text: "Each of the six trains has its own page. You can switch here after the tour." },
            { target: "bars", text: "Where this train usually loses time, from 28 days of real runs." },
            { target: "station-delays", text: "Open this for the usual delay at each station and the worst runs." },
            { target: "accuracy", text: "We tested the estimates on runs the model never saw. This is how close they got." },
          ]}
          finish={<Link href="/board?tour=5" className="btn-primary">See the station board</Link>}
        />
      )}
      <div className="intro"><h1>{train} {t?.name}</h1><p>Where it usually loses time · {runs} real runs</p></div>
      <nav className="flex flex-wrap gap-2" aria-label="Other trains" data-coach="train-switch">
        {(allTrains ?? []).map((x: any) => <Link key={x.number} href={`/insights/${x.number}`} className={`status ${x.number === train ? "ok" : "plain"}`}>{x.number}</Link>)}
      </nav>
      {bars.length === 0 && <p className="card text-sm">No real history loaded yet.</p>}
      <div className="card space-y-2" data-coach="bars">
        {bars.map((b) => (
          <div key={b.label} className="text-sm">
            <div className="flex justify-between"><span>{b.label}</span><span className={b.change > 0 ? "text-rose-700" : "text-emerald-700"}>{b.change > 0 ? "+" : b.change < 0 ? "−" : ""}{Math.abs(b.change)} min</span></div>
            <div className="relative h-2 rounded bg-slate-100">
              <div className={`absolute top-0 h-2 rounded ${b.change > 0 ? "bg-rose-500" : "bg-emerald-500"}`} style={{ left: b.change > 0 ? "50%" : `${50 - (Math.abs(b.change) / max) * 50}%`, width: `${(Math.abs(b.change) / max) * 50}%` }} />
              <div className="absolute left-1/2 top-[-2px] h-3 w-px bg-slate-400" />
            </div>
          </div>
        ))}
        {bars.length > 0 && <p className="text-xs text-slate-500">Red: usually loses time. Green: usually makes it up.</p>}
      </div>
      <details className="card text-sm" data-coach="station-delays"><summary className="cursor-pointer font-semibold">Usual delay at each station</summary>
      {(hs ?? []).length > 0 && (
        <div className="mt-2">
          {(hs ?? []).sort((a, b) => a.seq - b.seq).map((h) => (
            <div key={h.seq} className="flex justify-between"><span>{name(h.seq)?.stations?.name}</span><span>{h.median_delay} min</span></div>
          ))}
        </div>
      )}
      {worst.length > 0 && (
        <div className="mt-3">
          <h2 className="mb-1 font-semibold">Worst recent runs at {last?.stations?.name}</h2>
          {worst.map((w) => <div key={w.run_date} className="flex justify-between"><span>{w.run_date}</span><span>+{w.arr_delay} min</span></div>)}
        </div>
      )}
      </details>
      {(bt ?? []).length > 0 && (() => {
        const rs = (bt ?? []).find((b: any) => b.method === "railsamay"), cf = (bt ?? []).find((b: any) => b.method !== "railsamay");
        return (
          <section className="panel workpanel" data-coach="accuracy">
            <h2 className="mb-1 text-base font-extrabold">How accurate is it?</h2>
            <p className="subline mb-3">Tested on {rs?.runs ?? cf?.runs} runs it never saw.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {rs && <div className="rounded-md border border-slate-200 p-3"><small className="subline">RailSamay</small><div className="text-2xl font-extrabold text-indigo-700">{Number(rs.mae)} min</div><small className="subline">average error</small></div>}
              {cf && <div className="rounded-md border border-slate-200 p-3"><small className="subline">Simple guess</small><div className="text-2xl font-extrabold text-slate-700">{Number(cf.mae)} min</div><small className="subline">average error</small></div>}
            </div>
            {rs && cf && <p className="subline mt-2">{Number(rs.mae) < Number(cf.mae) ? `${Math.round((1 - Number(rs.mae) / Number(cf.mae)) * 100)}% closer than the simple guess.` : "About the same as the simple guess on this train."}</p>}
          </section>
        );
      })()}
    </div>
  );
}
