"use client";
import { useState } from "react";

export default function AdminLoad() {
  const [days, setDays] = useState(28);
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  async function run(timetable: boolean, d: number, synthetic: "fill" | "clear" | null = null) {
    setBusy(true); setLog(["Working… this can take a few minutes (RailRadar allows 30 requests a minute)."]);
    const res = await fetch("/api/admin/load", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ days: d, timetable, synthetic }) });
    const data = await res.json().catch(() => ({ log: ["Failed"] }));
    setLog(data.log ?? [data.error]); setBusy(false);
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-ghost" disabled={busy} onClick={() => run(true, 0)}>Test: load timetables only (3 requests)</button>
        <label className="text-sm">Past days <input type="number" min={1} max={29} value={days} onChange={(e) => setDays(Number(e.target.value))} className="input inline w-20" /></label>
        <button className="btn-primary" disabled={busy} onClick={() => run(true, days)}>Load trains (about {3 + 3 * days} requests)</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-ghost" disabled={busy} onClick={() => run(false, 0, "fill")}>Fill thin history with labelled synthetic runs</button>
        <button className="btn-ghost" disabled={busy} onClick={() => run(false, 0, "clear")}>Remove synthetic runs</button>
        <span className="subline">Only for trains with fewer than 10 real past runs. Uses no RailRadar requests. Synthetic runs are labelled everywhere and never used in the accuracy check.</span>
      </div>
      {log.length > 0 && <pre className="whitespace-pre-wrap rounded-lg bg-slate-50 p-2 text-xs">{log.join("\n")}</pre>}
    </div>
  );
}
