"use client";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

// A guided tour that holds the page until it ends: the page is dimmed and locked, only the ringed
// element is lit, and only a step marked `act` lets you use it. It ends only on End tour or the last step.
// `advanceOnClick` moves on when the lit element is used; `wait` holds Next until an event fires, then moves on.
export type CoachStep = { target?: string; text: string; act?: boolean; advanceOnClick?: boolean; wait?: { event: string; hint: string } };
type Box = { top: number; left: number; width: number; height: number };
const PAD = 6;

export default function Coach({ steps, label, finish }: { steps: CoachStep[]; label: string; finish: ReactNode }) {
  const [i, setI] = useState(0);
  const [open, setOpen] = useState(true);
  const [box, setBox] = useState<Box | null>(null);
  const [seen, setSeen] = useState<string[]>([]);
  const [nudge, setNudge] = useState(0);
  const [key, setKey] = useState<string | null>(null);
  const router = useRouter();
  const pathname = usePathname();
  const step = steps[i];

  // Keep the tour's place for this page across refreshes and saves, until it ends.
  useEffect(() => {
    const k = `coach:${window.location.pathname}${window.location.search}:${label}`;
    try {
      const saved = JSON.parse(sessionStorage.getItem(k) ?? "null");
      if (saved) { setI(Math.min(saved.i ?? 0, steps.length - 1)); setSeen(saved.seen ?? []); }
    } catch {}
    setKey(k);
  }, [label, steps.length]);
  useEffect(() => {
    if (!key) return;
    try { sessionStorage.setItem(key, JSON.stringify({ i, seen })); } catch {}
  }, [key, i, seen]);
  const forget = () => { try { if (key) sessionStorage.removeItem(key); } catch {} };

  // Events a step waits for (like a saved report); once it fires, the tour moves on by itself.
  const events = steps.map((s) => s.wait?.event).filter(Boolean).join("|");
  useEffect(() => {
    if (!events) return;
    const offs = events.split("|").map((e) => {
      const on = () => setSeen((x) => (x.includes(e) ? x : [...x, e]));
      window.addEventListener(e, on);
      return () => window.removeEventListener(e, on);
    });
    return () => offs.forEach((f) => f());
  }, [events]);
  useEffect(() => {
    if (step?.wait && seen.includes(step.wait.event) && i < steps.length - 1) {
      const t = setTimeout(() => setI((x) => (x === i ? x + 1 : x)), 900);
      return () => clearTimeout(t);
    }
  }, [seen, i, step, steps.length]);

  // Light up the step's element and follow it every frame.
  useEffect(() => {
    if (!open) return;
    const el = step?.target ? document.querySelector<HTMLElement>(`[data-coach="${step.target}"]`) : null;
    if (!el) { setBox(null); return; }
    el.scrollIntoView({ block: el.offsetHeight > window.innerHeight * 0.5 ? "start" : "center", behavior: "smooth" });
    let frame = 0, prev = "";
    const tick = () => {
      const r = el.getBoundingClientRect();
      const k = `${r.top}|${r.left}|${r.width}|${r.height}`;
      if (k !== prev) { prev = k; setBox({ top: r.top, left: r.left, width: r.width, height: r.height }); }
      frame = requestAnimationFrame(tick);
    };
    tick();
    let t: ReturnType<typeof setTimeout> | undefined;
    const onClick = () => { t = setTimeout(() => setI((x) => (x === i ? Math.min(x + 1, steps.length - 1) : x)), 450); };
    if (step?.act && step.advanceOnClick) el.addEventListener("click", onClick);
    return () => { cancelAnimationFrame(frame); el.removeEventListener("click", onClick); if (t) clearTimeout(t); };
  }, [i, open, step, steps.length]);

  if (!open) return null;
  const last = i === steps.length - 1;
  const waiting = step?.wait && !seen.includes(step.wait.event);
  const end = () => { forget(); setOpen(false); router.replace(pathname); };
  const block = () => setNudge((n) => n + 1);
  const hole = box ? { top: box.top - PAD, left: box.left - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2 } : null;
  const cardTop = box && box.top + box.height > window.innerHeight - 210 && box.top > 230;

  return (
    <>
      {/* The lock: four dimmed panels around the lit element, and a clear cover over it unless this step lets you use it. */}
      {hole ? (
        <>
          <div className="coach-block" onClick={block} style={{ top: 0, left: 0, right: 0, height: Math.max(0, hole.top) }} />
          <div className="coach-block" onClick={block} style={{ top: hole.top + hole.height, left: 0, right: 0, bottom: 0 }} />
          <div className="coach-block" onClick={block} style={{ top: hole.top, left: 0, width: Math.max(0, hole.left), height: hole.height }} />
          <div className="coach-block" onClick={block} style={{ top: hole.top, left: hole.left + hole.width, right: 0, height: hole.height }} />
          {!step?.act && <div className="coach-block clear" onClick={block} style={hole} />}
          <div className="coach-ring" aria-hidden="true" style={hole} />
        </>
      ) : (
        <div className="coach-block" onClick={block} style={{ inset: 0 }} />
      )}
      <div key={nudge} className={`coach-card ${nudge ? "coach-nudge" : ""}`} style={cardTop ? { top: 16, bottom: "auto" } : undefined} role="dialog" aria-modal="true" aria-label="Guided tour" aria-live="polite">
        <small>{label} · {i + 1} of {steps.length}</small>
        <p>{step?.text}</p>
        <div className="coach-actions">
          <button type="button" className="coach-skip" onClick={end}>End tour</button>
          <span className="flex-1" />
          {i > 0 && <button type="button" className="btn-ghost" onClick={() => setI(i - 1)}>Back</button>}
          {waiting ? <span className="text-sm font-semibold text-slate-600">{step!.wait!.hint}</span>
            : step?.advanceOnClick ? <span className="text-sm font-semibold text-slate-600">Tap the lit part to go on</span>
            : last ? <span onClickCapture={forget}>{finish}</span>
            : <button type="button" className="btn-primary" onClick={() => setI(i + 1)}>Next</button>}
        </div>
      </div>
    </>
  );
}
