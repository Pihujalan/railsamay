import Link from "next/link";
import PushToggle from "@/components/PushToggle";
import { markRead, removeTrip } from "../actions";
import { currentUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function Alerts() {
  const { sb, user } = await currentUser();
  const [{ data: notes }, { data: trips }] = await Promise.all([
    sb.from("notifications").select("*").eq("user_id", user!.id).order("created_at", { ascending: false }).limit(50),
    sb.from("saved_trips").select("id, run_id, dest_seq, train_runs(train, run_date, kind)").eq("user_id", user!.id),
  ]);
  const t = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="space-y-6">
      <section className="card space-y-2">
        <h2 className="font-semibold">Phone alerts</h2>
        <PushToggle publicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""} />
        <p className="text-xs text-slate-500">On iPhone, add RailSamay to your Home Screen first (Share, Add to Home Screen), then turn alerts on. Every alert also appears below.</p>
      </section>
      <section className="card space-y-2">
        <h2 className="font-semibold">Saved trips</h2>
        {(trips ?? []).length === 0 && <p className="text-sm text-slate-500">Open a train and tap Save + alerts.</p>}
        {(trips ?? []).map((tr: any) => (
          <div key={tr.id} className="flex items-center justify-between text-sm">
            <Link href={`/run/${tr.run_id}?stop=${tr.dest_seq}`} className="text-indigo-700 underline">{tr.train_runs?.train} · {tr.train_runs?.kind === "replay" ? "replay" : tr.train_runs?.run_date} · halt {tr.dest_seq}</Link>
            <form action={removeTrip.bind(null, tr.id)}><button className="text-xs text-slate-500 underline">Remove</button></form>
          </div>
        ))}
      </section>
      <section className="card space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Alerts</h2>
          <form action={markRead}><button className="text-xs text-indigo-700 underline">Mark all read</button></form>
        </div>
        {(notes ?? []).length === 0 && <p className="text-sm text-slate-500">No alerts yet. You get one when your stop&apos;s expected time moves by 5 min or more, a reason is reported, or the train is 2 halts away.</p>}
        {(notes ?? []).map((n) => (
          <div key={n.id} className={`rounded-lg p-2 text-sm ${n.read_at ? "" : "bg-indigo-50"}`}>
            <div className="font-medium">{n.title} <span className="text-xs text-slate-500">{t(n.created_at)}</span></div>
            <div>{n.body}</div>
          </div>
        ))}
      </section>
    </div>
  );
}
