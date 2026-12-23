"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { isoOf, loadRun } from "@/lib/run";
import { adminClient } from "@/lib/supabase/admin";
import { currentUser, userClient } from "@/lib/supabase/server";

export async function signIn(_: unknown, form: FormData) {
  const sb = await userClient();
  const { error } = await sb.auth.signInWithPassword({ email: String(form.get("email")), password: String(form.get("password")) });
  if (error) return { error: error.message };
  redirect(safeNext(form.get("next")));
}

// Only same-site paths, so a crafted link can't send someone elsewhere after sign-in.
const safeNext = (v: FormDataEntryValue | null) => { const s = String(v || ""); return s.startsWith("/") && !s.startsWith("//") ? s : "/trains"; };

// One-click sign-in for reviewers. Each button signs in to a real Supabase account on the server;
// the email and password live only in Vercel environment variables and never reach the browser.
const QUICK = { passenger: "PASSENGER", station_master: "STATION_MASTER", supervisor: "SUPERVISOR" } as const;
export type QuickRole = keyof typeof QUICK;
export async function quickRoles(): Promise<QuickRole[]> {
  return (Object.keys(QUICK) as QuickRole[]).filter((r) => process.env[`DEMO_${QUICK[r]}_EMAIL`] && process.env[`DEMO_${QUICK[r]}_PASSWORD`]);
}
export async function quickSignIn(role: QuickRole, next?: string) {
  if (!(role in QUICK)) return;
  const email = process.env[`DEMO_${QUICK[role]}_EMAIL`], password = process.env[`DEMO_${QUICK[role]}_PASSWORD`];
  if (!email || !password) return;
  const sb = await userClient();
  await sb.auth.signOut({ scope: "local" });
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) redirect(`/login?quick=failed`);
  redirect(next && (next.startsWith("/run/") || next.startsWith("/station")) ? safeNext(next) : role === "passenger" ? "/trains" : "/station");
}

export async function signUp(_: unknown, form: FormData) {
  const sb = await userClient();
  const password = String(form.get("password"));
  if (password.length < 8) return { error: "Use at least 8 characters." };
  const { data, error } = await sb.auth.signUp({
    email: String(form.get("email")),
    password,
    options: { data: { name: String(form.get("name") || "") } },
  });
  if (error) return { error: error.message };
  if (!data.session) return { error: "Account created. Check your email to confirm it, then sign in." };
  redirect("/trains");
}

export async function signOut() {
  const sb = await userClient();
  await sb.auth.signOut({ scope: "local" });
  redirect("/login");
}

export async function saveTrip(runId: string, destSeq: number) {
  const { sb, user } = await currentUser();
  if (!user) return { error: "Sign in first." };
  // Remember the expected time now, so the first change after saving is alerted (not just used as a baseline).
  const bundle = await loadRun(sb, runId);
  const eta = bundle?.results.find((r) => r.seq === destSeq)?.expArr ?? null;
  const { error } = await sb.from("saved_trips").upsert({ user_id: user.id, run_id: runId, dest_seq: destSeq, last_alerted_eta: eta }, { onConflict: "user_id,run_id,dest_seq" });
  revalidatePath(`/run/${runId}`);
  return error ? { error: error.message } : { ok: true };
}

export async function removeTrip(id: number) {
  const { sb } = await currentUser();
  await sb.from("saved_trips").delete().eq("id", id);
  revalidatePath("/alerts");
}

export async function markRead() {
  const { sb, user } = await currentUser();
  if (user) await sb.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", user.id).is("read_at", null);
  revalidatePath("/alerts");
}

export async function requestRole(_: unknown, form: FormData) {
  const { sb, user } = await currentUser();
  if (!user) return { error: "Sign in first." };
  const station = String(form.get("station"));
  const employee = String(form.get("employee_id") || "").trim();
  if (!employee) return { error: "Enter your employee ID." };
  const { error } = await sb.from("role_requests").insert({ user_id: user.id, station, employee_id: employee.slice(0, 40) });
  if (error) return { error: error.message };
  return { ok: "Request sent. An admin will review it." };
}

export async function decideRequest(id: number, approve: boolean) {
  const { sb, user, profile } = await currentUser();
  if (profile?.role !== "admin") return;
  // All three writes run as the admin user, so Row Level Security checks each one.
  const { data: rq } = await sb.from("role_requests").select("*").eq("id", id).single();
  if (!rq || rq.status !== "pending") return;
  await sb.from("role_requests").update({ status: approve ? "approved" : "rejected", decided_by: user!.id }).eq("id", id);
  if (approve) {
    const { data: p } = await sb.from("profiles").select("role").eq("id", rq.user_id).single();
    if (p?.role === "passenger") await sb.from("profiles").update({ role: "station_master" }).eq("id", rq.user_id);
    await sb.from("station_assignments").upsert({ user_id: rq.user_id, station: rq.station });
  }
  revalidatePath("/admin");
}

export async function removeAccess(userId: string, station: string) {
  const { sb, profile } = await currentUser();
  if (profile?.role !== "admin") return;
  await sb.from("station_assignments").delete().eq("user_id", userId).eq("station", station);
  revalidatePath("/admin");
}

