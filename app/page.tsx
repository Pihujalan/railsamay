import Link from "next/link";
import { redirect } from "next/navigation";
import QuickSignIn from "@/components/QuickSignIn";
import JourneyTrack from "@/components/JourneyTrack";
import { inShort } from "@/lib/inshort";
import { fmt } from "@/lib/cascade";
import { trainPosition } from "@/lib/position";
import { weatherAlong } from "@/lib/weather";
import { startTour } from "@/app/actions";
import { loadRun, nowMinutes, todayIST } from "@/lib/run";
import { delayText, summarize } from "@/lib/summary";
import { adminClient } from "@/lib/supabase/admin";
import { currentUser } from "@/lib/supabase/server";
import SubmitButton from "@/components/SubmitButton";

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
      return { id: r.id, date: r.run_date as string, train: r.train, name: r.trains?.name ?? "", from: b.results[0]?.name, to: b.results.at(-1)?.name, results: b.results, history: b.history, stretch: b.stretch, originReason: b.originReason, coords: b.coords, now, ...summarize(b.results, now, r.status) };
    }));
    const all = rows.filter((x): x is NonNullable<typeof x> => Boolean(x));
    // Featured: a train with real live times, running now if possible, else the latest real run.
    const score = (x: (typeof all)[number]) => (x.realStops > 0 ? 1000 : 0) + (x.date === today ? 100 : 0) + (x.state === "moving" || x.state === "at" || x.state === "about_to_reach" ? 50 : 0) + x.realStops;
    const featured = [...all].sort((a, b) => score(b) - score(a))[0];
    const f = featured && featured.realStops > 0 ? featured : null;
    const weather = f ? await weatherAlong(f.results, f.coords, f.date) : {};
    return { board: all.filter((x) => x.date === today), featured: f ? { ...f, weather } : null };
  } catch {
    return { board: [], featured: null };
  }
}

function Featured({ f }: { f: NonNullable<Awaited<ReturnType<typeof rightNow>>["featured"]> }) {
  const pos = trainPosition(f.results, f.now);
  const ref = f.results[pos.next ?? pos.at];
  const sentence = inShort(f.results, ref.seq, f.history, f.originReason, { weather: f.weather, stretch: f.stretch });
  const real = (x: string | null) => x === "feed" || x === "reported";
  const lastSeq = [...f.results].reverse().find((r) => real(r.arrStatus) || real(r.depStatus));
  const lastDep = lastSeq ? real(lastSeq.depStatus) : false;
  const lastUpdate = lastSeq ? `${lastDep ? "left" : "reached"} ${lastSeq.name} at ${fmt(lastDep ? lastSeq.expDep : lastSeq.expArr)} (${(lastDep ? lastSeq.depStatus : lastSeq.arrStatus) === "reported" ? "station staff" : "live feed"})` : null;
  return (
    <section className="panel workpanel feature-live" aria-labelledby="feat-h">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h2 id="feat-h" className="text-lg font-extrabold"><span className="live-dot" aria-hidden />{f.date === todayIST() ? "Live" : "Yesterday"} · {f.train} {f.name}</h2>
        <span className={`status ${(f.delay ?? 0) > 5 ? "" : "ok"}`}>{delayText(f.delay) || "On time"}</span>
      </div>
      <JourneyTrack results={f.results} nowMin={f.date === todayIST() ? f.now : null} destSeq={-1} lastUpdate={lastUpdate} />
      {sentence && <p className="in-short">{sentence}</p>}
      <div className="flex flex-wrap gap-3">
        <Link href={`/login?next=/run/${f.id}?why=${ref.seq}`} className="btn-primary">See why</Link>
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
          <h1 className="text-4xl font-extrabold leading-tight tracking-tight text-indigo-700 md:text-5xl">Where is my train, and why is it late?</h1>
          <p className="text-lg text-slate-600">Live trains through Jaipur, on real data.</p>
          <div className="flex flex-wrap gap-3">
            <form action={startTour}><SubmitButton className="btn-primary">Take the guided tour</SubmitButton></form>
            <Link href="/login" className="btn-ghost">Sign in</Link>
          </div>
        </div>
        <div className="hidden md:block"><QuickSignIn /></div>
      </section>

      {featured && <Featured f={featured} />}
      <div className="md:hidden"><QuickSignIn /></div>


      {board.length > 0 && (
        <section className="panel workpanel" aria-labelledby="now-h">
          <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
            <h2 id="now-h" className="text-lg font-extrabold">Today</h2>
          </div>
          {board.map((r) => (
            <Link key={r.id} href={`/login?next=/run/${r.id}`} className="row-item hover:bg-slate-50">
              <div>
                <b>{r.train} · {r.name}</b>
                <div className="subline">{r.where}{r.live || r.realStops > 0 ? " · live" : ""}</div>
              </div>
              <span className={`status ${r.state === "cancelled" ? "bad" : (r.delay ?? 0) > 5 ? "" : "ok"}`}>{r.state === "cancelled" ? "Cancelled" : delayText(r.delay) || "On time"}</span>
            </Link>
          ))}
        </section>
      )}
    </div>
  );
}
