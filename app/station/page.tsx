import { redirect } from "next/navigation";
import StationDesk from "@/components/StationDesk";
import { fmt } from "@/lib/cascade";
import { loadRun, nowMinutes, REASONS } from "@/lib/run";
import { currentUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function Station({ searchParams }: { searchParams: Promise<{ at?: string }> }) {
  const { sb, user, profile } = await currentUser();
  if (!profile || !["station_master", "supervisor", "admin"].includes(profile.role)) redirect("/request-role");
  const wide = profile.role !== "station_master";
  const { data: assigned } = await sb.from("station_assignments").select("station").eq("user_id", user!.id);
  const { data: allStations } = await sb.from("train_stops").select("station, stations(name)");
  const options = wide
    ? [...new Map((allStations ?? []).map((s: any) => [s.station, s.stations?.name ?? s.station])).entries()]
    : [...new Map((allStations ?? []).filter((s: any) => (assigned ?? []).some((a) => a.station === s.station)).map((s: any) => [s.station, s.stations?.name ?? s.station])).entries()];
  const { at } = await searchParams;
  const station = at && options.some(([c]) => c === at) ? at : options[0]?.[0];
  if (!station) return <p className="card text-sm">No station is assigned to you yet. An admin assigns stations.</p>;

  await sb.rpc("ensure_runs");
  const { data: runs } = await sb.from("train_runs").select("id, train, run_date, kind, replay_of, owner, trains(name)");
  const rows = [];
  for (const r of runs ?? []) {
    const b = await loadRun(sb, r.id);
    const h = b?.results.find((x) => x.code === station);
    if (!b || !h) continue;
    const replay = r.kind === "replay";
    const now = replay ? null : nowMinutes(r.run_date);
    const due = h.expArr ?? h.expDep ?? 0;
    // Live runs: show trains due from 3 hours ago to 8 hours ahead. Replays: always.
    if (!replay && (now! < due - 480 || now! > (h.expDep ?? due) + 180)) continue;
    rows.push({
      runId: r.id,
      label: `${r.train} ${(r as any).trains?.name}${replay ? ` · replay of real run ${r.replay_of}` : ` · ${r.run_date}`}`,
      replay,
      seq: h.seq,
      name: h.name,
      schedArr: h.schedArr, schedDep: h.schedDep,
      expArr: fmt(h.expArr), expDep: fmt(h.expDep),
      arrDelay: h.arrDelay, depDelay: h.depDelay,
      arrDone: Boolean(h.arrReport), depDone: Boolean(h.depReport),
      arrSource: h.arrReport?.source ?? null, depSource: h.depReport?.source ?? null,
      sortKey: due,
      runDate: r.run_date,
      defaultAt: replay ? Math.max(...b.reports.map((x) => x.at), h.expArr ?? h.expDep ?? 0) : now!,
    });
  }
  rows.sort((a, b) => a.sortKey - b.sortKey);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-bold">Today at</h1>
        <form className="flex gap-2">
          <select name="at" defaultValue={station} className="input w-auto font-semibold">
            {options.map(([c, n]) => <option key={c} value={c}>{n} ({c})</option>)}
          </select>
          <button className="btn-ghost">Go</button>
        </form>
        <span className="text-xs text-slate-500">{wide ? `${profile.role}: all stations` : `${options.length} assigned station${options.length > 1 ? "s" : ""}`}</span>
      </div>
      <StationDesk rows={rows} reasons={[...REASONS]} />
    </div>
  );
}
