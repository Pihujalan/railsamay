import type { HaltResult, HaltStats, StretchStats } from "./cascade";

// Likely factors: evidence the app has, shown apart from the breakdown and never as a confirmed cause.
export type Weather = { code: number; visibility: number | null; hour: string };
export type Factor = { text: string; source: string };

const WX: Record<number, string> = { 45: "Fog", 48: "Freezing fog", 63: "Moderate rain", 65: "Heavy rain", 82: "Violent rain showers", 95: "Thunderstorm", 96: "Thunderstorm with hail", 99: "Thunderstorm with hail" };

export function likelyFactors(o: {
  results: HaltResult[]; whySeq: number; history: HaltStats; stretch: StretchStats;
  originReason?: string; weather?: Record<number, Weather>; runs: number;
}): Factor[] {
  const k = o.results.findIndex((r) => r.seq === o.whySeq);
  if (k < 0) return [];
  const out: (Factor & { weight: number })[] = [];
  if (o.originReason) out.push({ text: `${o.originReason}, so this train could not leave on time.`, source: "Incoming train's real times", weight: 100 });
  for (let i = 1; i <= k; i++) {
    const a = o.results[i - 1], b = o.results[i];
    // (a) Where this train usually loses or makes up time, from real past runs.
    const ha = i - 1 === 0 ? { median: 0, samples: Infinity } : o.history[a.seq];
    const hb = o.history[b.seq];
    // How much this run gained or lost on this stretch (real or expected).
    const before = i - 1 === 0 ? (a.depDelay ?? 0) : (a.depDelay ?? a.arrDelay ?? 0);
    const change = b.arrDelay === null ? 0 : b.arrDelay - before;
    if (ha && hb && hb.samples >= 10 && change >= 3) {
      const d = hb.median - ha.median;
      if (d >= 3) out.push({ text: change > d * 1.4 ? `${a.name} to ${b.name}: this train usually loses about ${d} min here; this time it lost ${change}, more than usual.` : change < d * 0.7 ? `${a.name} to ${b.name}: this train usually loses about ${d} min here; this time it lost ${change}, less than usual.` : `${a.name} to ${b.name}: this train usually loses about ${d} min here, so the ${change} min lost this time is normal for this stretch.`, source: `Median of ${hb.samples} past runs`, weight: change });
    }
    // (d) Slack in the timetable: scheduled running time longer than what trains really take.
    const st = o.stretch[a.seq];
    if (st && st.samples >= 5 && a.schedDep !== null && b.schedArr !== null) {
      const slack = b.schedArr - a.schedDep - st.medianRun;
      if (slack >= 5 && change <= -3) out.push({ text: `The timetable allows ${b.schedArr - a.schedDep} min from ${a.name} to ${b.name}, but trains usually take ${st.medianRun}, so up to ${slack} min of delay can be made up here. That explains the time recovered.`, source: `Median of ${st.samples} past runs`, weight: slack / 2 });
    }
  }
  // (c) Weather at the halts around the time the train is there.
  for (let i = 0; i <= k; i++) {
    const r = o.results[i], w = o.weather?.[r.seq];
    if (!w) continue;
    const name = WX[w.code] ?? (w.visibility !== null && w.visibility < 1000 ? "Low visibility" : null);
    if (!name) continue;
    const vis = w.visibility !== null && w.visibility < 5000 ? `, visibility about ${w.visibility < 1000 ? `${Math.round(w.visibility / 10) * 10} m` : `${(w.visibility / 1000).toFixed(1)} km`}` : "";
    out.push({ text: `${name} near ${r.name} around ${w.hour}${vis}. Fog slows trains in north India in winter.`, source: "Open-Meteo weather data", weight: 50 });
  }
  return out.sort((x, y) => y.weight - x.weight).slice(0, 4).map(({ weight: _w, ...f }) => f);
}

// One line of evidence for a live-feed part of the breakdown, so a delay with no reported cause
// still says whether it is normal for that stretch. Uses the median arrival delay at each halt
// over real past runs; never states a cause.
export function partEvidence(label: string, minutes: number, results: HaltResult[], history: HaltStats): string | null {
  const at = label.match(/^At (.+)$/);
  if (at) {
    const h = results.find((r) => r.name === at[1]);
    const early = h?.arrDelay != null && h.arrDelay < 0 ? -h.arrDelay : 0;
    if (early > 0 && minutes > 0) {
      const extra = minutes - Math.min(early, minutes);
      return `Arrived ${early} min early and waited for its departure time${extra >= 2 ? `, then left ${extra} min late` : ""}`;
    }
    if (minutes >= 2) return `Stopped about ${minutes} min longer than the timetable allows`;
    if (minutes <= -2) return `Left ${-minutes} min sooner than the timetable, making up time`;
    return null;
  }
  const span = label.match(/^(.+) to (.+)$/);
  if (!span) return null;
  const ia = results.findIndex((r) => r.name === span[1]);
  const ib = results.findIndex((r) => r.name === span[2]);
  if (ia < 0 || ib <= ia) return null;
  const ha = ia === 0 ? { median: 0, samples: Infinity } : history[results[ia].seq];
  const hb = history[results[ib].seq];
  if (!ha || !hb || ha.samples < 10 || hb.samples < 10) return null;
  const usual = hb.median - ha.median;
  const usualText = usual >= 1 ? `usually loses about ${usual} min here` : usual <= -1 ? `usually makes up about ${-usual} min here` : "usually keeps time here";
  const diff = minutes - usual;
  if (Math.abs(diff) <= 3) return `Normal for this stretch: it ${usualText}`;
  if (diff > 3) return `${diff} min worse than usual: it ${usualText}`;
  return `${-diff} min better than usual: it ${usualText}`;
}
