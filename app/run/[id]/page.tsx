import { notFound } from "next/navigation";
import Link from "next/link";
import { quickSignIn } from "@/app/actions";
import RunView from "@/components/RunView";
import Coach from "@/components/Coach";
import { loadRun, nowMinutes } from "@/lib/run";
import { currentUser } from "@/lib/supabase/server";
import { liveTrainList } from "@/lib/railradar";
import { weatherAlong } from "@/lib/weather";
import SubmitButton from "@/components/SubmitButton";

export const dynamic = "force-dynamic";

export default async function RunPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ stop?: string; why?: string; tour?: string }> }) {
  const { id } = await params;
  const { stop, why, tour } = await searchParams;
  const { sb, user, profile } = await currentUser();
  const b = await loadRun(sb, id);
  if (!b) notFound();
  const { data: trips } = await sb.from("saved_trips").select("dest_seq").eq("run_id", id).eq("user_id", user!.id);
  const { data: bt } = await sb.from("backtest").select("*").eq("train", b.train.number);
  const { data: plog } = await sb.from("prediction_log").select("seq, kind, predicted_at, actual_at").eq("run_id", id);
  // The furthest point along the route that has a real time: the same rule the home page uses.
  const lastReport = [...b.reports].sort((x, y) => x.seq - y.seq || (x.kind === "dep" ? 1 : 0) - (y.kind === "dep" ? 1 : 0)).at(-1);
  const r: any = b.run;
  const weather = await weatherAlong(b.results, b.coords, r.kind === "replay" ? r.replay_of : r.run_date);
  // Accept a stop number or a station code; ignore anything that isn't on this route.
  const pick = (v?: string) => {
    if (!v) return undefined;
    const hit = b.results.find((h) => String(h.seq) === v || h.code === v.toUpperCase());
    return hit && hit.seq !== b.results[0].seq ? hit.seq : undefined;
  };
  const tourBanner = tour === "1" ? (
    <Coach
      label="Passenger"
      steps={[
        { target: "arrival", text: "Your stop is picked here. You see the expected time and the actual time, side by side." },
        { target: "difference", text: "Tap the difference to see what led to it.", act: true, advanceOnClick: true },
        { target: "why", text: "What led to it: each step that made it late or early, biggest first, with the likely cause." },
        { target: "journey", text: "Where the train is now. Real times from a past run of 12015." },
        { target: "timetable", text: "Every station's expected and actual time. Each difference opens its own reason, like the one you just tapped." },
        { target: "factors", text: "Your turn: tap Likely factors to see the evidence, like weather and usually slow stretches. Then press Next.", act: true },
        { target: "alert-btn", text: "Watch a journey and you get an alert whenever its time changes." },
      ]}
      finish={<form action={quickSignIn.bind(null, "station_master", `/station?run=${id}&tour=2`)}><SubmitButton className="btn-primary">Be the station master</SubmitButton></form>}
    />
  ) : tour === "3" ? (
    <Coach
      label="Passenger again"
      steps={[
        { target: "bell", text: "The bell has a new alert: the station master's change reached you." },
        { target: "arrival", text: "Your time at Kishangarh moved by itself. Nobody had to retype it." },
        { target: "why", text: "The reason the station master picked now shows here, marked as confirmed by staff." },
      ]}
      finish={<Link href="/alerts?tour=3" className="btn-primary">Open My journeys</Link>}
    />
  ) : null;
  return (
    <>
    {tourBanner}
    <RunView
      runId={id}
      train={{ number: b.train.number, name: b.train.name, source: b.train.source }}
      run={{ simulated: r.kind === "replay" && b.reports.some((x) => x.source === "station_master"), date: r.run_date, kind: r.kind, replayOf: r.replay_of, replaySynthetic: b.replaySynthetic, status: r.status, exception: r.exception, feedCheckedAt: r.feed_checked_at }}
      results={b.results}
      originReason={b.originReason}
      historyRuns={b.historyRuns}
      syntheticRuns={b.syntheticRuns}
      history={b.history}
      stretch={b.stretch}
      weather={weather}
      sharedReplay={Boolean(profile?.demo)}
      liveTracked={liveTrainList().includes(b.train.number)}
      liveList={liveTrainList()}
      savedSeqs={(trips ?? []).map((t) => t.dest_seq)}
      initialStop={pick(stop)}
      initialWhy={pick(why)}
      lastReport={lastReport ? { source: lastReport.source, enteredAt: lastReport.enteredAt ?? null, seq: lastReport.seq, kind: lastReport.kind, at: lastReport.at } : null}
      nowMin={r.kind === "replay" ? null : nowMinutes(r.run_date)}
      predictions={(plog ?? []).map((x) => ({ seq: x.seq, kind: x.kind, predicted: x.predicted_at, actual: x.actual_at }))}
      backtest={(bt ?? []).map((x) => ({ method: x.method, mae: Number(x.mae), runs: x.runs, within10: x.within_10 ?? null, trainRuns: x.train_runs ?? null }))}
    />
    </>
  );
}
