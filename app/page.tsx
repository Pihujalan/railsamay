import Link from "next/link";
import { redirect } from "next/navigation";
import QuickSignIn from "@/components/QuickSignIn";
import { startTour } from "@/app/actions";
import { loadRun, nowMinutes, todayIST } from "@/lib/run";
import { delayText, summarize } from "@/lib/summary";
import { adminClient } from "@/lib/supabase/admin";
import { currentUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// Today's live runs, read on the server: timetable data only, no one's personal data.
async function rightNow() {
  try {
    const db = adminClient();
    await db.rpc("ensure_runs");
    const { data: runs } = await db.from("train_runs").select("id, train, run_date, status, trains(name)").eq("kind", "live").eq("run_date", todayIST()).order("train");
    const rows = await Promise.all((runs ?? []).map(async (r: any) => {
      const b = await loadRun(db, r.id);
      if (!b) return null;
      return { id: r.id, train: r.train, name: r.trains?.name ?? "", from: b.results[0]?.name, to: b.results.at(-1)?.name, ...summarize(b.results, nowMinutes(r.run_date), r.status) };
    }));
    return rows.filter((x): x is NonNullable<typeof x> => Boolean(x));
  } catch {
    return [];
  }
}

export default async function Home() {
  const { user } = await currentUser();
  if (user) redirect("/trains");
  const board = await rightNow();
  return (
    <div className="space-y-8 py-4">
      <section className="panel grid gap-6 p-6 md:grid-cols-[1.2fr_1fr] md:p-10">
        <div className="space-y-4">
          <h1 className="text-4xl font-extrabold leading-tight tracking-tight text-indigo-700 md:text-5xl">Know when your train arrives, and why it is late.</h1>
          <p className="text-lg text-slate-600">RailSamay turns real running times into an expected arrival at your stop. Tap any delay to see where every minute came from, and station staff can add the reason in one tap.</p>
          <ul className="space-y-1 text-sm text-slate-700">
            <li>• <b>Passengers:</b> expected arrival, the usual range, a breakdown of every minute, alerts when it moves.</li>
            <li>• <b>Station staff:</b> enter a real time, see the knock-on effect on every later station before saving.</li>
            <li>• <b>Real data:</b> 6 trains through Jaipur, 28 days of real runs, every time labelled with its source.</li>
          </ul>
          <div className="flex flex-wrap gap-3">
            <form action={startTour}><button className="btn-primary">Take the 2-minute tour</button></form>
            <Link href="/signup" className="btn-ghost">Create account</Link>
            <Link href="/login" className="btn-ghost">Sign in with email</Link>
          </div>
        </div>
        <QuickSignIn />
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
                <div className="subline"><b className="text-slate-800">{r.where}</b>{r.state !== "not_started" ? (r.live ? " · live" : " · estimate") : ""} · {r.from} to {r.to}</div>
              </div>
              <span className={`status ${r.state === "cancelled" ? "bad" : (r.delay ?? 0) > 5 ? "" : "ok"}`}>{r.state === "cancelled" ? "Cancelled" : delayText(r.delay) || "On time"}</span>
            </Link>
          ))}
        </section>
      )}
    </div>
  );
}
