import Link from "next/link";
import PushToggle from "@/components/PushToggle";
import { markRead, removeTrip } from "../actions";
import { fmt } from "@/lib/cascade";
import { loadRun } from "@/lib/run";
import { currentUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function MyJourneys() {
  const { sb, user } = await currentUser();
  const [{ data: notes }, { data: trips }] = await Promise.all([
    sb.from("notifications").select("*").eq("user_id", user!.id).order("created_at", { ascending: false }).limit(50),
    sb.from("saved_trips").select("id, run_id, dest_seq, train_runs(train, run_date, kind, trains(name))").eq("user_id", user!.id),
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
      <div className="intro"><h1>My journeys</h1><p>Trains you are watching, and every alert we have sent you.</p></div>
      <div className="workspace">
        <div className="space-y-4">
          <section className="panel workpanel" aria-labelledby="w-h">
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
                  <form action={removeTrip.bind(null, tr.id)}><button className="btn-ghost" aria-label={`Stop watching ${tr.train_runs?.train}`}>Remove</button></form>
                </div>
              </div>
            ))}
          </section>
          <section className="panel workpanel space-y-2" aria-labelledby="p-h">
            <h3 id="p-h">Phone alerts</h3>
            <PushToggle publicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""} />
            <p className="subline">On iPhone, add RailSamay to your Home Screen first (Share, then Add to Home Screen), then turn alerts on. Every alert also appears here.</p>
          </section>
        </div>
        <section className="panel workpanel" aria-labelledby="a-h">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 id="a-h" className="!mb-0">Alerts</h3>
            {(notes ?? []).some((n) => !n.read_at) && <form action={markRead}><button className="btn-ghost">Mark all read</button></form>}
          </div>
          {(notes ?? []).length === 0 && <p className="subline">No alerts yet. You get one when your stop&apos;s expected time moves by 5 min or more, a reason is reported, or the train is 2 stops away.</p>}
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
