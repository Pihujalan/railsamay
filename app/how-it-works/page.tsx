import Link from "next/link";

const flow = [
  { t: "Live feed", d: "RailRadar API, fetched every hour by a database job, for 12015 and 12016" },
  { t: "Station staff", d: "One-tap confirm on the Station desk, with a reason when the station lost over 5 min" },
  { t: "Delay cascade", d: "Recalculates every later station from the newest real time and 28 days of real runs" },
  { t: "Passenger", d: "Expected arrival, the journey line, the why panel and an alert when it moves" },
];

const cards: { h: string; p: string[] }[] = [
  {
    h: "Data",
    p: [
      "Timetables and real running times come from the RailRadar API (crowd-sourced GPS, not official Indian Railways data). NTES and IRCTC have no public API.",
      "28 days of real past runs are stored for each of the 6 trains through Jaipur. Weather comes from Open-Meteo. Every time on screen says where it came from: live feed, station staff, estimate or usual.",
    ],
  },
  {
    h: "Expected times",
    p: [
      "A late train never leaves a station before its scheduled time. On each stretch it takes the median real running time from past runs, so it only makes up the time it usually makes up.",
      "Each new real time restarts the chain from that station. Before any real time, the estimate is the median of past runs at your stop, with the usual range.",
    ],
  },
  {
    h: "Why is it late?",
    p: [
      "Every delay splits into parts that add up exactly to the total: leaving late, time lost or made up between stations, and longer stops.",
      "A cause appears only when station staff give one. Otherwise each part is compared with past runs (for example, 7 min worse than usual on this stretch), and Likely factors lists timetable slack and weather, marked as not confirmed.",
    ],
  },
  {
    h: "Permissions",
    p: [
      "Real sign-in with Supabase Auth. Row Level Security in Postgres enforces the roles: a station master can only report at their assigned stations, a passenger can't report at all, nobody can change their own role, and reports are never edited or deleted. A correction is a new entry that points to the one it replaces.",
      "The one-click reviewer accounts can only report on replays of real past runs, so live trains stay real.",
    ],
  },
  {
    h: "Alerts",
    p: [
      "Save a journey and you get an alert when your expected arrival moves by 5 minutes or more, when a reason is reported, and when the train is one stop away. Alerts land in the bell, and as phone notifications once phone alerts are turned on.",
    ],
  },
  {
    h: "Accuracy",
    p: [
      "Estimates are tested fairly: built from the earlier two-thirds of the real runs and checked on the later third, against the simple guess that today's delay stays the same. Each train's insights page shows both numbers, including where RailSamay is no better.",
    ],
  },
  {
    h: "Limits",
    p: [
      "The free data plan allows about 500 requests a month, so 2 trains are tracked live, once an hour. The other 4 use estimates and staff reports.",
      "Conflicts between different trains sharing track or platforms are out of scope, because track occupancy data is not public. The rake link is covered: 12015 arriving late makes 12016 leave late.",
    ],
  },
  {
    h: "Built with",
    p: ["Next.js 15 on Vercel (Mumbai), Supabase Postgres with Auth, Row Level Security, realtime and pg_cron, Web Push, and Open-Meteo. All on free tiers."],
  },
];

export default function How() {
  return (
    <div className="space-y-5">
      <div className="intro"><h1>How RailSamay works</h1><p>Where each number comes from, and what the app will and won&apos;t claim.</p></div>
      <section className="grid gap-2 md:grid-cols-4" aria-label="How data flows">
        {flow.map((f, i) => (
          <div key={f.t} className="panel relative p-4">
            <small className="subline">Step {i + 1}</small>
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
      <p className="subline">See it on a real run: <Link href="/trains" className="font-bold text-indigo-700 underline">track a train</Link>, or open a train&apos;s <Link href="/insights/12015" className="font-bold text-indigo-700 underline">insights page</Link>.</p>
    </div>
  );
}
