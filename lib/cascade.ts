// RailSamay delay cascade: derive expected times and a "Why late?" breakdown
// from the real timetable plus real reported times. Pure functions, no I/O.
//
// Time unit: minutes after 00:00 IST on the run's start date (day 1).
// A day-2 time of 00:56 is 1440 + 56 = 1496.

export type Halt = {
  seq: number;
  code: string;
  name: string;
  schedArr: number | null; // null at origin
  schedDep: number | null; // null at destination
  minDwell: number; // minutes a halt can be cut down to
  platform?: string | null;
};

export type Source = "station_master" | "live_feed";

export type Report = {
  seq: number;
  kind: "arr" | "dep";
  at: number; // minutes, same unit as the timetable
  source: Source;
  reason?: string | null;
  note?: string | null;
  enteredAt?: string; // ISO time, used to pick the latest entry
  enteredBy?: string | null;
};

// Real running time per stretch, keyed by the seq of the halt the stretch starts at.
export type StretchStats = Record<number, { medianRun: number; samples: number }>;
// Real arrival delay history per halt, for the estimate before any report exists.
export type HaltStats = Record<number, { median: number; p25: number; p75: number; samples: number }>;

export type Options = {
  slack?: number; // fallback slack on a stretch with too little history (default 5%)
  minStretchSamples?: number; // default 5
  minHaltSamples?: number; // default 10
  // Rake link: this run cannot leave its origin before this time (incoming train late).
  originReadyAt?: { at: number; reason: string } | null;
};

export type HaltResult = {
  seq: number;
  code: string;
  name: string;
  platform?: string | null;
  schedArr: number | null;
  schedDep: number | null;
  expArr: number | null;
  expDep: number | null;
  arrDelay: number | null;
  depDelay: number | null;
  arrStatus: "reported" | "feed" | "expected" | "history" | null;
  depStatus: "reported" | "feed" | "expected" | "history" | null;
  arrReport?: Report;
  depReport?: Report;
  range?: { low: number; high: number; samples: number }; // estimate before departure
};

export type Part = {
  label: string; // "Left New Delhi", "New Delhi to Alwar", "At Jaipur"
  minutes: number; // + lost, - recovered
  kind: "reported" | "feed" | "expected";
  reason: string;
  reportedBy?: Source;
};

const pickReport = (reports: Report[], seq: number, kind: "arr" | "dep"): Report | undefined => {
  const matching = reports.filter((r) => r.seq === seq && r.kind === kind);
  if (matching.length === 0) return undefined;
  // Station master beats live feed; within one source the latest entry wins.
  const rank = (r: Report) => (r.source === "station_master" ? 1 : 0);
  return [...matching].sort(
    (a, b) => rank(b) - rank(a) || (b.enteredAt ?? "").localeCompare(a.enteredAt ?? ""),
  )[0];
};

const statusOf = (r?: Report) => (r ? (r.source === "station_master" ? "reported" : "feed") : null);

export function computeRun(
  halts: Halt[],
  reports: Report[],
  stretch: StretchStats = {},
  history: HaltStats = {},
  opts: Options = {},
): HaltResult[] {
  const slack = opts.slack ?? 0.05;
  const minStretch = opts.minStretchSamples ?? 5;
  const minHalt = opts.minHaltSamples ?? 10;
  const ordered = [...halts].sort((a, b) => a.seq - b.seq);
  const hasAnyReport = reports.length > 0 || Boolean(opts.originReadyAt);
  const out: HaltResult[] = [];
  let prevDep: number | null = null;

  for (let i = 0; i < ordered.length; i++) {
    const h = ordered[i];
    const arrReport = i > 0 ? pickReport(reports, h.seq, "arr") : undefined;
    const depReport = h.schedDep !== null ? pickReport(reports, h.seq, "dep") : undefined;
    let expArr: number | null = null;
    let arrStatus: HaltResult["arrStatus"] = null;
    let range: HaltResult["range"];

    if (i > 0 && h.schedArr !== null) {
      if (arrReport) {
        expArr = arrReport.at;
        arrStatus = statusOf(arrReport);
      } else if (!hasAnyReport && history[h.seq] && history[h.seq].samples >= minHalt) {
        // Before the train leaves: median of real past runs at this halt.
        const s = history[h.seq];
        // Trains often arrive early where the timetable has padding, so keep an early median (it can still not leave early).
        expArr = h.schedArr + s.median;
        arrStatus = "history";
        range = { low: h.schedArr + s.p25, high: h.schedArr + s.p75, samples: s.samples };
      } else {
        const prev = ordered[i - 1];
        const schedRun = h.schedArr - (prev.schedDep ?? h.schedArr);
        const st = stretch[prev.seq];
        const run = st && st.samples >= minStretch ? st.medianRun : Math.floor(schedRun * (1 - slack));
        // A train may arrive early where the timetable is padded, but no earlier than it usually does on real runs.
        const hs = history[h.seq];
        const floor = hs && hs.samples >= minHalt ? h.schedArr + Math.min(0, hs.median) : h.schedArr;
        expArr = Math.max(floor, (prevDep ?? prev.schedDep ?? h.schedArr) + run);
        arrStatus = "expected";
      }
    }

    let expDep: number | null = null;
    let depStatus: HaltResult["depStatus"] = null;
    if (h.schedDep !== null) {
      if (depReport) {
        expDep = depReport.at;
        depStatus = statusOf(depReport);
      } else if (expArr === null) {
        // Origin: leaves on time unless the incoming train (rake link) is late.
        const ready = opts.originReadyAt?.at ?? h.schedDep;
        expDep = Math.max(h.schedDep, ready);
        depStatus = "expected";
      } else {
        expDep = Math.max(h.schedDep, expArr + h.minDwell);
        depStatus = arrStatus === "history" ? "history" : "expected";
      }
      prevDep = expDep;
    }

    out.push({
      seq: h.seq,
      code: h.code,
      name: h.name,
      platform: h.platform,
      schedArr: h.schedArr,
      schedDep: h.schedDep,
      expArr,
      expDep,
      arrDelay: expArr !== null && h.schedArr !== null ? expArr - h.schedArr : null,
      depDelay: expDep !== null && h.schedDep !== null ? expDep - h.schedDep : null,
      arrStatus,
      depStatus,
      arrReport,
      depReport,
      range,
    });
  }
  return out;
}

