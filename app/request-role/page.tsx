import RoleForm from "@/components/RoleForm";
import { currentUser } from "@/lib/supabase/server";

export default async function RequestRole() {
  const { sb, user } = await currentUser();
  const [{ data: stations }, { data: mine }] = await Promise.all([
    sb.from("stations").select("code, name").order("name"),
    sb.from("role_requests").select("station, status, created_at").eq("user_id", user!.id),
  ]);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Request station staff access</h1>
      <p className="text-sm text-slate-600">An admin checks your employee ID and assigns you to the station. You can then record real arrival and departure times there, and only there.</p>
      <RoleForm stations={stations ?? []} />
      {(mine ?? []).map((r) => <p key={r.station + r.created_at} className="text-sm">Request for {r.station}: <b>{r.status}</b></p>)}
    </div>
  );
}
