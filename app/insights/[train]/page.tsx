import { currentUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function Insights({ params }: { params: Promise<{ train: string }> }) {
  const { train } = await params;
  const { sb } = await currentUser();
  const [{ data: t }, { data: stops }, { data: st }, { data: hs }, { data: hist }, { data: bt }] = await Promise.all([
    sb.from("trains").select("*").eq("number", train).single(),
    sb.from("train_stops").select("seq, station, sched_arr, sched_dep, stations(name)").eq("train", train).order("seq"),
    sb.from("stretch_stats").select("*").eq("train", train),
    sb.from("halt_stats").select("*").eq("train", train),
    sb.from("history_runs").select("run_date, seq, arr_delay, synthetic").eq("train", train),
    sb.from("backtest").select("*").eq("train", train),
  ]);
  const name = (seq: number) => (stops ?? []).find((s: any) => s.seq === seq) as any;
  const bars = (st ?? []).map((s) => {
    const a = name(s.from_seq), b = (stops ?? []).find((x: any) => x.seq > s.from_seq) as any;
    const sched = b && a ? b.sched_arr - a.sched_dep : 0;
    return { label: `${a?.stations?.name ?? a?.station} to ${b?.stations?.name ?? b?.station}`, change: s.median_run - sched, samples: s.samples };
  });
  const max = Math.max(5, ...bars.map((b) => Math.abs(b.change)));
  const last = (stops ?? []).at(-1) as any;
  const worst = (hist ?? []).filter((h) => h.seq === last?.seq && h.arr_delay != null).sort((x, y) => (y.arr_delay ?? 0) - (x.arr_delay ?? 0)).slice(0, 5);
  const runs = new Set((hist ?? []).filter((h) => !h.synthetic).map((h) => h.run_date)).size;
  const synth = new Set((hist ?? []).filter((h) => h.synthetic).map((h) => h.run_date)).size;
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-bold">{train} {t?.name}: where it usually loses time</h1>
      <p className="text-sm text-slate-600">From {runs} real past runs (RailRadar){synth ? ` and ${synth} labelled synthetic runs, added because real data is thin` : ""}. This shows <b>where</b> time is lost or gained, not <b>why</b>: with this few runs we can&apos;t prove a cause. Reasons come only from station staff.</p>
      {bars.length === 0 && <p className="card text-sm">No real history loaded yet.</p>}
      <div className="card space-y-2">
        {bars.map((b) => (
          <div key={b.label} className="text-sm">
            <div className="flex justify-between"><span>{b.label}</span><span className={b.change > 0 ? "text-rose-700" : "text-emerald-700"}>{b.change > 0 ? "+" : ""}{b.change} min · {b.samples} runs</span></div>
            <div className="relative h-2 rounded bg-slate-100">
              <div className={`absolute top-0 h-2 rounded ${b.change > 0 ? "bg-rose-500" : "bg-emerald-500"}`} style={{ left: b.change > 0 ? "50%" : `${50 - (Math.abs(b.change) / max) * 50}%`, width: `${(Math.abs(b.change) / max) * 50}%` }} />
              <div className="absolute left-1/2 top-[-2px] h-3 w-px bg-slate-400" />
            </div>
          </div>
        ))}
        {bars.length > 0 && <p className="text-xs text-slate-500">Bar = median real running time minus the timetable. Right/red: usually loses time. Left/green: usually catches up.</p>}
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
      {(bt ?? []).length > 0 && (
        <p className="text-xs text-slate-500">Fair test (built on the earlier runs, tested on the later runs): {(bt ?? []).map((b) => `${b.method === "railsamay" ? "RailSamay" : "carry delay forward"} mean error ${Number(b.mae)} min, ${b.within_10 ?? "?"}% within 10 min, ${b.runs} test runs`).join(" vs ")}.</p>
      )}
    </div>
  );
}
