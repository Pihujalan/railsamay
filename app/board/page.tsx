import Link from "next/link";
import Coach from "@/components/Coach";
import { fmt } from "@/lib/cascade";
import { loadRun, nowMinutes, todayIST } from "@/lib/run";
import { currentUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// Station board: every live run calling at one station, with its real or expected time.
export default async function Board({ searchParams }: { searchParams: Promise<{ at?: string; tour?: string }> }) {
  const { sb } = await currentUser();
  const { data: stops } = await sb.from("train_stops").select("station, stations(name)");
  const options = [...new Map((stops ?? []).map((s: any) => [s.station, s.stations?.name ?? s.station])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const { at, tour } = await searchParams;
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
    const leaves = h.expDep ?? due;
    // Today's calls at this station (earlier and due), plus anything due within the next day.
    if (r.run_date !== todayIST() && (now > leaves + 120 || now < due - 1440)) continue;
    const origin = h.seq === b.results[0].seq;
    const delay = origin ? h.depDelay : h.arrDelay;
    const st = origin ? h.depStatus : h.arrStatus;
    const realDep = h.depStatus === "feed" || h.depStatus === "reported";
    const realArr = h.arrStatus === "feed" || h.arrStatus === "reported";
    const gone = realDep || now > leaves + 3;
    const state = h.expDep === null && (realArr || now > due + 3) ? `Arrived ${fmt(h.expArr)}${realArr ? "" : " (est.)"}`
      : gone ? `Left ${fmt(h.expDep)}${realDep ? "" : " (est.)"}`
      : now >= due ? "At the platform now (est.)"
      : due - now <= 120 ? `Due in ${Math.max(1, Math.round(due - now))} min`
      : `Due ${fmt(due)}`;
    rows.push({ id: r.id, train: r.train, name: (r as any).trains?.name, date: r.run_date, sched: origin ? h.schedDep : h.schedArr, exp: origin ? h.expDep : h.expArr, delay, st, seq: h.seq, status: r.status, due, gone, state, platform: h.platform });
  }
  rows.sort((a, b) => a.due - b.due);
  const name = options.find(([c]) => c === station)?.[1];
  return (
    <div className="space-y-5">
      {tour === "5" && (
        <Coach
          label="Station board"
          steps={[
            { target: "board-pick", text: "Pick any station on these routes." },
            { target: "board", text: "Every train at that station today, like the screen on the platform." },
          ]}
          finish={<Link href="/how-it-works?tour=6" className="btn-primary">How it works</Link>}
        />
      )}
      <div className="intro"><h1>Station board</h1><p>Trains at one station today.</p></div>
      <section className="panel workpanel" data-coach="board">
        <form className="mb-4 flex flex-wrap items-end gap-3" data-coach="board-pick">
          <label className="flex min-w-[220px] flex-1 flex-col gap-1">
            <span className="label">Station</span>
            <select name="at" defaultValue={station} className="input font-bold">{options.map(([c, n]) => <option key={c} value={c}>{n} ({c})</option>)}</select>
          </label>
          <button className="btn-primary">Show board</button>
        </form>
        {rows.length === 0 ? (
          <p className="subline py-6 text-center">No train calls at {name} today or in the next day.</p>
        ) : (
          <>
            {[{ title: "Due", list: rows.filter((x) => !x.gone) }, { title: "Earlier today", list: rows.filter((x) => x.gone).reverse() }].map((g) => g.list.length > 0 && (
              <div key={g.title} className="mb-4">
                <h2 className="mb-2 text-base font-extrabold">{g.title}</h2>
                <table className="board-table">
                  <caption className="sr-only">{g.title} at {name}</caption>
                  <thead><tr><th scope="col" className="w-[38%]">Train</th><th scope="col">Expected</th><th scope="col">Actual</th><th scope="col" className="w-[26%]">Status</th></tr></thead>
                  <tbody>
                    {g.list.map((x) => (
                      <tr key={x.id} className={x.gone ? "opacity-80" : ""}>
                        <td><Link href={`/run/${x.id}?stop=${x.seq}&why=${x.seq}`} className="font-bold text-indigo-700 underline">{x.train}</Link><div className="subline">{x.name}{x.platform ? ` · PF ${x.platform}` : ""}</div></td>
                        <td className="tabular-nums">{fmt(x.sched)}</td>
                        <td className="tabular-nums"><b>{fmt(x.exp)}</b><div className="subline">{x.st === "reported" || x.st === "feed" ? "live" : "est."}</div></td>
                        <td>{x.status === "cancelled" ? <span className="status bad">Cancelled</span> : <span className={`status ${(x.delay ?? 0) <= 5 ? "ok" : ""}`}>{(x.delay ?? 0) <= 0 ? (x.delay ?? 0) < 0 ? `${-(x.delay ?? 0)} min early` : "On time" : `${x.delay} min late`}</span>}<div className="subline mt-1">{x.state}</div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </>
        )}
      </section>
    </div>
  );
}
