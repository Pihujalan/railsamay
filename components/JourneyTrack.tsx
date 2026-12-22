"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { fmt, type HaltResult } from "@/lib/cascade";
import { trainPosition } from "@/lib/position";

// A horizontal journey line: stations as stops on a track, with the train between the last one it left
// and the next one. The position comes from the last real update, moved on by the expected times.
export default function JourneyTrack({ results, nowMin, destSeq, lastUpdate }: {
  results: HaltResult[];
  nowMin: number | null;
  destSeq: number;
  lastUpdate: string | null; // e.g. "Station staff at Jaipur Jn, 21:31 IST"
}) {
  const [mounted] = useState(() => Date.now());
  const [tick, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), 30000); return () => clearInterval(t); }, []);
  const now = nowMin === null ? null : nowMin + Math.floor((Date.now() - mounted) / 60000);
  const pos = useMemo(() => trainPosition(results, now), [results, now, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const scroller = useRef<HTMLDivElement>(null);
  const focus = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const s = scroller.current, f = focus.current;
    if (s && f) s.scrollLeft = f.offsetLeft - s.clientWidth / 2 + f.clientWidth / 2;
  }, [pos.at, pos.next]);

  const at = results[pos.at], next = pos.next !== null ? results[pos.next] : null;
  const headline =
    pos.state === "not_started" ? `Not started yet · leaves ${at.name} at ${fmt(at.expDep)}`
    : pos.state === "arrived" ? `Arrived at ${at.name}`
    : pos.state === "at" ? `${pos.estimated ? "Probably at" : "Arrived at"} ${at.name}`
    : pos.state === "about_to_reach" ? `About to reach ${next!.name}`
    : `Moving towards ${next!.name}`;
  const detail =
    (pos.state === "moving" || pos.state === "about_to_reach") && pos.minsToNext !== null
      ? `Left ${at.name} · ${next!.name} expected ${fmt(next!.expArr)}${pos.minsToNext > 0 && now !== null ? `, in about ${pos.minsToNext} min` : ""}`
      : pos.state === "at" && at.expDep !== null ? `Expected to leave at ${fmt(at.expDep)}` : "";

  const stateOf = (i: number) => {
    if (pos.state === "arrived") return "done";
    if (i < pos.at || (i === pos.at && pos.next !== null)) return "done";
    if (i === pos.at) return pos.state === "not_started" ? "next" : "current";
    if (i === pos.next) return "next";
    return "todo";
  };

  return (
    <div className="journey-track" aria-label="Where the train is">
      <div className="jt-head">
        <b>{headline}</b>
        {detail && <span>{detail}</span>}
        <small>
          {lastUpdate ? `Last real update: ${lastUpdate}.` : "No real update yet."}
          {pos.estimated ? " Between real updates the position is an estimate from expected times." : ""}
        </small>
      </div>
      <div className="jt-scroll" ref={scroller}>
        <ol className="jt-line">
          {results.map((r, i) => {
            const st = stateOf(i);
            const isFocus = pos.next !== null ? i === pos.next : i === pos.at;
            const t = i === 0 ? r.expDep : r.expArr;
            const label = st === "done" ? (i === 0 ? "Departed" : i === results.length - 1 ? "Arrived" : "Passed")
              : st === "current" ? (pos.state === "arrived" ? "Arrived" : "Here now")
              : st === "next" ? (pos.state === "about_to_reach" ? "About to reach" : pos.state === "not_started" ? "Starts here" : "Next")
              : "";
            return (
              <li key={r.seq} ref={isFocus ? focus : undefined} className={`jt-stop ${st} ${r.seq === destSeq ? "mine" : ""}`}>
                {i > 0 && (
                  <span className="jt-rail" aria-hidden="true">
                    {pos.next === i && <span className={`jt-train ${pos.state === "about_to_reach" ? "near" : ""}`} style={{ left: `${pos.fraction * 100}%` }}>🚆</span>}
                  </span>
                )}
                <span className="jt-dot" aria-hidden="true">{st === "current" && pos.next === null ? "🚆" : ""}</span>
                <span className="jt-name">{r.name}</span>
                <span className="jt-time">{i > 0 && i < results.length - 1 && (r.depStatus === "reported" || r.depStatus === "feed") ? `arr ${fmt(r.expArr)} · dep ${fmt(r.expDep)}` : fmt(t)}{r.seq === destSeq ? " · your stop" : ""}</span>
                {label && <span className="jt-label">{label}</span>}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
