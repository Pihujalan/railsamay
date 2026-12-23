import Link from "next/link";
import TrackForm from "@/components/TrackForm";
import ReplayForm from "@/components/ReplayForm";
import { resetReplays, startTour } from "../actions";
import { fmt } from "@/lib/cascade";
import { loadRun, nowMinutes, todayIST } from "@/lib/run";
import { delayText, summarize } from "@/lib/summary";
import { currentUser } from "@/lib/supabase/server";
import SubmitButton from "@/components/SubmitButton";
import Coach from "@/components/Coach";

export const dynamic = "force-dynamic";

export default async function Trains({ searchParams }: { searchParams: Promise<{ q?: string; tour?: string; run?: string }> }) {
  const { q = "", tour, run: tourRun } = await searchParams;
  const { sb, user, profile } = await currentUser();
  await sb.rpc("ensure_runs");
  const { data: runs } = await sb.from("train_runs").select("id, train, run_date, kind, replay_of, status, owner, created_at, trains(name)").order("run_date", { ascending: false });
  const { data: hist } = await sb.from("history_dates").select("train, run_date, synthetic");
  const synthetic = new Set((hist ?? []).filter((h: any) => h.synthetic).map((h: any) => `${h.train}:${h.run_date}`));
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
  const allLive = (runs ?? []).filter((r: any) => r.kind === "live");
  const replays = (runs ?? []).filter((r: any) => r.kind === "replay").sort((a: any, b: any) => (b.created_at ?? "").localeCompare(a.created_at ?? "")).slice(0, 3);
  const cards = await Promise.all(
    allLive.map(async (r: any) => {
      const b = await loadRun(sb, r.id);
      const last = b?.results.at(-1);
      const now = nowMinutes(r.run_date);
      const ended = last?.expArr != null && now > last.expArr + 60;
      const started = b ? now >= (b.halts[0]?.schedDep ?? 0) - 30 : false;
      const sum = b ? summarize(b.results, now, r.status) : null;
      return { r, b, ended, started, sum };
    }),
  );
  // Yesterday's runs only when the feed or staff gave real times; the full real past runs are under Replay.
  // The search only filters this list; the Track form above always offers every run.
  const shownCards = cards.filter((c) => match(c.r.train) && (c.r.run_date === todayIST() || (c.sum?.realStops ?? 0) > 0));
  const staff = profile && ["station_master", "supervisor", "admin"].includes(profile.role);
  const formTrains = (trains ?? []).map((t) => ({
    number: t.number,
    name: t.name,
    stops: (stops ?? []).filter((s: any) => s.train === t.number).map((s: any) => ({ seq: s.seq, name: s.stations?.name ?? s.station })),
    runs: cards.filter((c) => c.r.train === t.number).map((c) => ({ id: c.r.id as string, date: c.r.run_date as string })),
  }));
  const status = (c: (typeof cards)[number]) => {
    if (c.sum) {
      const d = c.sum.delay;
      const cls = c.sum.state === "cancelled" ? "bad" : d === null || d <= 5 ? "ok" : "";
      return <span className={`status ${cls}`}>{c.sum.state === "cancelled" ? "Cancelled" : delayText(d) || "On time"}</span>;
    }
    const real = c.b?.results.filter((x) => x.arrStatus === "reported" || x.arrStatus === "feed" || x.depStatus === "reported" || x.depStatus === "feed").at(-1);
    const delay = real ? (real.depDelay ?? real.arrDelay ?? 0) : null;
    if (c.r.status === "cancelled") return <span className="status bad">Cancelled</span>;
    if (c.ended) return <span className="status plain">Arrived</span>;
    if (!c.started) return <span className="status plain">Not started</span>;
    if (delay !== null && delay > 5) return <span className="status">{delay} min late</span>;
    return <span className="status ok">{delay === null ? "Running" : "On time"}</span>;
  };
  return (
    <div className="space-y-6">
      <div className="intro flex flex-wrap items-end justify-between gap-2">
        <div><h1>Track your train</h1></div>
        <div className="flex items-center gap-3">
          {profile?.demo && <form action={startTour}><SubmitButton className="btn-primary">Take the guided tour</SubmitButton></form>}
        </div>
      </div>
      {tour === "0" && tourRun && /^[0-9a-f-]{36}$/.test(tourRun) && (
        <Coach
          label="Welcome"
          steps={[
            { target: "track-form", text: "This is where you pick a train and your stop, then press Track train." },
            { target: "runs-today", text: "Every train running today. Search by number or station." },
            { target: "replay-form", text: "Replay a real past day, so you can try the station desk any time." },
            { target: "request", text: "Station staff ask for access here. An admin approves it." },
          ]}
          finish={<Link href={`/run/${tourRun}?stop=GADJ&tour=1`} className="btn-primary">Open a train</Link>}
        />
      )}
      <div data-coach="track-form"><TrackForm trains={formTrains} /></div>

      <section className="panel workpanel" data-coach="runs-today">
        <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
          <h3 className="!mb-0">Runs today</h3>
          <form className="flex gap-2"><label htmlFor="q" className="sr-only">Search trains or stations</label><input id="q" name="q" defaultValue={q} placeholder="Search 12015, Jaipur" className="input w-56" /><button className="btn-ghost">Search</button></form>
        </div>
        {shownCards.length === 0 && <p className="subline py-4">No train matches.</p>}
        {shownCards.map((c) => (
          <Link key={c.r.id} href={`/run/${c.r.id}`} className="row-item hover:bg-slate-50">
            <div><b>{c.r.train} · {c.r.trains?.name}</b><div className="subline">{c.sum ? c.sum.where : ""}{c.sum && c.sum.realStops > 0 ? " · live" : ""}{c.r.run_date === todayIST() ? "" : " · yesterday"}</div></div>
            {status(c)}
          </Link>
        ))}
      </section>

      <section className="panel workpanel space-y-3" data-coach="replay-form">
        <h3>Replay a real past run</h3>
        <p className="text-sm text-slate-600">Replay a real day, then add a delay as staff.</p>
        <ReplayForm trains={(trains ?? []).map((t) => ({
          number: t.number, name: t.name,
          stops: (stops ?? []).filter((x: any) => x.train === t.number).map((x: any) => ({ seq: x.seq, name: x.stations?.name ?? x.station })),
          dates: (pastDates[t.number] ?? []).sort().reverse().map((d) => ({ date: d, synthetic: synthetic.has(`${t.number}:${d}`) })),
        }))} />
        {replays.length > 0 && (
          <div className="space-y-1 text-sm">
            {replays.map((r: any) => <Link key={r.id} href={`/run/${r.id}`} className="block min-h-[44px] py-2 font-bold text-indigo-700 underline">{r.train} · {new Date(r.replay_of + "T12:00:00+05:30").toLocaleDateString("en-IN", { day: "numeric", month: "short" })}, started {new Date(r.created_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" })}</Link>)}
            <form action={resetReplays}><SubmitButton className="btn-ghost text-rose-700">Reset my replays</SubmitButton></form>
          </div>
        )}
      </section>
      {profile?.role === "passenger" && <p className="text-sm" data-coach="request"><Link href="/request-role" className="text-indigo-700 underline">Station staff? Request access</Link></p>}
    </div>
  );
}
