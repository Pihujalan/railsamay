"use client";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

// A guided tour that holds the page until it ends: the page is dimmed and locked except the ringed
// element and the tour card. On a look step, a link or submit inside the lit element moves the tour on
// instead of leaving the page; a step marked `act` lets it work as normal. Ends on End tour, Esc or the last step.
// `advanceOnClick` moves on when the lit element is used; `wait` holds Next until an event fires, then moves on.
export type CoachStep = { target?: string; text: string; act?: boolean; advanceOnClick?: boolean; wait?: { event: string; hint: string } };
type Box = { top: number; left: number; width: number; height: number };
// One tour across the pages: where each page's part starts, so the card shows one running count.
const PARTS: Record<string, number> = { Welcome: 0, Passenger: 4, "Station master": 11, "Passenger again": 17, "My journeys": 20, "Usual delays": 23, "Station board": 27, "How it works": 29 };
const TOTAL = 31;
const PAD = 6;

export default function Coach({ steps, label, finish }: { steps: CoachStep[]; label: string; finish: ReactNode }) {
  const [i, setI] = useState(0);
  const [open, setOpen] = useState(true);
  const [box, setBox] = useState<Box | null>(null);
  const [seen, setSeen] = useState<string[]>([]);
  const [nudge, setNudge] = useState(0);
  const [key, setKey] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []); // nothing blocks the page before its code has loaded
  const router = useRouter();
  const pathname = usePathname();
  const step = steps[i];

  // Keep the tour's place for this page across refreshes and saves, until it ends.
  useEffect(() => {
    const k = `coach:${window.location.pathname}${window.location.search}:${label}`;
    try {
      // A new tour starts on Welcome: forget places saved by an earlier tour in this tab.
      if (label === "Welcome") Object.keys(sessionStorage).forEach((x) => x.startsWith("coach:") && x !== k && sessionStorage.removeItem(x));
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

  // Light up the step's element and follow it every frame (finding it again if the page re-renders).
  useEffect(() => {
    if (!open) return;
    const sel = step?.target ? `[data-coach="${step.target}"]` : null;
    let el = sel ? document.querySelector<HTMLElement>(sel) : null;
    if (!el) { setBox(null); return; }
    el.scrollIntoView({ block: el.offsetHeight > window.innerHeight * 0.5 ? "start" : "center", behavior: "smooth" });
    let frame = 0, prev = "";
    const tick = () => {
      if (!el!.isConnected && sel) el = document.querySelector<HTMLElement>(sel) ?? el;
      const r = el!.getBoundingClientRect();
      const k = `${r.top}|${r.left}|${r.width}|${r.height}`;
      if (k !== prev) { prev = k; setBox(r.width && r.height ? { top: r.top, left: r.left, width: r.width, height: r.height } : null); }
      frame = requestAnimationFrame(tick);
    };
    tick();
    // The timer is not cleared on re-render: tapping the lit part can refresh the page data, and the tour must still move on.
    const next = (delay: number) => { setTimeout(() => setI((x) => (x === i ? Math.min(x + 1, steps.length - 1) : x)), delay); };
    const inLit = (n: EventTarget | null) => n instanceof Node && !!el?.contains(n);
    // On a look step, keep the visitor on the page: a link, submit or form inside the lit element moves the tour on instead.
    const onClick = (e: MouseEvent) => {
      if (!inLit(e.target)) return;
      if (step?.act) { if (step.advanceOnClick) next(450); return; }
      const nav = (e.target as Element).closest("a[href], button, input[type=submit]") as HTMLElement | null;
      const leaves = nav && (nav.tagName === "A" || ((nav as HTMLButtonElement).form && (nav as HTMLButtonElement).type === "submit"));
      if (leaves) { e.preventDefault(); e.stopPropagation(); next(0); }
    };
    const onSubmit = (e: SubmitEvent) => { if (!step?.act && inLit(e.target)) { e.preventDefault(); e.stopPropagation(); next(0); } };
    window.addEventListener("click", onClick, true);
    window.addEventListener("submit", onSubmit, true);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("click", onClick, true); window.removeEventListener("submit", onSubmit, true); };
  }, [i, open, step, steps.length]);

  // Esc always ends the tour.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { try { if (key) sessionStorage.removeItem(key); } catch {} setOpen(false); router.replace(pathname); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [key, pathname, router]);

  if (!open || !mounted) return null;
  const last = i === steps.length - 1;
  const waiting = step?.wait && !seen.includes(step.wait.event);
  const end = () => { forget(); setOpen(false); router.replace(pathname); };
  const block = () => setNudge((n) => n + 1);
  const hole = box ? { top: box.top - PAD, left: box.left - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2 } : null;
  const cardTop = box && box.top + box.height > window.innerHeight - 210 && box.top > 230;

  const missing = !!step?.target && !hole; // the lit element isn't on screen: block nothing rather than everything

  return createPortal(
    <>
      {/* The lock: four dimmed panels around the lit element; the element itself and the card stay usable. */}
      {missing ? null : hole ? (
        <>
          <div className="coach-block" onClick={block} style={{ top: 0, left: 0, right: 0, height: Math.max(0, hole.top) }} />
          <div className="coach-block" onClick={block} style={{ top: hole.top + hole.height, left: 0, right: 0, bottom: 0 }} />
          <div className="coach-block" onClick={block} style={{ top: hole.top, left: 0, width: Math.max(0, hole.left), height: hole.height }} />
          <div className="coach-block" onClick={block} style={{ top: hole.top, left: hole.left + hole.width, right: 0, height: hole.height }} />
          <div className="coach-ring" aria-hidden="true" style={hole} />
        </>
      ) : (
        <div className="coach-block" onClick={block} style={{ inset: 0 }} />
      )}
      <div key={nudge} className={`coach-card ${nudge ? "coach-nudge" : ""}`} style={cardTop ? { top: 16, bottom: "auto" } : undefined} role="dialog" aria-modal="true" aria-label="Guided tour" aria-live="polite">
        <small>Step {(PARTS[label] ?? 0) + i + 1} of {TOTAL} · {label}</small>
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
    </>,
    document.body,
  );
}
