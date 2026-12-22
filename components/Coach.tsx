"use client";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

// A small guided tour: rings the real element on the page and explains it in one line.
// Steps point at elements by their data-coach name. The last step shows `finish` (the way to the next screen).
export type CoachStep = { target: string; text: string };

export default function Coach({ steps, label, finish }: { steps: CoachStep[]; label: string; finish: ReactNode }) {
  const [i, setI] = useState(0);
  const [open, setOpen] = useState(true);
  const [box, setBox] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!open) return;
    const el = document.querySelector<HTMLElement>(`[data-coach="${steps[i]?.target}"]`);
    if (!el) { setBox(null); return; }
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    const update = () => {
      const r = el.getBoundingClientRect();
      setBox({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    const t = setTimeout(update, 400);
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => { clearTimeout(t); window.removeEventListener("resize", update); window.removeEventListener("scroll", update, true); };
  }, [i, open, steps]);

  if (!open) return null;
  const last = i === steps.length - 1;
  const end = () => { setOpen(false); router.replace(pathname); };
  return (
    <>
      {box && <div className="coach-ring" aria-hidden="true" style={{ top: box.top - 6, left: box.left - 6, width: box.width + 12, height: box.height + 12 }} />}
      <div className="coach-card" role="dialog" aria-label="Guided tour" aria-live="polite">
        <small>{label} · {i + 1} of {steps.length}</small>
        <p>{steps[i]?.text}</p>
        <div className="coach-actions">
          <button type="button" className="coach-skip" onClick={end}>End tour</button>
          <span className="flex-1" />
          {i > 0 && <button type="button" className="btn-ghost" onClick={() => setI(i - 1)}>Back</button>}
          {last ? finish : <button type="button" className="btn-primary" onClick={() => setI(i + 1)}>Next</button>}
        </div>
      </div>
    </>
  );
}
