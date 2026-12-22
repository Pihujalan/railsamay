"use client";
import { useActionState } from "react";
import { requestRole } from "@/app/actions";

export default function RoleForm({ stations }: { stations: { code: string; name: string }[] }) {
  const [state, action, pending] = useActionState(requestRole as any, undefined as any);
  return (
    <form action={action} className="card space-y-2">
      <select name="station" className="input">{stations.map((s) => <option key={s.code} value={s.code}>{s.name} ({s.code})</option>)}</select>
      <input name="employee_id" placeholder="Employee ID" className="input" required />
      {state?.error && <p className="text-sm text-rose-700">{state.error}</p>}
      {state?.ok && <p className="text-sm text-emerald-700">{state.ok}</p>}
      <button className="btn-primary" disabled={pending}>Send request</button>
    </form>
  );
}
