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
    expect(partEvidence("B to C", 19, res, hist)).toBe("Normal for this stretch: it usually loses about 17 min here");
  });
  it("says when a stretch is worse than usual", () => {
    expect(partEvidence("A to B", 12, res, hist)).toBe("8 min worse than usual: it usually loses about 4 min here");
  });
  it("describes a long stop", () => {
    expect(partEvidence("At B", 14, res, hist)).toBe("Stopped about 14 min longer than the timetable allows");
  });
  it("stays quiet without enough history", () => {
    expect(partEvidence("A to B", 5, res, {})).toBeNull();
  });
});
describe("partEvidence at an early arrival", () => {
  it("explains waiting for the departure time", () => {
    const res = [{ seq: 1, name: "A" }, { seq: 2, name: "B", arrDelay: -8 }] as any;
    expect(partEvidence("At B", 14, res, {})).toBe("Arrived 8 min early and waited for its departure time, then left 6 min late");
  });
});
