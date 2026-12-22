import { computeRun, type Halt, type HaltStats, type Report, type StretchStats } from "./cascade";

// Turn real past runs into (1) median running time per stretch, (2) delay range per halt,
// (3) an honest backtest: does RailSamay beat simply carrying today's delay forward?
export type PastRun = { runDate: string; byseq: Record<number, { arr: number | null; dep: number | null }> }; // delays in minutes

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return 0;
  const idx = (s.length - 1) * p;
  const lo = Math.floor(idx), hi = Math.ceil(idx);
  return Math.round(s[lo] + (s[hi] - s[lo]) * (idx - lo));
};

export function buildStats(halts: Halt[], runs: PastRun[]) {
  const ordered = [...halts].sort((a, b) => a.seq - b.seq);
  const stretch: { from_seq: number; median_run: number; samples: number }[] = [];
  const haltStats: { seq: number; median_delay: number; p25: number; p75: number; samples: number }[] = [];
  for (let i = 1; i < ordered.length; i++) {
    const prev = ordered[i - 1], h = ordered[i];
    if (prev.schedDep === null || h.schedArr === null) continue;
    const runsMin: number[] = [];
    for (const r of runs) {
      const d0 = r.byseq[prev.seq]?.dep, a1 = r.byseq[h.seq]?.arr;
      if (d0 == null || a1 == null) continue;
      runsMin.push(h.schedArr + a1 - (prev.schedDep + d0));
    }
    if (runsMin.length) stretch.push({ from_seq: prev.seq, median_run: pct(runsMin, 0.5), samples: runsMin.length });
  }
  for (const h of ordered) {
    const ds = runs.map((r) => r.byseq[h.seq]?.arr).filter((x): x is number => x != null);
    if (ds.length) haltStats.push({ seq: h.seq, median_delay: pct(ds, 0.5), p25: pct(ds, 0.25), p75: pct(ds, 0.75), samples: ds.length });
  }
  return { stretch, haltStats, backtest: backtest(ordered, runs) };
}

// Time split, so the test is fair: build running times from the EARLIER real runs only,
// then test on the LATER runs. For each test run we pretend we only know its real departure
// from the middle halt, predict the arrival delay at the last halt, and compare with what happened.
// Reports mean absolute error, the share of predictions within 10 min, and how many runs each side used.
export function backtest(halts: Halt[], runs: PastRun[]) {
  const mid = halts[Math.floor(halts.length / 2)];
  const last = halts[halts.length - 1];
  const sorted = [...runs].sort((a, b) => a.runDate.localeCompare(b.runDate));
  const cut = Math.max(1, Math.floor(sorted.length * 2 / 3));
  const trainSet = sorted.slice(0, cut), testSet = sorted.slice(cut);
  const st = buildStretchOnly(halts, trainSet);
  const hist: HaltStats = {};
  for (const h of halts) {
    const ds = trainSet.map((r) => r.byseq[h.seq]?.arr).filter((x): x is number => x != null);
    if (ds.length) hist[h.seq] = { median: pct(ds, 0.5), p25: pct(ds, 0.25), p75: pct(ds, 0.75), samples: ds.length };
  }
  const errs = { carry_forward: [] as number[], railsamay: [] as number[] };
  for (const r of testSet) {
    const midDep = r.byseq[mid.seq]?.dep, actual = r.byseq[last.seq]?.arr;
    if (midDep == null || actual == null || mid.schedDep === null) continue;
    const rep: Report = { seq: mid.seq, kind: "dep", at: mid.schedDep + midDep, source: "live_feed" };
    const res = computeRun(halts, [rep], st, hist);
    const predicted = res[res.length - 1].arrDelay ?? 0;
    errs.railsamay.push(Math.abs(predicted - actual));
    errs.carry_forward.push(Math.abs(midDep - actual));
  }
  const mae = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
  const within10 = (xs: number[]) => (xs.length ? Math.round((xs.filter((x) => x <= 10).length / xs.length) * 100) : null);
  return (["carry_forward", "railsamay"] as const).map((method) => ({
    method, mae: mae(errs[method]), within_10: within10(errs[method]), runs: errs[method].length, train_runs: trainSet.length,
  }));
}

function buildStretchOnly(halts: Halt[], runs: PastRun[]): StretchStats {
  const out: StretchStats = {};
  for (let i = 1; i < halts.length; i++) {
    const prev = halts[i - 1], h = halts[i];
    if (prev.schedDep === null || h.schedArr === null) continue;
    const xs: number[] = [];
    for (const r of runs) {
      const d0 = r.byseq[prev.seq]?.dep, a1 = r.byseq[h.seq]?.arr;
      if (d0 != null && a1 != null) xs.push(h.schedArr + a1 - (prev.schedDep + d0));
    }
    if (xs.length) out[prev.seq] = { medianRun: pct(xs, 0.5), samples: xs.length };
  }
  return out;
}
