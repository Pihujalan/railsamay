import { breakdown, type HaltResult, type HaltStats } from "./cascade";

// One plain sentence that answers "why is it late?" from the breakdown, for the top of the why panel
// and the home page. It names the biggest losses and only calls something a cause when staff reported it.
export function inShort(results: HaltResult[], seq: number, history: HaltStats, originReason?: string): string | null {
  const k = results.findIndex((r) => r.seq === seq);
  if (k < 0) return null;
  const h = results[k];
  const which = k === 0 ? "dep" : "arr";
  const delay = which === "arr" ? h.arrDelay : h.depDelay;
  if (delay === null) return null;
  const parts = breakdown(results, seq, which, originReason);
  const usual = (a: string, b: string) => {
    const ia = results.findIndex((r) => r.name === a), ib = results.findIndex((r) => r.name === b);
    const ha = ia === 0 ? { median: 0, samples: 99 } : history[results[ia]?.seq], hb = history[results[ib]?.seq];
    return ia >= 0 && ib > ia && ha && hb && ha.samples >= 10 && hb.samples >= 10 ? hb.median - ha.median : null;
  };
  const phrase = (p: (typeof parts)[number]): string | null => {
    const at = p.label.match(/^At (.+)$/), span = p.label.match(/^(.+) to (.+)$/), left = p.label.match(/^Left (.+)$/);
    if (p.kind === "reported") return `${p.minutes} min ${at ? `at ${at[1]}` : span ? `between ${span[1]} and ${span[2]}` : `leaving ${left?.[1]}`}, where staff reported ${p.reason.charAt(0).toLowerCase()}${p.reason.slice(1)}`;
    if (at) {
      const r = results.find((x) => x.name === at[1]);
      const early = r?.arrDelay != null && r.arrDelay < 0 ? -r.arrDelay : 0;
      const extra = p.minutes - Math.min(early, p.minutes);
      return extra >= 3 ? `${extra} min in a longer stop at ${at[1]}` : null;
    }
    if (left) return `${p.minutes} min late leaving ${left[1]}`;
    if (span) {
      const u = usual(span[1], span[2]);
      const note = p.kind === "expected" ? "expected from past runs" : u === null ? "from the live feed" : p.minutes - u > 3 ? `${p.minutes - u} more than usual` : "about usual there";
      return `${p.minutes} min between ${span[1]} and ${span[2]} (${note})`;
    }
    return null;
  };
  const lost = parts.filter((p) => p.minutes >= 3).sort((a, b) => b.minutes - a.minutes).map(phrase).filter((x): x is string => Boolean(x)).slice(0, 2);
  // Time made up after the worst point, not the sum of every early arrival (those are cancelled by waiting).
  let peak = 0, peakAt = "";
  for (let i = 0; i <= k; i++) {
    const r = results[i];
    for (const d of [r.arrDelay, i < k || which === "dep" ? r.depDelay : null]) if (d !== null && d > peak) { peak = d; peakAt = r.name; }
  }
  const made = peak - delay;
  if (delay <= 0) {
    return lost.length ? `${delay === 0 ? "On time" : `${-delay} min early`} at ${h.name}: it lost ${lost.join(", and ")}, and made it all up after being ${peak} min late at ${peakAt}.` : `${delay === 0 ? "On time" : `${-delay} min early`} at ${h.name}, with no real delay on the way.`;
  }
  const head = `${delay} min late at ${h.name}.`;
  if (!lost.length) return head;
  return `${head} It lost ${lost.join(", and ")}${made >= 3 ? `, then made up ${made} min after being ${peak} min late at ${peakAt}` : ""}.`;
}
