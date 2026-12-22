import { notFound } from "next/navigation";
import Link from "next/link";
import { quickSignIn } from "@/app/actions";
import RunView from "@/components/RunView";
import { loadRun, nowMinutes } from "@/lib/run";
import { currentUser } from "@/lib/supabase/server";
import { liveTrainList } from "@/lib/railradar";
import { weatherAlong } from "@/lib/weather";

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
  const lastReport = [...b.reports].sort((x, y) => (x.enteredAt ?? "").localeCompare(y.enteredAt ?? "") || x.seq - y.seq || (x.kind === "dep" ? 1 : 0) - (y.kind === "dep" ? 1 : 0)).at(-1);
  const r: any = b.run;
  const weather = await weatherAlong(b.results, b.coords, r.kind === "replay" ? r.replay_of : r.run_date);
  // Accept a stop number or a station code; ignore anything that isn't on this route.
  const pick = (v?: string) => {
    if (!v) return undefined;
    const hit = b.results.find((h) => String(h.seq) === v || h.code === v.toUpperCase());
    return hit && hit.seq !== b.results[0].seq ? hit.seq : undefined;
  };
  const tourBanner = tour === "1" ? (
    <div className="tour" role="note">
      <b>Tour, step 1 of 3: you are a passenger going to Kishangarh.</b> This is the real 12015 run of {r.replay_of}, replayed up to Gandhinagar Jaipur. Your journey is saved for alerts. Tap any delay to see where the minutes came from.
      <form action={quickSignIn.bind(null, "station_master", `/station?run=${id}&tour=2`)}><button className="btn-primary mt-2">Next: report a delay as the Jaipur station master</button></form>
    </div>
  ) : tour === "3" ? (
    <div className="tour" role="note">
      <b>Tour, step 3 of 3: back as the passenger.</b> The bell at the top has your alert, Kishangarh&apos;s expected time has moved, and the breakdown below shows the reason the station master gave.
      <div className="mt-2"><Link href="/trains" className="btn-ghost">Finish the tour</Link></div>
    </div>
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
