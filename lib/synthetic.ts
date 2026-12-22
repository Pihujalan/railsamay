import type { Halt } from "./cascade";
import type { PastRun } from "./stats";

// Realistic synthetic past runs, used ONLY where real RailRadar history is too thin.
// Every row they produce is stored with synthetic = true and labelled in the app; the accuracy
// check never uses them. Deterministic per train and date, so a reload gives the same runs.
function rng(seedText: string) {
  let h = 1779033703 ^ seedText.length;
  for (let i = 0; i < seedText.length; i++) { h = Math.imul(h ^ seedText.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}

export function syntheticRun(train: string, runDate: string, halts: Halt[]): PastRun {
  const r = rng(`${train}:${runDate}`);
  const between = (a: number, b: number) => Math.round(a + (b - a) * r());
  const ordered = [...halts].sort((a, b) => a.seq - b.seq);
  const month = Number(runDate.slice(5, 7));
  const winter = month === 12 || month === 1;
  const first = ordered[0];
  // Late departure from the origin: fog on winter mornings is the big one in north India.
  const morning = first.schedDep !== null && first.schedDep % 1440 < 9 * 60;
  const p = r();
  let dep0 = p < 0.7 ? between(0, 3) : p < 0.9 ? between(4, 12) : between(13, 30);
  if (winter && morning && r() < 0.3) dep0 += between(15, 60);
  const byseq: PastRun["byseq"] = { [first.seq]: { arr: null, dep: dep0 } };
  let depAt = (first.schedDep ?? 0) + dep0;
  for (let i = 1; i < ordered.length; i++) {
    const prev = ordered[i - 1], h = ordered[i];
    if (prev.schedDep === null || h.schedArr === null) continue;
    const sched = h.schedArr - prev.schedDep;
    const late = depAt - prev.schedDep;
    // A late train claws back part of the timetable's recovery margin; incidents (signals, crossings) add time.
    const recover = late > 0 ? Math.min(late, Math.round(sched * 0.06 * (0.3 + 0.7 * r()))) : 0;
    const incident = r() < 0.12 ? between(4, 18) : 0;
    const arrAt = Math.max(h.schedArr - 4, depAt + sched - recover + incident + between(-1, 2));
    const arr = arrAt - h.schedArr;
    let dep: number | null = null;
    if (h.schedDep !== null) {
      depAt = Math.max(h.schedDep, arrAt + h.minDwell) + (r() < 0.15 ? between(1, 3) : 0);
      dep = depAt - h.schedDep;
    }
    byseq[h.seq] = { arr, dep };
  }
  return { runDate, byseq };
}
