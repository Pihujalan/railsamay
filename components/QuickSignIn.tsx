import { quickRoles, quickSignIn, type QuickRole } from "@/app/actions";
import SubmitButton from "@/components/SubmitButton";

const info: Record<QuickRole, { title: string; what: string }> = {
  passenger: { title: "Passenger", what: "Track a train" },
  station_master: { title: "Station master", what: "Jaipur Jn" },
  supervisor: { title: "Supervisor", what: "Any station" },
};

// Buttons that sign in to real reviewer accounts. Shown only when the accounts are set up in Vercel.
export default async function QuickSignIn({ failed, next }: { failed?: boolean; next?: string }) {
  const roles = await quickRoles();
  if (!roles.length) return null;
  return (
    <section className="panel workpanel mx-auto w-full max-w-sm space-y-3" aria-labelledby="quick-h">
      <div>
        <h2 id="quick-h" className="text-lg font-extrabold">Try a role</h2>
      </div>
      {failed && <p className="text-sm font-bold text-rose-700" role="alert">That account could not sign in. Use email and password below.</p>}
      {roles.map((r) => (
        <form key={r} action={quickSignIn.bind(null, r, next)}>
          <SubmitButton className="btn-ghost w-full flex-col !items-start py-2 text-left">
            <span>Sign in as {info[r].title}</span>
            <span className="text-xs font-normal text-slate-600">{info[r].what}</span>
          </SubmitButton>
        </form>
      ))}
    </section>
  );
}
