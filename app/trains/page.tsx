import Link from "next/link";
import { resetReplays, startReplay } from "../actions";
import { fmt } from "@/lib/cascade";
import { loadRun, nowMinutes, todayIST } from "@/lib/run";
import { currentUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function Trains({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const { sb, user, profile } = await currentUser();
  await sb.rpc("ensure_runs");
  const { data: runs } = await sb.from("train_runs").select("id, train, run_date, kind, replay_of, status, trains(name)").order("run_date", { ascending: false });
  const { data: hist } = await sb.from("history_runs").select("train, run_date");
  const pastDates: Record<string, string[]> = {};
  for (const h of hist ?? []) (pastDates[h.train] ??= []).includes(h.run_date) || pastDates[h.train].push(h.run_date);
  const { data: trains } = await sb.from("trains").select("number, name, source");
  const { data: stops } = await sb.from("train_stops").select("train, seq, station, stations(name)").order("seq");
  const ql = q.toLowerCase();
  const match = (t: string) => {
    if (!ql) return true;
    const name = trains?.find((x) => x.number === t)?.name ?? "";
    const st = (stops ?? []).filter((s: any) => s.train === t).map((s: any) => `${s.station} ${s.stations?.name}`).join(" ");
    return `${t} ${name} ${st}`.toLowerCase().includes(ql);
  };
  const live = (runs ?? []).filter((r: any) => r.kind === "live" && match(r.train));
  const replays = (runs ?? []).filter((r: any) => r.kind === "replay");
  const cards = await Promise.all(
    live.map(async (r: any) => {
      const b = await loadRun(sb, r.id);
      const last = b?.results.at(-1);
      const now = nowMinutes(r.run_date);
      const ended = last?.expArr != null && now > last.expArr + 60;
      const started = b ? now >= (b.halts[0]?.schedDep ?? 0) - 30 : false;
      return { r, b, ended, started };
    }),
  );
  const staff = profile && ["station_master", "supervisor", "admin"].includes(profile.role);
  return (
    <div className="space-y-6">
      <form className="flex gap-2">
        <input name="q" defaultValue={q} placeholder="Train number, name or station (e.g. 12015, Jaipur)" className="input" />
        <button className="btn-primary">Search</button>
      </form>
      <section className="space-y-3">
        <h2 className="label">Runs today and yesterday</h2>
        {cards.filter((c) => !c.ended).map(({ r, b, started }) => (
          <Link key={r.id} href={`/run/${r.id}`} className="card block hover:ring-indigo-300">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-semibold">{r.train} · {r.trains?.name}</div>
                <div className="text-sm text-slate-500">Leaves {b?.results[0]?.name} {fmt(b?.halts[0]?.schedDep ?? null)} on {r.run_date} · {b?.halts.length} halts</div>
              </div>
              <span className={`chip ${started ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-700"}`}>{started ? "Running" : "Not started"}</span>
            </div>
          </Link>
        ))}
        {cards.every((c) => c.ended) && <p className="text-sm text-slate-500">No run matches right now. Try another search, or replay a real past run below.</p>}
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold">Replay a real past run</h2>
        <p className="text-sm text-slate-600">Works even when no train is running. The real recorded times of that day are replayed up to a halt you choose; {staff ? "then add a delay as station staff and watch the cascade." : "staff accounts can then add a delay."} Replays are private to you.</p>
        <form action={startReplay} className="grid gap-2 sm:grid-cols-4">
          <select name="train" className="input">{(trains ?? []).map((t) => <option key={t.number} value={t.number}>{t.number} {t.name}</option>)}</select>
          <select name="date" className="input" required>
            {Object.entries(pastDates).flatMap(([t, ds]) => ds.sort().reverse().map((d) => <option key={t + d} value={d}>{t} · {d}</option>))}
          </select>
          <select name="upto" className="input" defaultValue="5">
            {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>Up to halt {i + 1}</option>)}
          </select>
          <button className="btn-primary" disabled={!Object.keys(pastDates).length}>Start replay</button>
        </form>
        {!Object.keys(pastDates).length && <p className="text-xs text-amber-700">No real past runs loaded yet. An admin loads them from RailRadar.</p>}
        {replays.length > 0 && (
          <div className="space-y-1 text-sm">
            {replays.map((r: any) => <Link key={r.id} href={`/run/${r.id}`} className="block text-indigo-700 underline">Replay of {r.train}, real run on {r.replay_of}</Link>)}
            <form action={resetReplays}><button className="text-xs text-rose-700 underline">Reset my replays</button></form>
          </div>
        )}
      </section>
      {profile?.role === "passenger" && <p className="text-sm"><Link href="/request-role" className="text-indigo-700 underline">Station staff? Request access</Link></p>}
      <p className="text-xs text-slate-500">Timetable source: {[...new Set((trains ?? []).map((t) => t.source))].join("; ")}</p>
    </div>
  );
}
