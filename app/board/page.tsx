import Link from "next/link";
import { fmt } from "@/lib/cascade";
import { loadRun, nowMinutes } from "@/lib/run";
import { currentUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// Station board: every live run calling at one station, with its real or expected time.
export default async function Board({ searchParams }: { searchParams: Promise<{ at?: string }> }) {
  const { sb } = await currentUser();
  const { data: stops } = await sb.from("train_stops").select("station, stations(name)");
  const options = [...new Map((stops ?? []).map((s: any) => [s.station, s.stations?.name ?? s.station])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const { at } = await searchParams;
  const station = at && options.some(([c]) => c === at) ? at : options.find(([c]) => c === "JP")?.[0] ?? options[0]?.[0];
  await sb.rpc("ensure_runs");
  const { data: runs } = await sb.from("train_runs").select("id, train, run_date, status, trains(name)").eq("kind", "live");
  const rows = [];
  for (const r of runs ?? []) {
    const b = await loadRun(sb, r.id);
    const h = b?.results.find((x) => x.code === station);
    if (!b || !h) continue;
    const now = nowMinutes(r.run_date);
    const due = h.expArr ?? h.expDep ?? 0;
    if (now > (h.expDep ?? due) + 120 || now < due - 1440) continue; // passed more than 2 h ago, or a day away
    const origin = h.seq === b.results[0].seq;
    const delay = origin ? h.depDelay : h.arrDelay;
    const st = origin ? h.depStatus : h.arrStatus;
    rows.push({ id: r.id, train: r.train, name: (r as any).trains?.name, date: r.run_date, sched: origin ? h.schedDep : h.schedArr, exp: origin ? h.expDep : h.expArr, delay, st, seq: h.seq, status: r.status, due });
  }
  rows.sort((a, b) => a.due - b.due);
  const name = options.find(([c]) => c === station)?.[1];
  return (
    <div className="space-y-5">
      <div className="intro"><h1>Station board</h1><p>Arrivals at one station, from real reports where there are any.</p></div>
      <section className="panel workpanel">
        <form className="mb-4 flex flex-wrap items-end gap-3">
          <label className="flex min-w-[220px] flex-1 flex-col gap-1">
            <span className="label">Station</span>
            <select name="at" defaultValue={station} className="input font-bold">{options.map(([c, n]) => <option key={c} value={c}>{n} ({c})</option>)}</select>
          </label>
          <button className="btn-primary">Show board</button>
        </form>
        {rows.length === 0 ? (
          <p className="subline py-6 text-center">No train is due at {name} in the next day.</p>
        ) : (
          <table className="board-table">
            <caption className="sr-only">Trains at {name}</caption>
            <thead><tr><th scope="col" className="w-[38%]">Train</th><th scope="col">Sched.</th><th scope="col">Real / est.</th><th scope="col" className="w-[24%]">Status</th></tr></thead>
            <tbody>
              {rows.map((x) => (
                <tr key={x.id}>
                  <td><Link href={`/run/${x.id}?stop=${x.seq}`} className="font-bold text-indigo-700 underline">{x.train}</Link><div className="subline">{x.name} · {x.date.slice(8)}/{x.date.slice(5, 7)}</div></td>
                  <td className="tabular-nums">{fmt(x.sched)}</td>
                  <td className="tabular-nums"><b>{fmt(x.exp)}</b><div className="subline">{x.st === "reported" ? "Staff report" : x.st === "feed" ? "Live feed" : x.st === "history" ? "Usual" : "Estimate"}</div></td>
                  <td>{x.status === "cancelled" ? <span className="status bad">Cancelled</span> : <span className={`status ${(x.delay ?? 0) <= 5 ? "ok" : ""}`}>{(x.delay ?? 0) <= 0 ? "On time" : `${x.delay} min late`}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
