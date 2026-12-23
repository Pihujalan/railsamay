import Coach from "@/components/Coach";
import Link from "next/link";
import PushToggle from "@/components/PushToggle";
import { markRead, removeTrip } from "../actions";
import { fmt } from "@/lib/cascade";
import { loadRun } from "@/lib/run";
import { currentUser } from "@/lib/supabase/server";
import SubmitButton from "@/components/SubmitButton";

export const dynamic = "force-dynamic";

export default async function MyJourneys({ searchParams }: { searchParams: Promise<{ tour?: string }> }) {
  const { tour } = await searchParams;
  const { sb, user } = await currentUser();
  const [{ data: notes }, { data: trips }] = await Promise.all([
    sb.from("notifications").select("*").eq("user_id", user!.id).order("created_at", { ascending: false }).limit(20),
    sb.from("saved_trips").select("id, run_id, dest_seq, train_runs(train, run_date, kind, trains(name))").eq("user_id", user!.id).order("created_at", { ascending: false }).limit(5),
  ]);
  const watched = await Promise.all(
    (trips ?? []).map(async (tr: any) => {
      const b = await loadRun(sb, tr.run_id);
      const h = b?.results.find((x) => x.seq === tr.dest_seq);
      return { tr, h };
    }),
  );
  const t = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  return (
    <div className="space-y-5">
      <div className="intro"><h1>My journeys</h1></div>
      {tour === "3" && (
        <Coach
          label="My journeys"
          steps={[
            { target: "alert-list", text: "Each alert in plain words: the new time and the reason staff gave." },
            { target: "watched", text: "The journeys you watch. Remove one any time." },
            { target: "push", text: "Phone alerts: when they are on, alerts reach you even with the app closed." },
          ]}
          finish={<Link href="/insights/12015?tour=4" className="btn-primary">See usual delays</Link>}
        />
      )}
      <div className="workspace">
        <div className="space-y-4">
          <section className="panel workpanel" aria-labelledby="w-h" data-coach="watched">
            <h3 id="w-h">Watched journeys</h3>
            {watched.length === 0 && (
              <div className="py-6 text-center">
                <p className="subline">No watched journeys yet. Open a train and tap Get delay alerts.</p>
                <Link href="/trains" className="btn-primary mt-3">Track a train</Link>
              </div>
            )}
            {watched.map(({ tr, h }) => (
              <div key={tr.id} className="row-item">
                <div>
                  <b>{tr.train_runs?.train} · {tr.train_runs?.trains?.name}</b>
                  <div className="subline">{h?.name ?? `Stop ${tr.dest_seq}`} · {tr.train_runs?.kind === "replay" ? "replay" : tr.train_runs?.run_date} · expected {fmt(h?.expArr ?? null)}{h?.arrDelay ? ` (${h.arrDelay > 0 ? "+" : ""}${h.arrDelay} min)` : ""}</div>
                </div>
                <div className="flex gap-2">
                  <Link href={`/run/${tr.run_id}?stop=${tr.dest_seq}`} className="btn-ghost">View</Link>
                  <form action={removeTrip.bind(null, tr.id)}><SubmitButton className="btn-ghost" aria-label={`Stop watching ${tr.train_runs?.train}`}>Remove</SubmitButton></form>
                </div>
              </div>
            ))}
          </section>
          <section className="panel workpanel space-y-2" aria-labelledby="p-h" data-coach="push">
            <h3 id="p-h">Phone alerts</h3>
            <PushToggle publicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""} />
            <p className="subline">iPhone: add to Home Screen first.</p>
          </section>
        </div>
        <section className="panel workpanel" aria-labelledby="a-h" data-coach="alert-list">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 id="a-h" className="!mb-0">Alerts</h3>
            {(notes ?? []).some((n) => !n.read_at) && <form action={markRead}><SubmitButton className="btn-ghost">Mark all read</SubmitButton></form>}
          </div>
          {(notes ?? []).length === 0 && <p className="subline">No alerts yet.</p>}
          {(notes ?? []).map((n) => (
            <div key={n.id} className={`border-b border-slate-200 py-3 last:border-0 ${n.read_at ? "" : "-mx-2 rounded-md bg-indigo-50 px-2"}`}>
              <div className="flex items-baseline justify-between gap-3"><b className="min-w-0">{n.title}</b><span className="subline shrink-0 whitespace-nowrap">{t(n.created_at)}</span></div>
              <p className="subline mt-1">{n.body}</p>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