// Replay a REAL past run privately: copy its recorded times up to a chosen halt,
// then the reviewer adds a delay as station staff and watches the cascade.
export async function startReplay(form: FormData) {
  const { sb, user, profile } = await currentUser();
  if (!user || !profile) redirect("/login");
  const train = String(form.get("train"));
  const date = String(form.get("date"));
  const upto = Number(form.get("upto"));
  const { data: run, error } = await sb
    .from("train_runs")
    .insert({ train, run_date: date, kind: "replay", owner: user.id, replay_of: date })
    .select("id")
    .single();
  if (error || !run) throw new Error(error?.message ?? "Could not start replay");
  const db = adminClient();
  const [{ data: hist }, { data: stops }] = await Promise.all([
    db.from("history_runs").select("*").eq("train", train).eq("run_date", date).lte("seq", upto),
    db.from("train_stops").select("seq, sched_arr, sched_dep").eq("train", train),
  ]);
  const bySeq = Object.fromEntries((stops ?? []).map((s: any) => [s.seq, s]));
  const rows: any[] = [];
  for (const h of hist ?? []) {
    const s = bySeq[h.seq];
    if (!s) continue;
    if (h.arr_delay != null && s.sched_arr != null) rows.push({ run_id: run.id, seq: h.seq, kind: "arr", actual_at: isoOf(s.sched_arr + h.arr_delay, date), source: "live_feed", note: h.synthetic ? `Synthetic run for ${date} (real data too thin)` : `Real recorded time, run of ${date}` });
    if (h.dep_delay != null && s.sched_dep != null && h.seq < upto) rows.push({ run_id: run.id, seq: h.seq, kind: "dep", actual_at: isoOf(s.sched_dep + h.dep_delay, date), source: "live_feed", note: h.synthetic ? `Synthetic run for ${date} (real data too thin)` : `Real recorded time, run of ${date}` });
  }
  if (rows.length) await db.from("run_events").insert(rows);
  redirect(`/run/${run.id}`);
}

export async function resetReplays() {
  const { sb, user } = await currentUser();
  if (!user) return;
  await sb.from("train_runs").delete().eq("kind", "replay").eq("owner", user.id);
  revalidatePath("/trains");
}

// Admin only: run the live import now (the same code the hourly cron calls).
export async function importNow(): Promise<{ log: string[] }> {
  const { profile } = await currentUser();
  if (profile?.role !== "admin") return { log: ["Only an admin can do this."] };
  const { importLive } = await import("@/lib/importLive");
  try {
    return { log: await importLive() };
  } catch (e) {
    return { log: [`Failed: ${(e as Error).message}`] };
  }
}

// Guided tour: sign in as the passenger, replay the latest real 12015 run up to Gandhinagar Jaipur,
// and watch Kishangarh. The next steps switch to the station master and back.
export async function startTour() {
  const email = process.env.DEMO_PASSENGER_EMAIL, password = process.env.DEMO_PASSENGER_PASSWORD;
  if (!email || !password) redirect("/login");
  const sb = await userClient();
  await sb.auth.signOut({ scope: "local" });
  const { data: auth, error } = await sb.auth.signInWithPassword({ email, password });
  if (error || !auth.user) redirect("/login?quick=failed");
  const db = adminClient();
  const train = "12015";
  const { data: dates } = await db.from("history_dates").select("run_date, synthetic").eq("train", train).eq("synthetic", false).order("run_date", { ascending: false }).limit(1);
  const { data: stops } = await db.from("train_stops").select("seq, station, sched_arr, sched_dep").eq("train", train).order("seq");
  const date = dates?.[0]?.run_date;
  const upto = stops?.find((s: any) => s.station === "GADJ")?.seq;
  const ksg = stops?.find((s: any) => s.station === "KSG")?.seq;
  if (!date || !upto || !ksg) redirect("/trains");
  const { data: run, error: e2 } = await sb.from("train_runs").insert({ train, run_date: date, kind: "replay", owner: auth.user.id, replay_of: date }).select("id").single();
  if (e2 || !run) redirect("/trains");
  const bySeq = Object.fromEntries((stops ?? []).map((s: any) => [s.seq, s]));
  const { data: hist } = await db.from("history_runs").select("*").eq("train", train).eq("run_date", date).lte("seq", upto);
  const rows: any[] = [];
  for (const h of hist ?? []) {
    const s = bySeq[h.seq];
    if (!s) continue;
    if (h.arr_delay != null && s.sched_arr != null) rows.push({ run_id: run.id, seq: h.seq, kind: "arr", actual_at: isoOf(s.sched_arr + h.arr_delay, date), source: "live_feed", note: `Real recorded time, run of ${date}` });
    if (h.dep_delay != null && s.sched_dep != null && h.seq < upto) rows.push({ run_id: run.id, seq: h.seq, kind: "dep", actual_at: isoOf(s.sched_dep + h.dep_delay, date), source: "live_feed", note: `Real recorded time, run of ${date}` });
  }
  if (rows.length) await db.from("run_events").insert(rows);
  const bundle = await loadRun(sb, run.id);
  const eta = bundle?.results.find((r) => r.seq === ksg)?.expArr ?? null;
  await sb.from("saved_trips").upsert({ user_id: auth.user.id, run_id: run.id, dest_seq: ksg, last_alerted_eta: eta }, { onConflict: "user_id,run_id,dest_seq" });
  redirect(`/trains?tour=0&run=${run.id}`);
}
