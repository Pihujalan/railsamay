"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { fmt } from "@/lib/cascade";

export type Row = {
  runId: string; label: string; replay: boolean; seq: number; name: string;
  schedArr: number | null; schedDep: number | null; expArr: string; expDep: string;
  arrDelay: number | null; depDelay: number | null; arrDone: boolean; depDone: boolean;
  arrSource: string | null; depSource: string | null; runDate: string; defaultAt: number;
};

const toHHMM = (m: number) => fmt(m);
const fromHHMM = (s: string, ref: number) => {
  const [h, mi] = s.split(":").map(Number);
  // Pick the day (1, 2 or 3) that puts the time closest to the reference minute.
  const base = h * 60 + mi;
  return [0, 1440, 2880].map((o) => base + o).sort((a, b) => Math.abs(a - ref) - Math.abs(b - ref))[0];
};

export default function StationDesk({ rows, reasons }: { rows: Row[]; reasons: string[] }) {
  const [active, setActive] = useState<{ row: Row; kind: "arr" | "dep" } | null>(null);
  if (!rows.length) return <p className="card text-sm text-slate-600">No train is due here in the next hours. Start a replay of a real past run from the Trains page to practise.</p>;
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <div key={r.runId} className="card space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="font-semibold">{r.label}</div>
              <div className="text-xs text-slate-500">
                {r.schedArr !== null && <>Arr sched {fmt(r.schedArr)}, expected {r.expArr} {r.arrDone && `(${r.arrSource === "station_master" ? "reported" : "feed"})`} </>}
                {r.schedDep !== null && <>· Dep sched {fmt(r.schedDep)}, expected {r.expDep} {r.depDone && `(${r.depSource === "station_master" ? "reported" : "feed"})`}</>}
              </div>
            </div>
            {r.replay && <span className="chip bg-violet-100 text-violet-800">Replay</span>}
          </div>
          <div className="flex gap-2">
            {r.schedArr !== null && <button className={r.arrDone ? "btn-ghost" : "btn-primary"} onClick={() => setActive({ row: r, kind: "arr" })}>{r.arrDone ? "Correct arrival" : r.arrSource === "live_feed" ? "Confirm arrival" : "Arrived now"}</button>}
            {r.schedDep !== null && <button className={r.depDone ? "btn-ghost" : "btn-primary"} onClick={() => setActive({ row: r, kind: "dep" })}>{r.depDone ? "Correct departure" : "Departed now"}</button>}
          </div>
        </div>
      ))}
      {active && <EntrySheet {...active} reasons={reasons} onClose={() => setActive(null)} />}
    </div>
  );
}

export function EntrySheet({ row, kind, reasons, onClose, initialReason }: { row: Row; kind: "arr" | "dep"; reasons: string[]; onClose: () => void; initialReason?: string }) {
  const router = useRouter();
  const [time, setTime] = useState(toHHMM(row.defaultAt));
  const [reason, setReason] = useState(initialReason ?? "");
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const at = fromHHMM(time, row.defaultAt);

  async function call(body: object) {
    const res = await fetch("/api/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ runId: row.runId, seq: row.seq, kind, at, reason: reason || null, note, ...body }) });
    return { status: res.status, data: await res.json() };
  }
  async function check() {
    setBusy(true); setError(null);
    const { data } = await call({ preview: true });
    setPreview(data); setBusy(false);
  }
  async function save() {
    setBusy(true); setError(null);
    const { status, data } = await call({ confirm });
    setBusy(false);
    if (status === 409) { setPreview({ ...preview, check: data.check }); setError("Please read the warnings and tick to save anyway."); return; }
    if (!data.ok) { setError(data.error ?? "Could not save."); return; }
    onClose(); router.refresh();
  }

  const needsReason = preview?.check?.needsReason;
  return (
    <div className="fixed inset-0 z-30 flex items-end bg-slate-900/40 sm:items-center sm:justify-center" onClick={onClose}>
      <div className="w-full max-w-md space-y-3 rounded-t-2xl bg-white p-5 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="label">{row.label}</div>
        <h2 className="text-lg font-bold">{kind === "arr" ? "Arrival" : "Departure"} at {row.name}</h2>
        <label className="block text-sm">Time (IST)
          <input type="time" value={time} onChange={(e) => { setTime(e.target.value); setPreview(null); }} className="input mt-1" />
        </label>
        <button className="btn-ghost w-full" onClick={check} disabled={busy}>Check impact</button>
        {preview?.check && (
          <div className="space-y-2 text-sm">
            {preview.check.errors.map((e: string) => <p key={e} className="text-rose-700">{e}</p>)}
            {preview.check.warnings.map((w: string) => <p key={w} className="text-amber-700">{w}</p>)}
            <p className="text-slate-600">{preview.check.lostMinutes > 0 ? `${preview.check.lostMinutes} min later than expected here.` : preview.check.lostMinutes < 0 ? `${-preview.check.lostMinutes} min earlier than expected.` : "Matches the expected time."}</p>
            {preview.impact?.length > 0 && (
              <div className="rounded-lg bg-slate-50 p-2">
                <div className="label">Knock-on effect</div>
                {preview.impact.slice(0, 6).map((x: any) => <div key={x.name} className="flex justify-between"><span>{x.name}</span><span>{x.expArr} ({x.delay > 0 ? "+" : ""}{x.delay} min)</span></div>)}
                {preview.impact.length > 6 && <div className="text-xs text-slate-500">and {preview.impact.length - 6} more halts</div>}
                <div className="mt-1 text-xs text-slate-500">{preview.savedTripsVisible > 0 ? "Passengers with saved trips will be alerted." : "No saved trips on this run yet."}</div>
              </div>
            )}
          </div>
        )}
        {(needsReason || reason) && (
          <div className="space-y-1">
            <div className="text-sm font-medium">What happened here? {needsReason && <span className="text-rose-700">(needed)</span>}</div>
            <div className="flex flex-wrap gap-1">
              {reasons.map((r) => <button key={r} onClick={() => setReason(r)} className={`chip ${reason === r ? "bg-indigo-600 text-white" : "bg-slate-100"}`}>{r}</button>)}
            </div>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note" className="input" maxLength={200} />
          </div>
        )}
        {preview?.check?.warnings?.length > 0 && (
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /> Save anyway</label>
        )}
        {error && <p className="text-sm text-rose-700">{error}</p>}
        <div className="flex gap-2">
          <button className="btn-ghost flex-1" onClick={onClose}>Cancel</button>
          <button className="btn-primary flex-1" onClick={save} disabled={busy || !preview || preview.check?.errors?.length > 0 || (needsReason && !reason)}>Save</button>
        </div>
      </div>
    </div>
  );
}
