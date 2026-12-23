"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { fmt } from "@/lib/cascade";

export type Row = {
  runId: string; label: string; sub: string; replay: boolean; seq: number; name: string;
  schedArr: number | null; schedDep: number | null; expArr: string; expDep: string;
  arrDelay: number | null; depDelay: number | null; arrDone: boolean; depDone: boolean;
  arrSource: string | null; depSource: string | null; runDate: string; defaultAt: number;
  defaultArr: number; defaultDep: number; srcArr: string; srcDep: string;
};
export type HistoryItem = { id: number; when: string; train: string; kind: string; at: string; reason: string | null; note: string | null; corrected: boolean; replay: boolean };

// Minutes after 00:00 IST on the run date <-> a calendar date + HH:MM, so overnight runs are explicit.
const addDays = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const toDateTime = (runDate: string, m: number) => ({ date: addDays(runDate, Math.floor(m / 1440)), time: fmt(((m % 1440) + 1440) % 1440) });
const fromDateTime = (runDate: string, date: string, time: string) => {
  const days = Math.round((Date.parse(date + "T00:00:00Z") - Date.parse(runDate + "T00:00:00Z")) / 86400000);
  const [h, mi] = time.split(":").map(Number);
  return days * 1440 + h * 60 + mi;
};

export default function StationDesk({ rows, reasons, history, initial, reviewer = false }: { rows: Row[]; reasons: string[]; history: HistoryItem[]; initial?: { kind?: "arr" | "dep"; reason?: string; runId?: string }; reviewer?: boolean }) {
  const router = useRouter();
  const [pick, setPick] = useState(() => Math.max(0, rows.findIndex((r) => r.runId === initial?.runId)));
  const row = rows[pick];
  const [kind, setKind] = useState<"arr" | "dep">(initial?.kind ?? (row && row.schedArr === null ? "dep" : "arr"));
  const pre = (r: Row, k: "arr" | "dep") => toDateTime(r.runDate, k === "arr" ? r.defaultArr : r.defaultDep);
  const start = row ? pre(row, initial?.kind ?? (row.schedArr === null ? "dep" : "arr")) : { date: "", time: "" };
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState(start.date);
  const [time, setTime] = useState(start.time);
  const [reason, setReason] = useState(initial?.reason ?? "");
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showReason, setShowReason] = useState(false);
  const at = useMemo(() => (row && date && time ? fromDateTime(row.runDate, date, time) : 0), [row, date, time]);
  // Show the knock-on effect as soon as the time changes (a preview, nothing is saved).
  useEffect(() => {
    if (!row || !at) return;
    const t = setTimeout(async () => {
      const res = await fetch("/api/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ runId: row.runId, seq: row.seq, kind, at, reason: reason || null, note, preview: true }) });
      const data = await res.json().catch(() => null);
      if (data?.check) setPreview(data);
    }, 350);
    return () => clearTimeout(t);
  }, [row?.runId, row?.seq, kind, at]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!row) return (
    <div className="workspace">
      <section className="panel workpanel"><h2>No train due here</h2><p className="subline">No train is due at this station in the next hours. Start a replay of a real past run from Track a train to practise.</p></section>
      <History items={history} />
    </div>
  );

  function choose(i: number) {
    const r = rows[i]; setPick(i);
    const k = r.schedArr === null ? "dep" : r.arrDone && r.schedDep !== null ? "dep" : "arr";
    const s = pre(r, k); setDate(s.date); setTime(s.time); setKind(k); setEditing(false);
    reset();
  }
  function reset() { setPreview(null); setError(null); setOk(null); setConfirm(false); }
  function now() { const s = pre(row, kind); setDate(s.date); setTime(s.time); reset(); }
  function pickKind(k: "arr" | "dep") { setKind(k); const s = pre(row, k); setDate(s.date); setTime(s.time); setEditing(false); reset(); }

  async function call(body: object) {
    const res = await fetch("/api/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ runId: row.runId, seq: row.seq, kind, at, reason: reason || null, note, ...body }) });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  }
  async function check() {
    setBusy(true); setError(null); setOk(null);
    const { data } = await call({ preview: true });
    setPreview(data); setBusy(false);
  }
  // One tap: check the knock-on effect, then save straight away unless a reason or a warning needs the user.
  async function confirmNow() {
    setBusy(true); setError(null); setOk(null);
    const { data } = await call({ preview: true });
    setPreview(data);
    const c = data?.check;
    if (!c || c.errors?.length) { setBusy(false); return; }
    if (c.needsReason && !reason) { setBusy(false); setError(`This station lost ${c.lostMinutes} min, so pick what happened, then confirm.`); return; }
    if (c.warnings?.length && !confirm) { setBusy(false); setError("Please read the note above and tick Save anyway."); return; }
    setBusy(false);
    await save();
  }
  async function save() {
    setBusy(true); setError(null);
    const { status, data } = await call({ confirm });
    setBusy(false);
    if (status === 409) { setPreview({ ...preview, check: data.check }); setError("Please read the warnings and tick Save anyway."); return; }
    if (!data.ok) { setError(data.error ?? "Could not save."); return; }
    setOk("Saved. Later stations and passengers are updated.");
    setPreview(null); setReason(""); setNote(""); router.refresh();
    window.dispatchEvent(new Event("railsamay:saved"));
  }

  const needsReason = preview?.check?.needsReason;
  const done = kind === "arr" ? row.arrDone : row.depDone;
  return (
    <div className="workspace">
      <section className="panel workpanel" aria-labelledby="report-h">
        <h2 id="report-h">Confirm a train</h2>

        <fieldset className="space-y-2" data-coach="train-list">
          <legend className="label mb-1">Train</legend>
          {rows.map((r, i) => (
            <label key={r.runId} className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-md border px-3 py-2 ${i === pick ? "border-indigo-600 bg-indigo-50" : "border-slate-200"}`}>
              <input type="radio" name="train" checked={i === pick} onChange={() => choose(i)} className="h-4 w-4 accent-[#173d3b]" />
              <span className="flex-1"><b>{r.label}</b><span className="subline block">{r.sub}</span></span>
            </label>
          ))}
        </fieldset>

        <div className="my-3" />

        <div className="space-y-4" data-coach="desk-form">
          <div role="group" aria-label="What are you reporting?" className="segmented" data-coach="kind">
            {row.schedArr !== null && <button type="button" aria-pressed={kind === "arr"} onClick={() => pickKind("arr")}>Arrival</button>}
            {row.schedDep !== null && <button type="button" aria-pressed={kind === "dep"} onClick={() => pickKind("dep")}>Departure</button>}
          </div>
          <div data-coach="time-card" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 p-3">
            <div>
              <div className="text-sm text-slate-600">{pre(row, kind).time === time && pre(row, kind).date === date ? `From the ${kind === "arr" ? row.srcArr : row.srcDep}` : "Changed by you"} · scheduled {fmt(kind === "arr" ? row.schedArr : row.schedDep)}</div>
              <div className="clock text-indigo-700">{time || "--:--"}</div>
            </div>
            <button type="button" className="btn-ghost" onClick={() => setEditing(!editing)}>{editing ? "Done" : "Change time"}</button>
          </div>
          {editing && (
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <label className="flex flex-col gap-1"><span className="text-sm font-bold">Date</span>
              <input type="date" value={date} onChange={(e) => { setDate(e.target.value); reset(); }} className="input" required />
            </label>
            <label className="flex flex-col gap-1"><span className="text-sm font-bold">Time</span>
              <input type="time" value={time} onChange={(e) => { setTime(e.target.value); reset(); }} className="input" required />
            </label>
            <button type="button" className="btn-ghost self-end" onClick={now}>Reset</button>
          </div>
          )}
          {date !== row.runDate && <p className="subline">This is day {Math.round((Date.parse(date) - Date.parse(row.runDate)) / 86400000) + 1} of the journey that started on {row.runDate}.</p>}

          {!(needsReason || reason || showReason) ? (
            <button type="button" className="text-sm font-bold text-indigo-700 underline" onClick={() => setShowReason(true)}>Add a reason</button>
          ) : (
          <div>
            <div className="mb-1 text-sm font-bold">What happened?{needsReason ? <span className="font-normal text-amber-800"> Needed: {preview?.check?.lostMinutes} min lost here</span> : null}</div>
            <div className="flex flex-wrap gap-2">
              {reasons.map((r) => <button key={r} type="button" className="reason-chip" aria-pressed={reason === r} onClick={() => setReason(reason === r ? "" : r)}>{r}</button>)}
            </div>
            <label className="mt-3 flex flex-col gap-1"><span className="text-sm font-bold">Note (optional)</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} className="input" maxLength={200} placeholder="Anything passengers should know" />
            </label>
          </div>
          )}

          {preview?.check && (
            (preview.check.errors.length > 0 || preview.check.warnings.length > 0 || preview.check.lostMinutes !== 0) && <div className="space-y-1 rounded-md bg-slate-50 p-3 text-sm" role="status">
              {preview.check.errors.map((e: string) => <p key={e} className="font-bold text-rose-700">{e}</p>)}
              {preview.check.warnings.map((w: string) => <p key={w} className="text-amber-800">{w}</p>)}
              {preview.check.lostMinutes !== 0 && <p>{preview.check.lostMinutes > 0 ? `${preview.check.lostMinutes} min later than expected.` : `${-preview.check.lostMinutes} min earlier than expected.`}</p>}
            </div>
          )}
          {preview?.check?.warnings?.length > 0 && (
            <label className="flex min-h-[44px] items-center gap-2 text-sm"><input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="h-4 w-4" /> Save anyway</label>
          )}
          {error && <p className="text-sm font-bold text-rose-700" role="alert">{error}</p>}
          {ok && <p className="rounded-md bg-emerald-100 p-3 text-sm text-emerald-800" role="status">{ok}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" data-coach="confirm" className="btn-primary" onClick={confirmNow} disabled={busy || !date || !time || (reviewer && !row.replay)}>{done ? `Correct ${kind === "arr" ? "arrival" : "departure"} to ${time}` : `Confirm ${kind === "arr" ? "arrival" : "departure"} at ${time}`}</button>
            {reviewer && !row.replay && <span className="subline self-center">Demo accounts save on replays only.</span>}
          </div>
        </div>
      </section>

      <div className="space-y-4">
        <section className="panel workpanel" aria-labelledby="impact-h" data-coach="impact">
          <h3 id="impact-h">Effect on later stations</h3>
          {!preview?.impact ? (
            <p className="subline">Shows here as you set a time.</p>
          ) : preview.impact.length === 0 ? (
            <p className="subline">This is the last station, so nothing later changes.</p>
          ) : (
            <>
              {preview.impact.map((x: any) => (
                <div key={x.name} className="row-item">
                  <div><b>{x.name}</b><div className="subline">{x.expArr}{x.change === 0 ? "" : ` · ${Math.abs(x.change)} min ${x.change > 0 ? "later" : "earlier"}`}</div></div>
                  <span className={`status ${x.delay <= 5 ? "ok" : ""}`}>{x.delay > 0 ? `+${x.delay} min` : "On time"}</span>
                </div>
              ))}
              {preview.savedTripsVisible > 0 && <p className="subline mt-2">Passengers watching this train get an alert.</p>}
            </>
          )}
        </section>
        <History items={history} />
      </div>
    </div>
  );
}

function History({ items }: { items: HistoryItem[] }) {
  return (
    <section data-coach="recent" className="panel workpanel" aria-labelledby="hist-h">
      <h3 id="hist-h">Recent reports</h3>
      {items.length === 0 && <p className="subline">No staff reports here yet.</p>}
      {items.slice(0, 4).map((x) => (
        <div key={x.id} className="border-b border-slate-200 py-2 last:border-0">
          <b>{x.corrected ? "Corrected" : "Reported"} {x.kind === "arr" ? "arrival" : "departure"} {x.at}</b>
          <div className="subline">{x.train} · {x.when}</div>
          {(x.reason || x.note) && <p className="subline">{[x.reason, x.note].filter(Boolean).join(" · ")}</p>}
        </div>
      ))}
      <p className="subline mt-2">Reports are never edited. Corrections are added as new entries.</p>
    </section>
  );
}
