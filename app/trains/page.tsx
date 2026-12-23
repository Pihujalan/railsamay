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

export default async function Trains({ searchParams }: { searchParams: Promise<{ tour?: string; run?: string }> }) {
  const { tour, run: tourRun } = await searchParams;
  const touring = tour === "0" && !!tourRun && /^[0-9a-f-]{36}$/.test(tourRun);
  const { sb, user, profile } = await currentUser();
  await sb.rpc("ensure_runs");
  const { data: runs } = await sb.from("train_runs").select("id, train, run_date, kind, replay_of, status, owner, created_at, trains(name)").order("run_date", { ascending: false });
  const { data: hist } = await sb.from("history_dates").select("train, run_date, synthetic");
  const synthetic = new Set((hist ?? []).filter((h: any) => h.synthetic).map((h: any) => `${h.train}:${h.run_date}`));
  const pastDates: Record<string, string[]> = {};
  for (const h of hist ?? []) (pastDates[h.train] ??= []).includes(h.run_date) || pastDates[h.train].push(h.run_date);
  const { data: trains } = await sb.from("trains").select("number, name, source");
  const { data: stops } = await sb.from("train_stops").select("train, seq, station, stations(name)").order("seq");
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
  const shownCards = cards.filter((c) => c.r.run_date === todayIST() || (c.sum?.realStops ?? 0) > 0);
  const staff = profile && ["station_master", "supervisor", "admin"].includes(profile.role);
  const formTrains = (trains ?? []).map((t) => ({
    number: t.number,
    name: t.name,
    stops: (stops ?? []).filter((s: any) => s.train === t.number).map((s: any) => ({ seq: s.seq, name: s.stations?.name ?? s.station })),
    runs: cards.filter((c) => c.r.train === t.number).map((c) => ({ id: c.r.id as string, date: c.r.run_date as string })),
  }));
  // On the tour, the form starts on the tour's replay (12015 to Gandhinagar Jaipur), so Track train opens it.
  const tourReplay = touring ? (runs ?? []).find((r: any) => r.id === tourRun) : null;
  if (tourReplay) formTrains.find((t) => t.number === tourReplay.train)?.runs.unshift({ id: tourReplay.id, date: tourReplay.replay_of ?? tourReplay.run_date, replay: true } as any);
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
      {touring && (
        <Coach
          label="Welcome"
          steps={[
            { target: "track-form", text: "This is how you track a train: pick the train, the date and the stop you're going to. On the tour, the lists hold only the tour train.", act: true },
            { target: "runs-today", text: "Today's trains, with where each one is now. You can open any of them from here." },
            { target: "replay-form", text: "Replay a real past day, so you can try the station desk any time." },
            { target: "track-form", text: "Your turn: pick your stop and press Track train. For the tour, the train is 12015 on a real past day.", act: true },
          ]}
          finish={<span className="text-sm font-semibold text-slate-600">Press Track train to go on</span>}
        />
      )}
      <div data-coach="track-form"><TrackForm trains={formTrains} tourRun={tourReplay?.id} startStop={tourReplay ? "Gandhinagar Jaipur" : undefined} /></div>

      <section className="panel workpanel" data-coach="runs-today">
        <h3>Or open one of today's trains</h3>
        {shownCards.length === 0 && <p className="subline py-4">No trains running right now.</p>}
        {shownCards.map((c) => (
          <Link key={c.r.id} href={`/run/${c.r.id}`} className="row-item hover:bg-slate-50">
            <div><b>{c.r.train} · {c.r.trains?.name}</b><div className="subline">{c.sum ? c.sum.where : ""}{c.sum && c.sum.realStops > 0 ? " · live" : ""}{c.r.run_date === todayIST() ? "" : " · yesterday"}</div></div>
            {status(c)}
          </Link>
        ))}
      </section>

      <details className="panel workpanel space-y-3" data-coach="replay-form" open={touring || undefined}>
        <summary className="cursor-pointer font-bold">Replay a real past day</summary>
        <p className="text-sm text-slate-600">Plays back a real recorded day, so you can add a delay as station staff any time.</p>
        <ReplayForm trains={(trains ?? []).map((t) => ({
          number: t.number, name: t.name,
          stops: (stops ?? []).filter((x: any) => x.train === t.number).map((x: any) => ({ seq: x.seq, name: x.stations?.name ?? x.station })),
          dates: (pastDates[t.number] ?? []).sort().reverse().map((d) => ({ date: d, synthetic: synthetic.has(`${t.number}:${d}`) })),
        }))} />
        {replays.length > 0 && (
          <div className="space-y-1 text-sm">
            {replays.map((r: any) => <Link key={r.id} href={`/run/${r.id}`} className="block min-h-[44px] py-2 font-bold text-indigo-700 underline">{r.train} · {new Date(r.replay_of + "T12:00:00+05:30").toLocaleDateString("en-IN", { day: "numeric", month: "short" })}, started {new Date(r.created_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" })}</Link>)}
            {!touring && <form action={resetReplays}><SubmitButton className="btn-ghost text-rose-700">Reset my replays</SubmitButton></form>}
          </div>
        )}
      </details>
      {profile?.role === "passenger" && <p className="text-sm"><Link href="/request-role" className="text-indigo-700 underline">Station staff? Request access</Link></p>}
    </div>
  );
}
