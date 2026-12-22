import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/supabase/server";

export default async function Home() {
  const { user } = await currentUser();
  if (user) redirect("/trains");
  return (
    <div className="space-y-6 py-6">
      <h1 className="text-3xl font-bold tracking-tight">Know when your train arrives, and why it is late.</h1>
      <p className="text-slate-600">RailSamay turns real reported times into an expected arrival at your stop. Tap any delay to see exactly where it came from: what carried over, what happened on the way, and what station staff reported.</p>
      <div className="flex gap-3">
        <Link href="/signup" className="btn-primary">Create account</Link>
        <Link href="/login" className="btn-ghost">Sign in</Link>
      </div>
      <ul className="grid gap-3 sm:grid-cols-3 text-sm">
        <li className="card"><b>Passengers</b><br />Expected arrival, the usual range, and a breakdown of every minute.</li>
        <li className="card"><b>Station staff</b><br />Two taps to record a real time. The knock-on effect is shown before saving.</li>
        <li className="card"><b>Real data</b><br />Today&apos;s timetables and observed running times, labelled with their source.</li>
      </ul>
    </div>
  );
}
