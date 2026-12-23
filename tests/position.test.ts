import { describe, expect, it } from "vitest";
import type { HaltResult } from "../lib/cascade";
import { trainPosition } from "../lib/position";

const h = (seq: number, arr: number | null, dep: number | null, arrStatus: any = "expected", depStatus: any = "expected"): HaltResult =>
  ({ seq, code: `S${seq}`, name: `S${seq}`, schedArr: arr, schedDep: dep, expArr: arr, expDep: dep, arrDelay: arr === null ? null : 0, depDelay: dep === null ? null : 0, arrStatus: arr === null ? null : arrStatus, depStatus: dep === null ? null : depStatus } as HaltResult);

const route = () => [h(1, null, 600), h(2, 660, 665), h(3, 720, 725), h(4, 800, null)];

describe("trainPosition", () => {
  it("is not started before the first departure", () => {
    expect(trainPosition(route(), 590).state).toBe("not_started");
  });
  it("moves between halts on the clock", () => {
    const p = trainPosition(route(), 630);
    expect(p).toMatchObject({ state: "moving", at: 0, next: 1, minsToNext: 30 });
  });
  it("is about to reach within 5 minutes", () => {
    expect(trainPosition(route(), 657)).toMatchObject({ state: "about_to_reach", next: 1, minsToNext: 3 });
  });
  it("is at a halt between arrival and departure", () => {
    expect(trainPosition(route(), 662)).toMatchObject({ state: "at", at: 1 });
  });
  it("never goes behind the last real report", () => {
    const r = route(); r[2] = { ...r[2], arrStatus: "reported", depStatus: "reported" };
    expect(trainPosition(r, 640)).toMatchObject({ state: "moving", at: 2, next: 3 });
  });
  it("uses the last real event in a replay", () => {
    const r = route(); r[1] = { ...r[1], arrStatus: "reported" };
    expect(trainPosition(r, null)).toMatchObject({ state: "at", at: 1, estimated: false });
  });
  it("has arrived after the last arrival", () => {
    expect(trainPosition(route(), 900).state).toBe("arrived");
  });
});

import { likelyFactors } from "../lib/factors";
describe("likelyFactors", () => {
  it("names usual losses, timetable slack and fog, never more than 4", () => {
    const r = route();
    r[1] = { ...r[1], arrDelay: 6, depDelay: 6 }; r[2] = { ...r[2], arrDelay: 12, depDelay: 12 }; r[3] = { ...r[3], arrDelay: -3 };
    const f = likelyFactors({
      results: r, whySeq: 4, runs: 28,
      history: { 2: { median: 6, p25: 0, p75: 10, samples: 28 }, 3: { median: 7, p25: 0, p75: 10, samples: 28 }, 4: { median: -10, p25: 0, p75: 0, samples: 28 } },
      stretch: { 3: { medianRun: 60, samples: 28 } },
      weather: { 2: { code: 45, visibility: 200, hour: "11:00" } },
    });
    const text = f.map((x) => x.text).join(" | ");
    expect(text).toContain("Fog near S2 around 11:00");
    expect(text).toContain("S1 to S2: this train usually loses about 6 min");
    expect(text).toContain("up to 15 min of delay can be made up");
    expect(f.length).toBeLessThanOrEqual(4);
  });
});

import { partEvidence } from "../lib/factors";
describe("partEvidence", () => {
  const res = [
    { seq: 1, name: "A" }, { seq: 2, name: "B" }, { seq: 3, name: "C" },
  ] as any;
  const hist = { 2: { median: 4, p25: 0, p75: 8, samples: 20 }, 3: { median: 21, p25: 10, p75: 30, samples: 20 } } as any;
  it("says a stretch loss is normal when it matches past runs", () => {
    expect(partEvidence("B to C", 19, res, hist)).toBe("Likely: a usually slow stretch (about 17 min on most days)");
  });
  it("says when a stretch is worse than usual", () => {
    expect(partEvidence("A to B", 12, res, hist)).toBe("Likely: a usually slow stretch, plus 8 min held at signals or for another train");
  });
  it("describes a long stop", () => {
    expect(partEvidence("At B", 14, res, hist)).toBe("Likely: a longer halt than scheduled (14 min extra)");
  });
  it("gives the usual cause when nothing else explains a step", () => {
    expect(partEvidence("A to B", 5, res, {})).toBe("Likely: held at signals or for another train");
  });
  it("names fog at the station when the weather shows it", () => {
    expect(partEvidence("A to B", 9, res, hist, { weather: { 2: { code: 45, visibility: 200, hour: "06:00" } } })).toBe("Likely: fog near B");
  });
  it("names the late incoming train for a late start", () => {
    expect(partEvidence("Left A", 20, res, hist, { originReason: "Incoming train 12015 reached A late" })).toBe("Likely: incoming train 12015 reached A late");
  });
  it("credits spare timetable minutes when time is made up", () => {
    const r2 = [{ seq: 1, name: "A", schedDep: 600 }, { seq: 2, name: "B", schedArr: 660 }] as any;
    expect(partEvidence("A to B", -8, r2, {}, { stretch: { 1: { medianRun: 50, samples: 20 } } })).toBe("Made up time: the timetable has spare minutes here");
  });
});
describe("partEvidence at an early arrival", () => {
  it("explains waiting for the departure time", () => {
    const res = [{ seq: 1, name: "A" }, { seq: 2, name: "B", arrDelay: -8 }] as any;
    expect(partEvidence("At B", 14, res, {})).toBe("Arrived early, then left 6 min late");
  });
});

describe("live reasons", () => {
  it("never says the cause is unknown for a lost-time step", () => {
    const res: any[] = [
      { seq: 1, code: "A", name: "A", schedArr: null, schedDep: 600, arrDelay: null, depDelay: 0 },
      { seq: 2, code: "B", name: "B", schedArr: 660, schedDep: 662, arrDelay: 9, depDelay: 9 },
    ];
    for (const label of ["Left A", "At B", "A to B", "Somewhere"]) {
      const t = partEvidence(label, 9, res, {});
      expect(t).not.toMatch(/not known|no reason|unknown/i);
      expect(t.startsWith("Likely") || t.startsWith("Arrived")).toBe(true);
    }
  });
  it("says the weather was clear when it rules weather out", () => {
    const res: any[] = [
      { seq: 1, code: "A", name: "A", schedArr: null, schedDep: 600, arrDelay: null, depDelay: 0 },
      { seq: 2, code: "B", name: "B", schedArr: 660, schedDep: 662, arrDelay: 9, depDelay: 9 },
    ];
    expect(partEvidence("A to B", 9, res, {}, { weather: { 2: { code: 0, visibility: 20000 } as any } })).toBe("Likely: held at signals or for another train (weather was clear)");
  });
});
