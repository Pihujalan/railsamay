import Link from "next/link";
import { redirect } from "next/navigation";
import QuickSignIn from "@/components/QuickSignIn";
import JourneyTrack from "@/components/JourneyTrack";
import { inShort } from "@/lib/inshort";
import { fmt } from "@/lib/cascade";
import { trainPosition } from "@/lib/position";
import { startTour } from "@/app/actions";
import { loadRun, nowMinutes, todayIST } from "@/lib/run";
import { delayText, sourceText, summarize } from "@/lib/summary";
import { adminClient } from "@/lib/supabase/admin";
import { currentUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// Today's live runs, read on the server: timetable data only, no one's personal data.
async function rightNow() {
  try {
    const db = adminClient();
    await db.rpc("ensure_runs");
    const today = todayIST();
    const yesterday = new Date(Date.parse(today + "T12:00:00+05:30") - 86400000).toISOString().slice(0, 10);
    const { data: runs } = await db.from("train_runs").select("id, train, run_date, status, trains(name)").eq("kind", "live").in("run_date", [today, yesterday]).order("train");
    const rows = await Promise.all((runs ?? []).map(async (r: any) => {
      const b = await loadRun(db, r.id);
      if (!b) return null;
      const now = nowMinutes(r.run_date);
      return { id: r.id, date: r.run_date as string, train: r.train, name: r.trains?.name ?? "", from: b.results[0]?.name, to: b.results.at(-1)?.name, results: b.results, history: b.history, now, ...summarize(b.results, now, r.status) };
    }));
    const all = rows.filter((x): x is NonNullable<typeof x> => Boolean(x));
    // Featured: a train with real live times, running now if possible, else the latest real run.
    const score = (x: (typeof all)[number]) => (x.realStops > 0 ? 1000 : 0) + (x.date === today ? 100 : 0) + (x.state === "moving" || x.state === "at" || x.state === "about_to_reach" ? 50 : 0) + x.realStops;
    const featured = [...all].sort((a, b) => score(b) - score(a))[0];
    return { board: all.filter((x) => x.date === today), featured: featured && featured.realStops > 0 ? featured : null };
  } catch {
    return { board: [], featured: null };
  }
}

function Featured({ f }: { f: NonNullable<Awaited<ReturnType<typeof rightNow>>["featured"]> }) {
  const pos = trainPosition(f.results, f.now);
  const ref = f.results[pos.next ?? pos.at];
  const sentence = inShort(f.results, ref.seq, f.history);
  const real = (x: string | null) => x === "feed" || x === "reported";
  const lastSeq = [...f.results].reverse().find((r) => real(r.arrStatus) || real(r.depStatus));
  const lastDep = lastSeq ? real(lastSeq.depStatus) : false;
  const lastUpdate = lastSeq ? `${lastDep ? "left" : "reached"} ${lastSeq.name} at ${fmt(lastDep ? lastSeq.expDep : lastSeq.expArr)} (${(lastDep ? lastSeq.depStatus : lastSeq.arrStatus) === "reported" ? "station staff" : "live feed"})` : null;
  return (
    <section className="panel workpanel feature-live" aria-labelledby="feat-h">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h2 id="feat-h" className="text-lg font-extrabold"><span className="live-dot" aria-hidden />{f.realStops > 0 && f.date === todayIST() ? "Live today" : "Latest real run"}: {f.train} {f.name}</h2>
        <span className={`status ${(f.delay ?? 0) > 5 ? "" : "ok"}`}>{delayText(f.delay) || "On time"}</span>
      </div>
      <p className="subline">Real times from the live feed at {f.realStops} of {f.results.length} stops{lastSeq ? `, last at ${lastSeq.name}` : ""}. Everything after that is estimated from 28 days of real runs.</p>
      <JourneyTrack results={f.results} nowMin={f.date === todayIST() ? f.now : null} destSeq={f.results.at(-1)!.seq} lastUpdate={lastUpdate} />
      {sentence && <p className="in-short"><b>Why:</b> {sentence}</p>}
      <div className="flex flex-wrap gap-3">
        <Link href={`/login?next=/run/${f.id}?why=${ref.seq}`} className="btn-primary">See every minute of this delay</Link>
        <form action={startTour}><button className="btn-ghost">Or take the 2-minute tour</button></form>
      </div>
    </section>
  );
}

export default async function Home() {
  const { user } = await currentUser();
  if (user) redirect("/trains");
  const { board, featured } = await rightNow();
  return (
    <div className="space-y-8 py-4">
      <section className="panel grid gap-6 p-6 md:grid-cols-[1.2fr_1fr] md:p-8">
        <div className="space-y-4">
          <h1 className="text-4xl font-extrabold leading-tight tracking-tight text-indigo-700 md:text-5xl">Know when your train arrives, and why it is late.</h1>
          <p className="text-lg text-slate-600">RailSamay turns real running times into an expected arrival at your stop. Tap any delay to see where every minute came from, and station staff can add the reason in one tap.</p>
          <div className="flex flex-wrap gap-3">
            <form action={startTour}><button className="btn-primary">Take the 2-minute tour</button></form>
            <Link href="/signup" className="btn-ghost">Create account</Link>
            <Link href="/login" className="btn-ghost">Sign in with email</Link>
          </div>
        </div>
        <div className="hidden md:block"><QuickSignIn /></div>
      </section>

      {featured && <Featured f={featured} />}
      <div className="md:hidden"><QuickSignIn /></div>

      <section className="grid gap-3 md:grid-cols-3" aria-label="What it does">
        <div className="panel p-4"><b>Passengers</b><p className="subline mt-1">Expected arrival at your stop, the usual range, a breakdown of every minute, and an alert when it moves.</p></div>
        <div className="panel p-4"><b>Station staff</b><p className="subline mt-1">Confirm a time in one tap, give a reason only when the station lost more than 5 minutes, and see the effect on every later station first.</p></div>
        <div className="panel p-4"><b>Real data</b><p className="subline mt-1">6 trains through Jaipur, 28 days of real runs, live times every hour, and every time labelled with its source.</p></div>
      </section>

      {board.length > 0 && (
        <section className="panel workpanel" aria-labelledby="now-h">
          <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
            <h2 id="now-h" className="text-lg font-extrabold">Right now</h2>
            <span className="subline">Today&apos;s runs · live where the feed has reported, otherwise estimated from past runs</span>
          </div>
          {board.map((r) => (
            <Link key={r.id} href={`/login?next=/run/${r.id}`} className="row-item hover:bg-slate-50">
              <div>
                <b>{r.train} · {r.name}</b>
                <div className="subline"><b className="text-slate-800">{r.where}</b>{sourceText(r)} · {r.from} to {r.to}</div>
              </div>
              <span className={`status ${r.state === "cancelled" ? "bad" : (r.delay ?? 0) > 5 ? "" : "ok"}`}>{r.state === "cancelled" ? "Cancelled" : delayText(r.delay) || "On time"}</span>
            </Link>
          ))}
        </section>
      )}
    </div>
  );
}
