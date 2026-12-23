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

// The likely reason for one step of the breakdown when no station staff report covers it.
// Built only from real evidence: the incoming train, the timetable, past runs and weather.
// Phrased as likely, never as confirmed; when nothing explains a step it says so plainly.
export function partEvidence(
  label: string,
  minutes: number,
  results: HaltResult[],
  history: HaltStats,
  more: { weather?: Record<number, Weather>; stretch?: StretchStats; originReason?: string; expected?: boolean } = {},
): string {
  const wx = (seq?: number) => {
    const w = seq === undefined ? undefined : more.weather?.[seq];
    if (!w) return null;
    return WX[w.code] ?? (w.visibility !== null && w.visibility < 1000 ? "Low visibility" : null);
  };
  const left = label.match(/^Left (.+)$/);
  if (left) {
    if (minutes <= 0) return "Left on time";
    if (more.originReason) return `Likely: ${more.originReason.charAt(0).toLowerCase()}${more.originReason.slice(1)}`;
    const w = wx(results[0]?.seq);
    return w ? `Likely: ${w.toLowerCase()} at ${left[1]}` : `Likely: the coaches were ready late at ${left[1]}`;
  }
  const at = label.match(/^At (.+)$/);
  if (at) {
    const h = results.find((r) => r.name === at[1]);
    const early = h?.arrDelay != null && h.arrDelay < 0 ? -h.arrDelay : 0;
    if (minutes <= 0) return "Made up time with a shorter halt";
    if (early > 0) {
      const extra = minutes - Math.min(early, minutes);
      return extra >= 2 ? `Arrived early, then left ${extra} min late` : "Arrived early and waited for its departure time";
    }
    const w = wx(h?.seq);
    return w ? `Likely: ${w.toLowerCase()} at ${at[1]}` : `Likely: a longer halt than scheduled (${minutes} min extra)`;
  }
  const span = label.match(/^(.+) to (.+)$/);
  if (!span) return minutes > 0 ? "Likely: held at a signal or for another train" : "Made up time";
  const ia = results.findIndex((r) => r.name === span[1]);
  const ib = results.findIndex((r) => r.name === span[2]);
  const ha = ia === 0 ? { median: 0, samples: Infinity } : ia > 0 ? history[results[ia].seq] : undefined;
  const hb = ib > 0 ? history[results[ib].seq] : undefined;
  const usual = ha && hb && ha.samples >= 10 && hb.samples >= 10 && ib > ia ? hb.median - ha.median : null;
  // Spare minutes in the timetable, for a single stretch with enough real running times.
  const st = ia >= 0 && ib === ia + 1 ? more.stretch?.[results[ia].seq] : undefined;
  const a = results[ia], b = results[ib];
  const slack = st && st.samples >= 5 && a?.schedDep != null && b?.schedArr != null ? b.schedArr - a.schedDep - st.medianRun : null;
  if (minutes < 0) {
    if (slack !== null && slack >= 3) return more.expected ? "Expected to make up time: the timetable has spare minutes here" : "Made up time: the timetable has spare minutes here";
    if (usual !== null && usual < 0) return more.expected ? "Expected to make up time, as on most days" : "Made up time, as on most days";
    return more.expected ? "Expected to make up time" : "Made up time here";
  }
  const w = wx(b?.seq) ?? wx(a?.seq);
  if (w && !more.expected) return `Likely: ${w.toLowerCase()} near ${span[2]}`;
  // No bad weather and no staff report: on Indian Railways an unplanned loss on the run is most often a signal stop or giving way to another train.
  const clear = b?.seq !== undefined && more.weather?.[b.seq] ? " (weather was clear)" : "";
  const held = `held at signals or for another train${clear}`;
  if (usual !== null && usual >= 3) {
    if (more.expected) return `Expected: this stretch is usually slow (about ${usual} min)`;
    const diff = minutes - usual;
    return diff > 3 ? `Likely: a usually slow stretch, plus ${diff} min ${held}` : `Likely: a usually slow stretch (about ${usual} min on most days)`;
  }
  if (more.expected) return "Expected from past runs";
  return `Likely: ${held}`;
}
