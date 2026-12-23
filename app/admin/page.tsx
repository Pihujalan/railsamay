import { redirect } from "next/navigation";
import AdminLoad from "@/components/AdminLoad";
import AdminLiveNow from "@/components/AdminLiveNow";
import { liveTrainList } from "@/lib/railradar";
import { todayIST } from "@/lib/run";
import { decideRequest, removeAccess } from "../actions";
import { currentUser } from "@/lib/supabase/server";
import SubmitButton from "@/components/SubmitButton";

export const dynamic = "force-dynamic";

export default async function Admin() {
  const { sb, profile } = await currentUser();
  if (profile?.role !== "admin") redirect("/trains");
  const [{ data: reqs }, { data: assigns }, { data: usage }, { data: events }, { data: trains }, { data: bt }] = await Promise.all([
    sb.from("role_requests").select("id, station, employee_id, status, created_at, profiles!role_requests_user_id_fkey(email, display_name)").order("created_at", { ascending: false }).limit(30),
    sb.from("station_assignments").select("user_id, station, profiles(email, role)"),
    sb.from("api_usage").select("*").order("month", { ascending: false }).limit(1),
    sb.from("run_events").select("id, seq, kind, actual_at, source, reason, note, entered_at, replaces, entered_by, train_runs(train, run_date, kind)").order("entered_at", { ascending: false }).limit(40),
    sb.from("trains").select("number, name, source, fetched_at"),
    sb.from("backtest").select("*"),
  ]);
  const { data: liveRuns } = await sb.from("train_runs").select("train, run_date, feed_checked_at").eq("kind", "live").eq("run_date", todayIST()).in("train", liveTrainList());
  const t = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="space-y-6">
      <section className="card space-y-2">
        <h2 className="font-semibold">Real data</h2>
        <p className="text-sm text-slate-600">RailRadar requests this month: <b>{usage?.[0]?.used ?? 0}</b> of {process.env.RAILRADAR_MONTHLY_CAP ?? 450} (free plan 500; errors count too).</p>
        <ul className="text-xs text-slate-600">{(trains ?? []).map((x) => <li key={x.number}>{x.number} {x.name}: {x.source}, {t(x.fetched_at)}</li>)}</ul>
        <h3 className="font-semibold">Live times</h3>
        <AdminLiveNow lastChecks={(liveRuns ?? []).map((r: any) => ({ train: r.train, date: r.run_date, checked: r.feed_checked_at }))} />
        <h3 className="font-semibold">Past runs</h3>
        <AdminLoad trainList={(trains ?? []).map((x) => x.number)} />
        {(bt ?? []).length > 0 && (
          <ul className="text-xs text-slate-600">{(bt ?? []).map((b) => <li key={b.train + b.method}>{b.train} {b.method === "railsamay" ? "RailSamay" : "carry delay forward"}: mean error {Number(b.mae)} min, {b.within_10 ?? "?"}% within 10 min, {b.train_runs ?? "?"} earlier runs to build, {b.runs} later runs to test</li>)}</ul>
        )}
      </section>

      <section className="card space-y-2">
        <h2 className="font-semibold">Station staff requests</h2>
        {(reqs ?? []).length === 0 && <p className="text-sm text-slate-500">None yet.</p>}
        {(reqs ?? []).map((r: any) => (
          <div key={r.id} className="flex items-center justify-between gap-2 text-sm">
            <span>{r.profiles?.email} · {r.station} · ID {r.employee_id} · <i>{r.status}</i></span>
            {r.status === "pending" && (
              <span className="flex gap-1">
                <form action={decideRequest.bind(null, r.id, true)}><SubmitButton className="btn-primary">Approve</SubmitButton></form>
                <form action={decideRequest.bind(null, r.id, false)}><SubmitButton className="btn-ghost">Reject</SubmitButton></form>
              </span>
            )}
          </div>
        ))}
      </section>

      <section className="card space-y-2">
        <h2 className="font-semibold">Station access</h2>
        {(assigns ?? []).map((a: any) => (
          <div key={a.user_id + a.station} className="flex items-center justify-between text-sm">
            <span>{a.profiles?.email} ({a.profiles?.role}) · {a.station}</span>
            <form action={removeAccess.bind(null, a.user_id, a.station)}><button className="text-xs text-rose-700 underline">Remove</button></form>
          </div>
        ))}
      </section>

      <section className="card space-y-2">
        <h2 className="font-semibold">Audit log (latest 40)</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-slate-500"><tr><th>When</th><th>Run</th><th>Halt</th><th>Time</th><th>Source</th><th>Reason</th></tr></thead>
            <tbody>
              {(events ?? []).map((e: any) => (
                <tr key={e.id} className="border-t border-slate-100">
                  <td>{t(e.entered_at)}</td>
                  <td>{e.train_runs?.train} {e.train_runs?.kind === "replay" ? "(replay)" : e.train_runs?.run_date}</td>
                  <td>{e.seq} {e.kind}</td>
                  <td>{t(e.actual_at)}</td>
                  <td>{e.source === "station_master" ? "staff" : "feed"}{e.replaces ? " · correction" : ""}</td>
                  <td>{e.reason ?? ""}{e.note ? ` (${e.note})` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
