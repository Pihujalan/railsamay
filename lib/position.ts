import type { HaltResult } from "./cascade";

// Where is the train now? Anchored on the last real event (live feed or station report),
// then moved forward along the expected times when we know the clock (live runs only).
export type Position = {
  state: "not_started" | "at" | "moving" | "about_to_reach" | "arrived";
  at: number;        // index of the halt the train is at, or has just left
  next: number | null; // index of the next halt while moving
  fraction: number;  // 0..1 between at and next
  minsToNext: number | null;
  estimated: boolean; // false only when the state comes straight from a real event
};

const real = (s: string | null) => s === "reported" || s === "feed";

export function trainPosition(results: HaltResult[], nowMin: number | null, aboutToReach = 5): Position {
  const n = results.length;
  const last = n - 1;
  // Last real event.
  let rIdx = -1, rDeparted = false;
  for (let i = 0; i < n; i++) {
    if (real(results[i].depStatus)) { rIdx = i; rDeparted = true; }
    else if (real(results[i].arrStatus)) { rIdx = i; rDeparted = false; }
  }
  const arrOf = (i: number) => results[i].expArr ?? results[i].expDep ?? 0;
  const depOf = (i: number) => results[i].expDep ?? results[i].expArr ?? 0;

  if (rIdx === last && !rDeparted) return { state: "arrived", at: last, next: null, fraction: 0, minsToNext: null, estimated: false };

  if (nowMin === null) {
    // Replay or no clock: show the last real event as it stands.
    if (rIdx < 0) return { state: "not_started", at: 0, next: null, fraction: 0, minsToNext: null, estimated: false };
    if (!rDeparted) return { state: "at", at: rIdx, next: null, fraction: 0, minsToNext: null, estimated: false };
    return { state: "moving", at: rIdx, next: rIdx + 1, fraction: 0.15, minsToNext: arrOf(rIdx + 1) - depOf(rIdx), estimated: false };
  }

  if (rIdx < 0 && nowMin < depOf(0)) return { state: "not_started", at: 0, next: null, fraction: 0, minsToNext: depOf(0) - nowMin, estimated: true };
  if (nowMin >= arrOf(last)) return { state: "arrived", at: last, next: null, fraction: 0, minsToNext: null, estimated: true };

  // Walk forward from the last real event; never place the train behind it.
  const start = Math.max(0, rIdx);
  for (let i = start; i < last; i++) {
    const departed = i < rIdx || (i === rIdx && rDeparted) || nowMin >= depOf(i);
    if (!departed) {
      const isReal = i === rIdx && !rDeparted;
      return { state: "at", at: i, next: null, fraction: 0, minsToNext: null, estimated: !isReal };
    }
    const nextArr = arrOf(i + 1);
    if (nowMin < nextArr) {
      const span = Math.max(1, nextArr - depOf(i));
      const fraction = Math.min(0.95, Math.max(0.05, (nowMin - depOf(i)) / span));
      const left = nextArr - nowMin;
      return { state: left <= aboutToReach ? "about_to_reach" : "moving", at: i, next: i + 1, fraction, minsToNext: left, estimated: true };
    }
  }
  return { state: "arrived", at: last, next: null, fraction: 0, minsToNext: null, estimated: true };
}
