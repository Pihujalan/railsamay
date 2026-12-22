import { breakdown, type HaltResult, type HaltStats, type StretchStats } from "./cascade";
import { partEvidence, type Weather } from "./factors";

// One short answer to "why is it late?": where most of the delay happened and its likely reason.
// A cause is called confirmed only when station staff reported it.
export function inShort(
  results: HaltResult[],
  seq: number,
  history: HaltStats,
  originReason?: string,
  more: { weather?: Record<number, Weather>; stretch?: StretchStats } = {},
): string | null {
  const k = results.findIndex((r) => r.seq === seq);
  if (k < 0) return null;
  const h = results[k];
  const which = k === 0 ? "dep" : "arr";
  const delay = which === "arr" ? h.arrDelay : h.depDelay;
  if (delay === null) return null;
  const parts = breakdown(results, seq, which, originReason);
  let peak = 0;
  for (let i = 0; i <= k; i++) {
    const r = results[i];
    for (const d of [r.arrDelay, i < k || which === "dep" ? r.depDelay : null]) if (d !== null && d > peak) peak = d;
  }
  if (delay <= 0) {
    const label = delay === 0 ? "On time" : `${-delay} min early`;
    return peak >= 3 ? `${label}. It made up the ${peak} min it lost on the way.` : `${label}.`;
  }
  const head = `${delay} min late.`;
  // The biggest real loss, skipping waits after an early arrival (those are not delays).
  const top = [...parts].filter((p) => p.minutes >= 3).sort((a, b) => b.minutes - a.minutes).find((p) => {
    const at = p.label.match(/^At (.+)$/);
    if (!at) return true;
    const r = results.find((x) => x.name === at[1]);
    return !(r?.arrDelay != null && r.arrDelay < 0);
  });
  if (!top) return head;
  const at = top.label.match(/^At (.+)$/), span = top.label.match(/^(.+) to (.+)$/), left = top.label.match(/^Left (.+)$/);
  const where = at ? `at ${at[1]}` : span ? `between ${span[1]} and ${span[2]}` : `leaving ${left?.[1]}`;
  const why = top.kind === "reported"
    ? `${top.reason}, confirmed by station staff`
    : partEvidence(top.label, top.minutes, results, history, { ...more, originReason, expected: top.kind === "expected" });
  return `${head} Mostly ${where}. ${why}.`;
}
