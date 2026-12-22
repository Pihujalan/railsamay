"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function AdminLoad({ trainList }: { trainList: string[] }) {
  const router = useRouter();
  const trains = trainList.length;
  const [days, setDays] = useState(28);
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  async function run(timetable: boolean, d: number, synthetic: "fill" | "clear" | "rebuild" | null = null) {
    setBusy(true); setLog(["Working… this can take a few minutes (RailRadar allows 30 requests a minute)."]);
    // One train per request, so each request stays well inside the server's time limit.
    const out: string[] = [];
    for (const t of trainList) {
      setLog([...out, `Working on ${t}… (RailRadar allows 30 requests a minute, so this takes about a minute a train)`]);
      const res = await fetch("/api/admin/load", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ trains: [t], days: d, timetable, synthetic }) });
      const data = await res.json().catch(() => ({ log: [`${t}: failed (HTTP ${res.status})`] }));
      out.push(...(data.log ?? [data.error ?? `${t}: failed`]));
      setLog([...out]);
      if (out.some((l) => l.startsWith("Stopped:"))) break;
    }
    setLog([...out, "Done."]); setBusy(false);
    router.refresh(); // show the new accuracy figures below
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-ghost" disabled={busy} onClick={() => run(true, 0)}>Test: load timetables only ({trains} requests)</button>
        <label className="text-sm">Past days <input type="number" min={1} max={29} value={days} onChange={(e) => setDays(Number(e.target.value))} className="input inline w-20" /></label>
        <button className="btn-primary" disabled={busy} onClick={() => run(true, days)}>Load all {trains} trains (about {trains + trains * days} requests)</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-ghost" disabled={busy} onClick={() => run(false, 0, "fill")}>Fill thin history with labelled synthetic runs</button>
        <button className="btn-ghost" disabled={busy} onClick={() => run(false, 0, "clear")}>Remove synthetic runs</button>
        <button className="btn-ghost" disabled={busy} onClick={() => run(false, 0, "rebuild")}>Recalculate estimates from saved runs (no API use)</button>
        <span className="subline">Only for trains with fewer than 10 real past runs. Uses no RailRadar requests. Synthetic runs are labelled everywhere and never used in the accuracy check.</span>
      </div>
      {log.length > 0 && <pre className="whitespace-pre-wrap rounded-lg bg-slate-50 p-2 text-xs">{log.join("\n")}</pre>}
    </div>
  );
}
