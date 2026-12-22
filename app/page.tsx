import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/supabase/server";

export default async function Home() {
  const { user } = await currentUser();
  if (user) redirect("/trains");
  return (
    <div className="space-y-8 py-4">
      <section className="panel grid gap-6 p-6 md:grid-cols-[1.2fr_1fr] md:p-10">
        <div className="space-y-4">
          <h1 className="text-4xl font-extrabold leading-tight tracking-tight text-indigo-700 md:text-5xl">Know when your train arrives, and why it is late.</h1>
          <p className="text-lg text-slate-600">RailSamay turns real reported times into an expected arrival at your stop. Tap any delay to see where every minute came from.</p>
          <div className="flex flex-wrap gap-3">
            <Link href="/signup" className="btn-primary">Create account</Link>
            <Link href="/login" className="btn-ghost">Sign in</Link>
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-5" aria-label="Example breakdown">
          <div className="label">Example · Jaipur arrival</div>
          <div className="mt-1 flex items-baseline gap-3"><span className="clock text-indigo-700">11:04</span><span className="late-big">29 min late</span></div>
          <div className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between"><span>Left New Delhi late · fog</span><b className="text-amber-800">+25 min</b></div>
            <div className="flex justify-between"><span>Alwar · signal failure</span><b className="text-amber-800">+13 min</b></div>
            <div className="flex justify-between"><span>Made up on the way</span><b className="text-emerald-800">−9 min</b></div>
          </div>
        </div>
      </section>
      <ul className="grid gap-4 sm:grid-cols-3">
        <li className="card"><b>Passengers</b><p className="subline mt-1">Expected arrival, the usual range, and a breakdown of every minute, with alerts when it moves.</p></li>
        <li className="card"><b>Station staff</b><p className="subline mt-1">Record a real time in two taps and see the knock-on effect on every later station before saving.</p></li>
        <li className="card"><b>Real data</b><p className="subline mt-1">Today&apos;s timetables and observed running times, each labelled with where it came from.</p></li>
      </ul>
    </div>
  );
}
