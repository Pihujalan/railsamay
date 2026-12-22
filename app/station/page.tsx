import { quickSignIn } from "@/app/actions";
import { redirect } from "next/navigation";
import StationDesk from "@/components/StationDesk";
import { fmt } from "@/lib/cascade";
import { loadRun, nowMinutes, REASONS } from "@/lib/run";
import { currentUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function Station({ searchParams }: { searchParams: Promise<{ at?: string; run?: string; tour?: string }> }) {
  const { sb, user, profile } = await currentUser();
  if (!profile || !["station_master", "supervisor", "admin"].includes(profile.role)) redirect("/request-role");
  const wide = profile.role !== "station_master";
  const { data: assigned } = await sb.from("station_assignments").select("station").eq("user_id", user!.id);
  const { data: allStations } = await sb.from("train_stops").select("station, stations(name)");
  const options = wide
    ? [...new Map((allStations ?? []).map((s: any) => [s.station, s.stations?.name ?? s.station])).entries()]
    : [...new Map((allStations ?? []).filter((s: any) => (assigned ?? []).some((a) => a.station === s.station)).map((s: any) => [s.station, s.stations?.name ?? s.station])).entries()];
  const { at, run: tourRun, tour } = await searchParams;
  const station = at && options.some(([c]) => c === at) ? at : options.find(([c]) => c === "JP")?.[0] ?? options[0]?.[0];
  if (!station) return <p className="card text-sm">No station is assigned to you yet. An admin assigns stations.</p>;

  await sb.rpc("ensure_runs");
  const { data: runs } = await sb.from("train_runs").select("id, train, run_date, kind, replay_of, owner, created_at, trains(name)");
  // Keep the desk short (and fast): every live run, but only the 3 newest replays plus the one the tour opened.
  const replays = (runs ?? []).filter((r) => r.kind === "replay").sort((a: any, b: any) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));
  const keep = new Set([...replays.slice(0, 3).map((r) => r.id), ...(tourRun ? [tourRun] : [])]);
  const shown = (runs ?? []).filter((r) => r.kind !== "replay" || keep.has(r.id));
  const rows = [];
  for (const r of shown) {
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
      label: `${r.train} ${(r as any).trains?.name}${replay ? ` · replay of real run ${r.replay_of} · ${r.owner === user?.id ? "yours" : "shared"}, started ${new Date((r as any).created_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" })}, ${((n) => `${n} staff report${n === 1 ? "" : "s"}`)(b.reports.filter((x) => x.source === "station_master").length)}` : ` · ${r.run_date}`}`,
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
      // Prefill: a time the live feed already has, else the expected time on a replay, else the clock now.
      defaultArr: h.arrReport ? h.arrReport.at : replay ? (h.expArr ?? 0) : now!,
      defaultDep: h.depReport ? h.depReport.at : replay ? (h.expDep ?? 0) : now!,
      srcArr: h.arrReport ? (h.arrReport.source === "live_feed" ? "live feed" : "earlier report") : replay ? "expected time" : "clock now",
      srcDep: h.depReport ? (h.depReport.source === "live_feed" ? "live feed" : "earlier report") : replay ? "expected time" : "clock now",
    });
  }
  rows.sort((a, b) => a.sortKey - b.sortKey);

  // Report history: staff entries at this station, newest first (append-only, corrections point at what they replace).
  const { data: stationStops } = await sb.from("train_stops").select("train, seq").eq("station", station);
  const { data: evs } = await sb.from("run_events").select("id, run_id, seq, kind, actual_at, reason, note, entered_at, replaces, train_runs(train, kind)").eq("source", "station_master").order("entered_at", { ascending: false }).limit(200);
  const here = new Set((stationStops ?? []).map((s) => `${s.train}:${s.seq}`));
  const ist = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour12: false, ...o });
  const history = (evs ?? []).filter((e: any) => here.has(`${e.train_runs?.train}:${e.seq}`)).slice(0, 12).map((e: any) => ({
    id: e.id, when: ist(e.entered_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }), train: e.train_runs?.train ?? "",
    kind: e.kind, at: ist(e.actual_at, { hour: "2-digit", minute: "2-digit" }), reason: e.reason, note: e.note, corrected: e.replaces !== null, replay: e.train_runs?.kind === "replay",
  }));
  const stationName = options.find(([c]) => c === station)?.[1];

  return (
    <div className="space-y-5">
      <div className="intro flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1>Station desk</h1>
          <p>Record a real arrival or departure at {stationName} and see how it moves every later station.</p>
        </div>
        <form className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">
            <span className="label">{wide ? "Any station" : options.length > 1 ? "Your stations" : "Your station"}</span>
            <select name="at" defaultValue={station} className="input w-auto font-bold">
              {options.map(([c, n]) => <option key={c} value={c}>{n} ({c})</option>)}
            </select>
          </label>
          {options.length > 1 && <button className="btn-ghost">Open</button>}
        </form>
      </div>
      {profile.demo && (
        <p className="rounded-md bg-violet-50 p-3 text-sm text-violet-900 ring-1 ring-violet-200" role="note">
          You&apos;re using a reviewer account. Check impact works on any train, and you can submit reports on replays of real past runs. Live trains stay real, so submitting on them is turned off. <a href="/trains" className="font-bold underline">Start a replay</a>
        </p>
      )}
      {tour && tourRun && (
        <div className="tour" role="note">
          <b>Tour, step 2 of 3: you are the Jaipur station master.</b> The demo replay is selected and the departure time is filled in. To make the train late, tap <b>Change time</b> and set about 30 minutes after the scheduled 10:45, tap what happened, then <b>Confirm departure</b>.
          <form action={quickSignIn.bind(null, "passenger", `/run/${tourRun}?stop=KSG&why=KSG&tour=3`)}><button className="btn-primary mt-2">Next: see it as the passenger</button></form>
        </div>
      )}
      <StationDesk key={station} rows={rows} reasons={[...REASONS]} history={history} reviewer={!!profile.demo} initial={tourRun ? { kind: "dep", runId: tourRun } : undefined} />
    </div>
  );
}
