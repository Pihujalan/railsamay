import { quickRoles, quickSignIn, type QuickRole } from "@/app/actions";

const info: Record<QuickRole, { title: string; what: string }> = {
  passenger: { title: "Passenger", what: "Track a train, see why it is late, get alerts" },
  station_master: { title: "Station master, Jaipur", what: "Report times at Jaipur only" },
  supervisor: { title: "Supervisor", what: "Report at any station" },
};

// Buttons that sign in to real reviewer accounts. Shown only when the accounts are set up in Vercel.
export default async function QuickSignIn({ failed, next }: { failed?: boolean; next?: string }) {
  const roles = await quickRoles();
  if (!roles.length) return null;
  return (
    <section className="panel workpanel mx-auto w-full max-w-sm space-y-3" aria-labelledby="quick-h">
      <div>
        <h2 id="quick-h" className="text-lg font-extrabold">Try it in one click</h2>
        <p className="subline">Real accounts, one per role. Staff accounts add delays on replays of real past runs, so live trains stay untouched.</p>
      </div>
      {failed && <p className="text-sm font-bold text-rose-700" role="alert">That account could not sign in. Use email and password below.</p>}
      {roles.map((r) => (
        <form key={r} action={quickSignIn.bind(null, r, next)}>
          <button className="btn-ghost w-full flex-col !items-start py-2 text-left">
            <span>Sign in as {info[r].title}</span>
            <span className="text-xs font-normal text-slate-600">{info[r].what}</span>
          </button>
        </form>
      ))}
    </section>
  );
}
