import { NextResponse } from "next/server";
import { fanOut } from "@/lib/alerts";
import { computeRun, fmt, type Report } from "@/lib/cascade";
import { isoOf, loadRun, nowMinutes, REASONS } from "@/lib/run";
import { adminClient } from "@/lib/supabase/admin";
import { currentUser } from "@/lib/supabase/server";
import { checkReport } from "@/lib/validate";

// Station master entry. preview=true returns the checks and the knock-on effect without saving.
export async function POST(req: Request) {
  const { sb, user, profile } = await currentUser();
  if (!user || !profile) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!["station_master", "supervisor", "admin"].includes(profile.role)) {
    return NextResponse.json({ error: "Only station staff can report times." }, { status: 403 });
  }
  const b = await req.json();
  const runId = String(b.runId), seq = Number(b.seq), kind = b.kind === "dep" ? "dep" : "arr";
  const at = Number(b.at); // minutes after 00:00 IST on the run date
  if (!Number.isFinite(at) || !Number.isFinite(seq)) return NextResponse.json({ error: "Bad time or halt." }, { status: 400 });

  const bundle = await loadRun(sb, runId);
  if (!bundle) return NextResponse.json({ error: "Run not found." }, { status: 404 });
  const { data: stops } = await sb.from("train_stops").select("seq, km").eq("train", bundle.run.train);
  const kmBySeq = Object.fromEntries((stops ?? []).map((s: any) => [s.seq, s.km]));
  const isReplay = (bundle.run as any).kind === "replay";
  const check = checkReport({ results: bundle.results, seq, kind, at, nowMin: isReplay ? null : nowMinutes(bundle.run.run_date), kmBySeq });

  // Knock-on effect if this entry were saved.
  const hypo: Report = { seq, kind, at, source: "station_master", reason: b.reason ?? null, enteredAt: new Date().toISOString() };
  const after = computeRun(bundle.halts, [...bundle.reports, hypo], bundle.stretch, bundle.history, { originReadyAt: bundle.originReadyAt });
  const impact = after
    .filter((r) => r.seq > seq && r.arrDelay !== null)
    .map((r) => {
      const before = bundle.results.find((x) => x.seq === r.seq)!;
      return { name: r.name, expArr: fmt(r.expArr), delay: r.arrDelay, change: (r.arrDelay ?? 0) - (before.arrDelay ?? 0) };
    });
  // Staff cannot read passengers' trips, so count them with the server client (a number only).
  const { count: trips } = await adminClient().from("saved_trips").select("id", { count: "exact", head: true }).eq("run_id", runId);

  if (b.preview) return NextResponse.json({ check, impact, savedTripsVisible: trips ?? 0 });

  if (check.errors.length) return NextResponse.json({ error: check.errors.join(" "), check }, { status: 422 });
  if (check.needsReason && !b.reason) return NextResponse.json({ error: "Pick a reason: this station lost more than 5 minutes.", check }, { status: 422 });
  if (b.reason && !(REASONS as readonly string[]).includes(b.reason)) return NextResponse.json({ error: "Unknown reason." }, { status: 400 });
  if (check.warnings.length && !b.confirm) return NextResponse.json({ needsConfirm: true, check, impact }, { status: 409 });

  // Keep what we predicted for this halt, to show predicted vs actual later.
  const before = bundle.results.find((r) => r.seq === seq);
  const predicted = kind === "arr" ? before?.expArr : before?.expDep;
  const firstReport = !existing0(bundle, seq, kind);
  const existing = [...bundle.reports].reverse().find((r) => r.seq === seq && r.kind === kind && r.source === "station_master");
  // Insert as the signed-in user: Row Level Security refuses stations they are not assigned to.
  const { error } = await sb.from("run_events").insert({
    run_id: runId,
    seq,
    kind,
    actual_at: isoOf(at, bundle.run.run_date),
    source: "station_master",
    reason: b.reason || null,
    note: b.note ? String(b.note).slice(0, 200) : null,
    entered_by: user.id,
    replaces: existing?.id ?? null,
  });
  if (error) {
    const denied = error.code === "42501" || /row-level security/i.test(error.message);
    return NextResponse.json({ error: denied ? ((profile as any)?.demo && (bundle.run as any).kind !== "replay" ? "Reviewer accounts add delays on replays of real past runs, so live trains stay real. Start a replay from Track a train." : "You are not assigned to this station.") : error.message }, { status: denied ? 403 : 400 });
  }
  if (firstReport && predicted != null) {
    await adminClient().from("prediction_log").insert({ run_id: runId, seq, kind, predicted_at: isoOf(predicted, bundle.run.run_date), actual_at: isoOf(at, bundle.run.run_date) });
  }
  const alerts = await fanOut(runId);
  return NextResponse.json({ ok: true, impact, alerts: alerts.sent });
}

function existing0(bundle: { reports: Report[] }, seq: number, kind: string) {
  return bundle.reports.some((r) => r.seq === seq && r.kind === kind);
}