const reasonFor = (r: Report | undefined, fallbackExpected: string, minutes: number): Pick<Part, "kind" | "reason" | "reportedBy"> => {
  if (!r) return { kind: "expected", reason: fallbackExpected };
  if (r.source === "live_feed") return { kind: "feed", reason: "Time from the live feed", reportedBy: "live_feed" };
  if (minutes <= 0) return { kind: "reported", reason: "Time recovered", reportedBy: "station_master" };
  return { kind: "reported", reason: r.reason || "Late running from earlier stations", reportedBy: "station_master" };
};

// Split the delay at one halt into parts that add up exactly.
// Between two real reports the net change is one part, credited to the later report
// (we never invent a split we did not observe). After the last report, parts are expected.
// which = "arr" explains the arrival delay at that halt, "dep" its departure delay.
type Point = { name: string; at: "arr" | "dep"; delay: number; report?: Report };

export function breakdown(results: HaltResult[], seq: number, which: "arr" | "dep" = "arr", originReason?: string): Part[] {
  const k = results.findIndex((r) => r.seq === seq);
  if (k < 0) return [];
  const points: Point[] = [];
  for (let i = 0; i <= k; i++) {
    const h = results[i];
    if (i > 0 && h.arrDelay !== null) points.push({ name: h.name, at: "arr", delay: h.arrDelay, report: h.arrReport });
    if ((i < k || which === "dep") && h.depDelay !== null) points.push({ name: h.name, at: "dep", delay: h.depDelay, report: h.depReport });
  }
  if (points.length === 0) return [];
  const parts: Part[] = [];
  const first = points[0];
  const firstBase = reasonFor(first.report, originReason ?? "Expected on time", first.delay);
  parts.push({ label: `Left ${first.name}`, minutes: first.delay, ...firstBase, reason: !first.report && originReason ? originReason : firstBase.reason });
  const lastReported = points.reduce((idx, p, i) => (p.report ? i : idx), 0);
  let anchor = 0;
  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    if (i <= lastReported) {
      if (!p.report) {
        // An estimated arrival right before a real departure at the same station:
        // keep the run there as an estimate so the dwell carries the reported reason.
        const next = points[i + 1];
        if (next?.report && next.name === p.name && p.at === "arr") {
          const a = points[anchor];
          const d = p.delay - a.delay;
          parts.push({ label: `${a.name} to ${p.name}`, minutes: d, kind: "expected", reason: d < 0 ? "Expected recovery (real running times)" : "Expected time lost (real running times)" });
          anchor = i;
        }
        continue; // otherwise folded into the next real report
      }
      const a = points[anchor];
      const d = p.delay - a.delay;
      const label = a.name === p.name ? `At ${p.name}` : `${a.name} to ${p.name}`;
      parts.push({ label, minutes: d, ...reasonFor(p.report, "", d) });
      anchor = i;
    } else {
      const prev = points[i - 1];
      const d = p.delay - prev.delay;
      const label = prev.name === p.name ? `At ${p.name}` : `${prev.name} to ${p.name}`;
      const exp = prev.name === p.name
        ? d < 0 ? "Halt shortened to catch up" : "Expected extra time at halt"
        : d < 0 ? "Expected recovery (real running times)" : "Expected time lost (real running times)";
      parts.push({ label, minutes: d, kind: "expected", reason: exp });
    }
  }
  // Drop zero parts; merge a run of expected parts into one "A to B" line.
  const merged: (Part & { from: string; to: string })[] = [];
  for (const p of parts) {
    if (p.minutes === 0) continue;
    const span = p.label.startsWith("At ") ? [p.label.slice(3), p.label.slice(3)] : p.label.replace(/^Left /, "").split(" to ");
    const last = merged[merged.length - 1];
    if (last && p.kind === "expected" && last.kind === "expected" && last.to === span[0]) {
      last.minutes += p.minutes;
      last.to = span[span.length - 1];
      last.label = `${last.from} to ${last.to}`;
      last.reason = last.minutes < 0 ? "Expected recovery (real running times)" : "Expected time lost (real running times)";
    } else merged.push({ ...p, from: span[0], to: span[span.length - 1] });
  }
  return merged.filter((p) => p.minutes !== 0).map(({ from: _f, to: _t, ...p }) => p);
}

// Rake link: when can the next train leave its origin, given this run's expected arrival there?
export function rakeReady(arrivalAtTerminal: number | null, minTurnaround: number, offsetDays = 0): number | null {
  if (arrivalAtTerminal === null) return null;
  return arrivalAtTerminal + minTurnaround - offsetDays * 1440;
}

export const fmt = (m: number | null): string => {
  if (m === null) return "-";
  const v = ((Math.round(m) % 1440) + 1440) % 1440;
  return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`;
};

export const toMinutes = (hhmm: string, day = 1): number => {
  const [h, m] = hhmm.split(":").map(Number);
  return (day - 1) * 1440 + h * 60 + m;
};
