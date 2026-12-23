"use client";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

// A small guided tour: rings the real element on the page and explains it in one line.
// Steps point at elements by their data-coach name. The last step shows `finish` (the way to the next screen).
export type CoachStep = { target?: string; text: string; wait?: { event: string; hint: string } };

export default function Coach({ steps, label, finish }: { steps: CoachStep[]; label: string; finish: ReactNode }) {
  const [i, setI] = useState(0);
  const [open, setOpen] = useState(true);
  const key = `coach:${label}:${steps.length}`;
  const [box, setBox] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const [seen, setSeen] = useState<string[]>([]);
  const router = useRouter();
  const pathname = usePathname();
  // A step can wait for something the person does on the page (like pressing Confirm) before it moves on.
  const events = steps.map((s) => s.wait?.event).filter(Boolean).join("|");
  // A save refreshes the page and can remount the tour; pick up where it was if that happened in the last minute.
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) ?? "null");
      if (saved && Date.now() - saved.at < 60000) { setI(Math.min(saved.i, steps.length - 1)); setSeen(saved.seen ?? []); }
    } catch {}
  }, [key, steps.length]);
  useEffect(() => {
    try { sessionStorage.setItem(key, JSON.stringify({ i, seen, at: Date.now() })); } catch {}
  }, [key, i, seen]);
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
    if (!open) return;
    const target = steps[i]?.target;
    const el = target ? document.querySelector<HTMLElement>(`[data-coach="${target}"]`) : null;
    if (!el) { setBox(null); return; }
    // Tall areas start near the top; small ones sit in the middle, clear of the card at the bottom.
    el.scrollIntoView({ block: el.offsetHeight > window.innerHeight * 0.5 ? "start" : "center", behavior: "smooth" });
    // Follow the element every frame, so the ring stays on it while the page scrolls or sticky parts move.
    let frame = 0, prev = "";
    const tick = () => {
      const r = el.getBoundingClientRect();
      const key = `${r.top}|${r.left}|${r.width}|${r.height}`;
      if (key !== prev) { prev = key; setBox({ top: r.top, left: r.left, width: r.width, height: r.height }); }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [i, open, steps]);

  if (!open) return null;
  const last = i === steps.length - 1;
  const wait = steps[i]?.wait;
  const blocked = wait && !seen.includes(wait.event) ? <span className="text-sm font-semibold text-slate-600">{wait.hint}</span> : null;
  const end = () => { setOpen(false); router.replace(pathname); };
  return (
    <>
      {box && <div className="coach-ring" aria-hidden="true" style={{ top: box.top - 6, left: box.left - 6, width: box.width + 12, height: box.height + 12 }} />}
      <div className="coach-card" style={box && box.top + box.height > window.innerHeight - 210 && box.top > 230 ? { top: 16, bottom: "auto" } : undefined} role="dialog" aria-label="Guided tour" aria-live="polite">
        <small>{label} · {i + 1} of {steps.length}</small>
        <p>{steps[i]?.text}</p>
        <div className="coach-actions">
          <button type="button" className="coach-skip" onClick={end}>End tour</button>
          <span className="flex-1" />
          {i > 0 && <button type="button" className="btn-ghost" onClick={() => setI(i - 1)}>Back</button>}
          {blocked ?? (last ? finish : <button type="button" className="btn-primary" onClick={() => setI(i + 1)}>Next</button>)}
        </div>
      </div>
    </>
  );
}
