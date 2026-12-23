"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

type T = { number: string; name: string; stops: { seq: number; name: string }[]; runs: { id: string; date: string; replay?: boolean }[] };

// Train + journey date + destination, like a railway enquiry form. Opens that run at the chosen stop.
export default function TrackForm({ trains: all, tourRun, startStop }: { trains: T[]; tourRun?: string; startStop?: string }) {
  const router = useRouter();
  // On the tour the lists hold only the tour train and its replay, so every pick keeps the tour going.
  const trains = tourRun ? all.filter((x) => x.runs.some((r) => r.id === tourRun)).map((x) => ({ ...x, runs: x.runs.filter((r) => r.id === tourRun) })) : all;
  const [train, setTrain] = useState(trains.find((x) => x.runs.some((r) => r.id === tourRun))?.number ?? trains[0]?.number ?? "");
  const t = trains.find((x) => x.number === train);
  const [run, setRun] = useState(t?.runs[0]?.id ?? "");
  const [stop, setStop] = useState(t?.stops.find((s) => s.name === startStop)?.seq ?? t?.stops.at(-1)?.seq ?? 0);
  if (!trains.length) return <p className="card subline">No trains loaded yet. An admin loads the real timetables.</p>;
  return (
    <form className="search" onSubmit={(e) => { e.preventDefault(); if (run) router.push(`/run/${run}?stop=${stop}${run === tourRun ? "&tour=1" : ""}`); }}>
      <div className="field">
        <label htmlFor="tf-train" className="label">Train number or name</label>
        <select id="tf-train" value={train} onChange={(e) => { const n = trains.find((x) => x.number === e.target.value)!; setTrain(n.number); setRun(n.runs[0]?.id ?? ""); setStop(n.stops.at(-1)?.seq ?? 0); }}>
          {trains.map((x) => <option key={x.number} value={x.number}>{x.number} · {x.name}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor="tf-date" className="label">Journey date</label>
        <select id="tf-date" value={run} onChange={(e) => setRun(e.target.value)}>
          {(t?.runs ?? []).map((r) => <option key={r.id} value={r.id}>{new Date(r.date + "T12:00:00+05:30").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}{r.replay ? " (replay)" : ""}</option>)}
          {!t?.runs.length && <option value="">No run today</option>}
        </select>
      </div>
      <div className="field">
        <label htmlFor="tf-stop" className="label">Going to</label>
        <select id="tf-stop" value={stop} onChange={(e) => setStop(Number(e.target.value))}>
          {(t?.stops ?? []).slice(1).map((s) => <option key={s.seq} value={s.seq}>{s.name}</option>)}
        </select>
      </div>
      <button className="btn-primary" disabled={!run}>
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></svg>
        Track train
      </button>
    </form>
  );
}
