"use client";
import { likelyFactors, partEvidence, type Weather } from "@/lib/factors";
import { inShort } from "@/lib/inshort";
import JourneyTrack from "./JourneyTrack";
import { delayText, summarize } from "@/lib/summary";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { saveTrip } from "@/app/actions";
import { breakdown, fmt, type HaltResult, type HaltStats, type StretchStats } from "@/lib/cascade";
import { browserClient } from "@/lib/supabase/browser";

const signed = (d: number | null) => (d === null ? "–" : d === 0 ? "On time" : `${d > 0 ? "+" : "−"}${Math.abs(d)} min`);
const mins = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n)} min`;
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
const dayMonth = (d: string) => new Date(d + "T12:00:00+05:30").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const sourceText: Record<string, string> = { reported: "Reported by station staff", feed: "Live feed", expected: "Estimate", history: "Usual, from past runs" };
const delayClass = (d: number | null) => (d === null || d <= 0 ? "delay ontime" : d > 30 ? "delay late" : "delay");
const isReal = (s: string | null) => s === "reported" || s === "feed";

type Props = {
  runId: string;
  train: { number: string; name: string; source: string };
  run: { simulated: boolean; date: string; kind: string; replayOf: string | null; replaySynthetic?: boolean; status: string; exception: string | null; feedCheckedAt: string | null };
  results: HaltResult[];
  originReason?: string;
  historyRuns: number;
  syntheticRuns?: number;
  liveTracked?: boolean;
  history: HaltStats;
  stretch: StretchStats;
  weather: Record<number, Weather>;
  sharedReplay?: boolean; // one-click reviewer accounts share their replays
  liveList?: string[]; // false when this train is outside the live-feed polling list
  savedSeqs: number[];
  initialStop?: number;
  initialWhy?: number; // open the 'why late' breakdown at this halt (deep link from an alert)
  lastReport: { source: string; enteredAt: string | null; seq: number; kind?: string; at?: number } | null;
  nowMin: number | null;
  backtest: { method: string; mae: number; runs: number; within10: number | null; trainRuns: number | null }[];
  predictions: { seq: number; kind: string; predicted: string | null; actual: string }[];
};

export default function RunView(p: Props) {
  const router = useRouter();
  const first = p.results[0], last = p.results.at(-1)!;
  const [dest, setDest] = useState<number>(p.initialStop ?? last.seq);
  const [whySeq, setWhySeq] = useState<number>(p.initialWhy ?? p.initialStop ?? last.seq);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const whyRef = useRef<HTMLElement>(null);

  // Live: when any real time lands on this run, re-render with the recalculated cascade.
  useEffect(() => {
    const sb = browserClient();
    const ch = sb
      .channel(`run-${p.runId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "run_events", filter: `run_id=eq.${p.runId}` }, () => router.refresh())
      .subscribe();
    const t = setInterval(() => router.refresh(), 60000);
    return () => { sb.removeChannel(ch); clearInterval(t); };
  }, [p.runId, router]);

  const d = p.results.find((r) => r.seq === dest)!;
  const w = p.results.find((r) => r.seq === whySeq) ?? d;
  const whyWhich: "arr" | "dep" = w.seq === first.seq ? "dep" : "arr";
  const parts = useMemo(() => breakdown(p.results, w.seq, whyWhich, p.originReason), [p.results, w.seq, whyWhich, p.originReason]);
  const whyDelay = whyWhich === "arr" ? w.arrDelay : w.depDelay;
  const whyHistory = (whyWhich === "arr" ? w.arrStatus : w.depStatus) === "history";
  const hasStaffReason = parts.some((x) => x.kind === "reported");
  const factors = useMemo(
    () => likelyFactors({ results: p.results, whySeq: w.seq, history: p.history, stretch: p.stretch, originReason: p.originReason, weather: p.weather, runs: p.historyRuns }),
    [p.results, w.seq, p.history, p.stretch, p.originReason, p.weather, p.historyRuns],
  );
  const maxPart = Math.max(1, ...parts.map((x) => Math.abs(x.minutes)));
  // Stations up to the one asked about that have weather data for the train's time there.
  const wxChecked = p.results.filter((r) => r.seq <= w.seq && p.weather?.[r.seq]).length;

  const realHalts = p.results.filter((r) => isReal(r.arrStatus) || isReal(r.depStatus));
  const lastReal = realHalts.at(-1);
  const lastName = p.lastReport ? p.results.find((r) => r.seq === p.lastReport!.seq)?.name : null;
  const feedAge = p.run.feedCheckedAt ? (Date.now() - Date.parse(p.run.feedCheckedAt)) / 60000 : null;
  const running = p.nowMin !== null && p.nowMin >= (first.schedDep ?? 0) && p.nowMin <= (last.expArr ?? 0) + 30;
  const stale = running && p.liveTracked !== false && (feedAge === null || feedAge > 45) && (!p.lastReport || (Date.now() - Date.parse(p.lastReport.enteredAt ?? "")) / 60000 > 45);
  const saved = p.savedSeqs.includes(dest);
  const bt = Object.fromEntries(p.backtest.map((b) => [b.method, b]));
  const destDelay = d.seq === first.seq ? d.depDelay : d.arrDelay;
  const destReal = isReal(d.seq === first.seq ? d.depStatus : d.arrStatus);
  const destSched = d.seq === first.seq ? d.schedDep : d.schedArr;
  const destExp = d.seq === first.seq ? d.expDep : d.expArr;
  const destStatus = d.seq === first.seq ? d.depStatus : d.arrStatus;
  const finalDelay = lastReal ? (lastReal.depDelay ?? lastReal.arrDelay ?? 0) : null;

  const pill =
    p.run.status === "cancelled" ? <span className="status bad">Cancelled</span>
    : p.run.status === "diverted" ? <span className="status bad">Diverted</span>
    : p.run.kind === "replay" ? <span className="status plain">{p.run.simulated ? "Simulation" : "Replay"}</span>
    : p.run.status === "completed" ? <span className="status plain">Arrived</span>
    : !lastReal && p.nowMin !== null && p.nowMin < (first.schedDep ?? 0) ? <span className="status plain">Not started</span>
    : (() => {
        const sum = summarize(p.results, p.nowMin, p.run.status);
        const late = (sum.delay ?? 0) > 5;
        return <span className={`status ${late ? "" : "ok"}`}>{delayText(sum.delay) || "On time"}{sum.live ? "" : " (est.)"}</span>;
      })();

  function openWhy(seq: number) {
    setWhySeq(seq);
    if (typeof window !== "undefined" && window.innerWidth <= 760) setTimeout(() => whyRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }

  return (
    <div className="space-y-4">
      <Link href="/trains" className="text-sm font-bold text-indigo-700 underline">← All trains</Link>
      {p.run.kind === "replay" && (
        <div className="rounded-lg bg-violet-50 p-3 text-sm text-violet-900 ring-1 ring-violet-200" role="note">
          {p.run.replaySynthetic
            ? <><b>Replay of a synthetic run</b> for {p.run.replayOf}: there was too little real data for that day, so these times are generated to look like a typical run, and labelled as such.{p.run.simulated ? " Delays added by staff are shown on top." : ""}</>
            : p.run.simulated ? <><b>Simulation on a real run</b> of {p.run.replayOf}: real recorded times up to where the replay starts, plus delays added by staff.</> : <><b>Replay of the real run</b> on {p.run.replayOf}: real recorded times up to where the replay starts.</>}{p.sharedReplay ? " Shared by the three one-click accounts, so the passenger can watch it while staff add delays." : " Only you can see it."} Add a delay from the Station desk.
        </div>
      )}
      {p.run.exception && <div className="rounded-lg bg-rose-50 p-3 text-sm text-rose-900 ring-1 ring-rose-200" role="alert">Live feed reports: {p.run.exception}. Expected times may not apply.</div>}

      <div className="layout">
        <section className="panel route-panel" aria-label="Journey timetable">
          <div className="train-top">
            <div>
              <div className="train-code">{p.train.number} · JOURNEY {dayMonth(p.run.date).toUpperCase()}</div>
              <h2>{p.train.name}</h2>
              <div className="subline">{first.name} → {last.name}</div>
            </div>
            {pill}
          </div>
          <div className="progress">
            <span className="live-marker" aria-hidden="true">➜</span>
            <div>
              {p.lastReport && lastName ? (
                <>
                  <b>Last update: {p.lastReport.kind === "dep" ? "left" : "reached"} {lastName}{p.lastReport.at != null ? ` at ${fmt(p.lastReport.at)}` : ""}</b>
                  <small>{p.lastReport.source === "station_master" ? "Reported by station staff" : "From the live feed"}{p.lastReport.enteredAt ? `, entered ${clock(p.lastReport.enteredAt)} IST` : ""} · {realHalts.length} of {p.results.length} stops have real times</small>
                </>
              ) : (
                <>
                  <b>No real update yet</b>
                  <small>{d.arrStatus === "history" ? `Estimates use the median of ${p.historyRuns} past runs${p.syntheticRuns ? ` (${p.syntheticRuns} labelled synthetic, because real data is thin)` : ""}.` : "Times follow the timetable until the first report."}</small>
                </>
              )}
              {stale && <small className="font-bold text-amber-800">No fresh data for 45+ min, so treat these as estimates.</small>}
              {p.liveTracked === false && p.run.kind !== "replay" && <small>Live tracking covers {(p.liveList ?? []).join(" and ")} only, to stay inside the free data plan. Station staff reports still update this train.</small>}
            </div>
          </div>
          <JourneyTrack
            results={p.results}
            nowMin={p.nowMin}
            destSeq={dest}
            lastUpdate={p.lastReport && lastName ? `${p.lastReport.kind === "dep" ? "left" : "reached"} ${lastName}${p.lastReport.at != null ? ` at ${fmt(p.lastReport.at)}` : ""} (${p.lastReport.source === "station_master" ? "station staff" : "live feed"})` : null}
          />
          <div className="panel-head">
            <h3>Journey timetable</h3>
            <div className="legend" aria-hidden="true"><span><i className="past" />Real time</span><span><i className="future" />Estimated</span></div>
          </div>
          <table className="route-table">
            <thead>
              <tr><th scope="col">Station</th><th scope="col">Sched.</th><th scope="col">Real / est.</th><th scope="col">Delay</th></tr>
            </thead>
            <tbody>
              {p.results.map((r, i) => {
                const origin = i === 0, term = i === p.results.length - 1;
                const st = origin ? r.depStatus : r.arrStatus;
                const delay = origin ? r.depDelay : r.arrDelay;
                const done = isReal(r.arrStatus) || isReal(r.depStatus);
                const pred = p.predictions.find((x) => x.seq === r.seq && x.kind === "arr" && x.predicted);
                return (
                  <tr key={r.seq} className={`${r.seq === dest ? "chosen" : ""} ${r.seq === w.seq ? "why-on" : ""}`}>
                    <td className={`rail-cell ${done ? "done" : ""} ${lastReal?.seq === r.seq ? "current" : ""}`}>
                      <div className="station-n">{r.name}</div>
                      <div className="station-code">{r.code}{origin ? " · Origin" : term ? " · Terminus" : r.seq === dest ? " · Your stop" : ""}{r.platform ? ` · PF ${r.platform}` : ""}</div>
                    </td>
                    <td>
                      <div className="time">{fmt(origin ? r.schedDep : r.schedArr)}</div>
                      {!origin && !term && <div className="time-sub hide-sm">dep {fmt(r.schedDep)}</div>}
                    </td>
                    <td>
                      <div className={`time ${isReal(st) ? "" : "pred"}`}>{fmt(origin ? r.expDep : r.expArr)}</div>
                      <div className="time-sub">{st ? sourceText[st] : ""}</div>
                      {!origin && !term && isReal(r.depStatus) && <div className="time-sub"><b>dep {fmt(r.expDep)}</b> · {sourceText[r.depStatus!]}</div>}
                      {pred && <div className="time-sub hide-sm">predicted {clock(pred.predicted!)}</div>}
                    </td>
                    <td>
                      <button className={delayClass(delay)} onClick={() => openWhy(r.seq)} aria-label={`Why ${signed(delay)} at ${r.name}`} aria-controls="why-panel">{signed(delay)}</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="tablefoot">
            <span>Tap any delay to see what caused it.</span>
            <Link href={`/insights/${p.train.number}`} className="font-bold text-indigo-700 underline">Where this train usually loses time</Link>
          </div>
        </section>

        <aside className="side">
          <section className="panel arrival-panel" aria-label="Your arrival">
            <div className="arrival">
              <div className="flex items-center justify-between">
                <label htmlFor="dest" className="label">{d.seq === first.seq ? "Departure" : "Your stop"}</label>
                <span className="label">{d.code}</span>
              </div>
              <select id="dest" value={dest} onChange={(e) => { setDest(Number(e.target.value)); setWhySeq(Number(e.target.value)); }} className="input mt-1 font-bold">
                {p.results.slice(1).map((r) => <option key={r.seq} value={r.seq}>{r.name}</option>)}
              </select>
              <h2 className="sr-only">{d.name}</h2>
              <div className="arrival-times mt-4">
                <div className="sched"><small>Scheduled</small><div className="clock">{fmt(destSched)}</div></div>
                <div className="expected"><small>{destReal ? "Actual" : "Expected"}</small><div className="clock">{fmt(destExp)}</div></div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className={`late-big ${(destDelay ?? 0) <= 0 ? "good" : ""}`}>{destDelay === null ? "No estimate" : destDelay > 0 ? `${destDelay} min late` : destDelay < 0 ? `${-destDelay} min early` : "On time"}</span>
                {d.range && <span className="subline">Usually {fmt(d.range.low)} to {fmt(d.range.high)}</span>}
              </div>
              <p className="subline mt-2">
                Source: {destStatus === "reported" ? `station staff at ${d.name}` : destStatus === "feed" ? `live feed at ${d.name}` : destStatus === "history" ? `median of ${d.range?.samples ?? p.historyRuns} past runs${p.syntheticRuns ? `, ${p.syntheticRuns} of them labelled synthetic` : ""}` : p.lastReport && lastName ? `estimate from the last real update at ${lastName}` : "timetable"}
              </p>
              <button
                className={`${saved ? "btn-ghost" : "btn-primary"} mt-3 w-full`}
                disabled={saved || pending}
                onClick={() => start(async () => { const r = await saveTrip(p.runId, dest); setMsg(r?.error ?? "Saved. You'll get an alert when this time moves."); })}
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 20h4" /></svg>
                {saved ? "Watching this journey" : "Get delay alerts"}
              </button>
              {msg && <p className="mt-2 text-sm text-indigo-700" role="status">{msg}</p>}
            </div>
          </section>

          <section className="panel why-panel" data-weather-points={Object.keys(p.weather ?? {}).length} id="why-panel" ref={whyRef} aria-live="polite" aria-label="Why is it late">
            <div className="why">
              <h3>{(whyDelay ?? 0) > 0 ? `Why is it late at ${w.name}?` : `Why this time at ${w.name}?`}</h3>
              <p className="lead">How the {isReal(whyWhich === "arr" ? w.arrStatus : w.depStatus) ? "real" : "expected"} {whyWhich === "arr" ? "arrival" : "departure"} delay adds up.</p>
              {(() => { const t = inShort(p.results, w.seq, p.history, p.originReason); return t && parts.length > 0 ? <p className="in-short"><b>In short:</b> {t}</p> : null; })()}
              {parts.length === 0 && <p className="subline">No delay here.</p>}
              {(() => {
                // Long journeys: show the big moves in order, fold the small ones so the reason is easy to find.
                const big = (x: (typeof parts)[number]) => parts.length <= 6 || x.kind === "reported" || Math.abs(x.minutes) >= 5;
                const row = (x: (typeof parts)[number], i: number) => (
                  <div key={i} className="cause">
                    <div className="cause-name">{x.label}</div>
                    <div className={`cause-min ${x.minutes < 0 ? "recover" : ""}`}>{mins(x.minutes)}</div>
                    <div className="track"><i className={x.kind === "expected" ? "est" : x.minutes < 0 ? "rec" : ""} style={{ width: `${(Math.abs(x.minutes) / maxPart) * 100}%` }} /></div>
                    <div className="cause-desc">{whyHistory && x.kind === "expected" ? (x.minutes < 0 ? "Usually made up on past runs" : "Usually lost on past runs") : x.kind === "feed" ? `Live feed${((e) => (e ? ` · ${e}` : ""))(partEvidence(x.label, x.minutes, p.results, p.history))}` : x.reason}{x.kind === "reported" ? " · reported by station staff" : ""}</div>
                  </div>
                );
                const small = parts.filter((x) => !big(x));
                const net = small.reduce((t, x) => t + x.minutes, 0);
                return (
                  <>
                    {parts.map((x, i) => (big(x) ? row(x, i) : null))}
                    {small.length > 0 && (
                      <details className="cause-more">
                        <summary>{small.length} smaller changes of under 5 min each, {mins(net)} in all</summary>
                        {parts.map((x, i) => (big(x) ? null : row(x, i)))}
                      </details>
                    )}
                  </>
                );
              })()}
              {!hasStaffReason && (whyDelay ?? 0) > 0 && (
                <p className="subline mt-2" style={{ color: "var(--amber)" }}>
                  <b>No reason reported yet.</b> Only station staff can confirm a cause{whyHistory ? `, and this train has no real update yet, so this is its usual delay from ${p.historyRuns} past runs` : ""}.
                </p>
              )}
              {(factors.length > 0 || wxChecked > 0) && (
                <div className="factors" aria-label="Likely factors, not confirmed">
                  <h4>Likely factors <span>not confirmed</span></h4>
                  <ul>
                    {factors.map((f, i) => <li key={i}>{f.text} <small>{f.source}</small></li>)}
                    {wxChecked > 0 && !factors.some((f) => f.source.startsWith("Open-Meteo")) && (
                      <li>Weather checked at {wxChecked} stations around the expected times: no fog, rain or storm, so weather is unlikely to be a cause. <small>Open-Meteo weather data</small></li>
                    )}
                  </ul>
                  <p className="subline">From past runs, the timetable and weather data. Not a reported cause, and not added to the total.</p>
                </div>
              )}
              <div className="total"><span>Net delay</span><strong style={(whyDelay ?? 0) <= 0 ? { color: "var(--green)" } : undefined}>{signed(whyDelay)}</strong></div>
              <details className="mt-2 text-sm">
                <summary className="cursor-pointer font-bold text-indigo-700">How this is worked out</summary>
              <p className="subline">Every part comes from a real report or a real running time, and the parts add up to the total. A reason appears only when station staff gave one.</p>
              {bt.railsamay && bt.carry_forward && (
                <p className="subline mt-2">
                  Accuracy check: built from {bt.railsamay.trainRuns ?? "?"} earlier real runs, tested on {bt.railsamay.runs} later ones. Average error at the destination {bt.railsamay.mae} min ({bt.railsamay.within10 ?? "?"}% within 10 min), against {bt.carry_forward.mae} min for carrying the current delay forward.
                </p>
              )}
              </details>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
