"use client";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

// A small guided tour: rings the real element on the page and explains it in one line.
// Steps point at elements by their data-coach name. The last step shows `finish` (the way to the next screen).
export type CoachStep = { target: string; text: string };

export default function Coach({ steps, label, finish, waitFor }: { steps: CoachStep[]; label: string; finish: ReactNode; waitFor?: { event: string; hint: string } }) {
  const [i, setI] = useState(0);
  const [ready, setReady] = useState(!waitFor);
  useEffect(() => {
    if (!waitFor) return;
    const on = () => setReady(true);
    window.addEventListener(waitFor.event, on);
    return () => window.removeEventListener(waitFor.event, on);
  }, [waitFor]);
  const [open, setOpen] = useState(true);
  const [box, setBox] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!open) return;
    const el = document.querySelector<HTMLElement>(`[data-coach="${steps[i]?.target}"]`);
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
          {last ? (ready ? finish : <span className="text-sm font-semibold text-slate-600">{waitFor?.hint}</span>) : <button type="button" className="btn-primary" onClick={() => setI(i + 1)}>Next</button>}
        </div>
      </div>
    </>
  );
}
