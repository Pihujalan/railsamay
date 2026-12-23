"use client";
import { useState } from "react";
import { startReplay } from "@/app/actions";
import SubmitButton from "@/components/SubmitButton";

type T = { number: string; name: string; stops: { seq: number; name: string }[]; dates: { date: string; synthetic: boolean }[] };

// Pick a train, one of ITS past run dates, and the station up to which real times are replayed.
export default function ReplayForm({ trains }: { trains: T[] }) {
  const withDates = trains.filter((t) => t.dates.length);
  const [train, setTrain] = useState(withDates[0]?.number ?? "");
  const t = withDates.find((x) => x.number === train);
  if (!withDates.length) return <p className="text-sm text-amber-800">No past runs loaded yet. An admin loads them from RailRadar.</p>;
  return (
    <form action={startReplay} className="grid gap-2 sm:grid-cols-4">
      <select name="train" className="input" aria-label="Train" value={train} onChange={(e) => setTrain(e.target.value)}>
        {withDates.map((x) => <option key={x.number} value={x.number}>{x.number} {x.name}</option>)}
      </select>
      <select name="date" className="input" required aria-label="Past run date" key={`d${train}`}>
        {(t?.dates ?? []).map((d) => <option key={d.date} value={d.date}>{new Date(d.date + "T12:00:00+05:30").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}{d.synthetic ? " (synthetic)" : ""}</option>)}
      </select>
      <select name="upto" className="input" aria-label="Replay real times up to" key={`u${train}`} defaultValue={String(t?.stops[Math.floor((t?.stops.length ?? 2) / 2) - 1]?.seq ?? 1)}>
        {(t?.stops ?? []).slice(0, -1).map((s) => <option key={s.seq} value={s.seq}>Real times up to {s.name}</option>)}
      </select>
      <SubmitButton className="btn-primary">Start replay</SubmitButton>
    </form>
  );
}
