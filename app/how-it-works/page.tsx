import Link from "next/link";
import Coach from "@/components/Coach";

const flow = [
  { t: "Live feed", d: "Real times every hour" },
  { t: "Station staff", d: "One tap, plus a reason" },
  { t: "Later stations", d: "Each one updates by itself" },
  { t: "Passenger", d: "New time, the why, an alert" },
];

const cards: { h: string; p: string[] }[] = [
  { h: "Data", p: ["RailRadar live times (crowd-sourced GPS), 28 days of real runs per train, and Open-Meteo weather."] },
  { h: "Expected times", p: ["A late train never leaves early, and only makes up the time it usually makes up on each stretch."] },
  { h: "Why is it late?", p: ["The parts always add up to the total. Each part names a likely cause, and a reason from staff shows as confirmed."] },
  { h: "Permissions", p: ["Postgres Row Level Security: staff report only at their stations, and reports are never edited."] },
  { h: "Accuracy", p: ["Tested on runs the model never saw, against the simple guess. Shown per train."] },
  { h: "Limits", p: ["Free data plan: 2 trains live, once an hour. No track-sharing data, so cross-train conflicts are out of scope."] },
];

export default async function How({ searchParams }: { searchParams: Promise<{ tour?: string }> }) {
  const { tour } = await searchParams;
  return (
    <div className="space-y-5">
      {tour === "6" && (
        <Coach
          label="How it works"
          steps={[
            { target: "flow", text: "How a time travels: live feed, station staff, every later station, then your phone." },
            { text: "Staff sign up, then ask for access. A supervisor can report at any station, and an admin approves requests." },
          ]}
          finish={<Link href="/trains" className="btn-primary">Start using it</Link>}
        />
      )}
      <div className="intro"><h1>How RailSamay works</h1></div>
      <section className="grid gap-2 md:grid-cols-4" aria-label="How data flows" data-coach="flow">
        {flow.map((f, i) => (
          <div key={f.t} className="panel relative p-4">
                        <div className="font-extrabold text-indigo-700">{f.t}</div>
            <p className="subline mt-1">{f.d}</p>
          </div>
        ))}
      </section>
      <section className="grid gap-3 md:grid-cols-2">
        {cards.map((c) => (
          <div key={c.h} className="panel p-5">
            <h2 className="mb-2 text-base font-extrabold">{c.h}</h2>
            {c.p.map((x, i) => <p key={i} className="mb-2 text-sm leading-6 text-slate-700">{x}</p>)}
          </div>
        ))}
      </section>
      <p className="subline">Built with Next.js, Supabase and Vercel, on free tiers. <Link href="/trains" className="font-bold text-indigo-700 underline">Track a train</Link></p>
    </div>
  );
}
