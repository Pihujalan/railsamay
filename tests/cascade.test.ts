import { describe, expect, it } from "vitest";
import { breakdown, computeRun, fmt, toMinutes, type Halt, type Report } from "../lib/cascade";

// Real current 12015 Ajmer Shatabdi halts (checked Dec 22, 2026).
const raw: [string, string, string | null, string | null][] = [
  ["NDLS", "New Delhi", null, "06:10"],
  ["DEC", "Delhi Cantt", "06:38", "06:40"],
  ["GGN", "Gurgaon", "06:56", "06:58"],
  ["RE", "Rewari", "07:45", "07:47"],
  ["AWR", "Alwar", "08:32", "08:35"],
  ["BKI", "Bandikui Jn", "09:19", "09:21"],
  ["GADJ", "Gandhinagar Jaipur", "10:16", "10:19"],
  ["JP", "Jaipur", "10:35", "10:45"],
  ["KSG", "Kishangarh", "12:03", "12:05"],
  ["AII", "Ajmer Jn", "12:50", "13:00"],
  ["DOZ", "Daurai", "13:35", null],
];
const halts: Halt[] = raw.map(([code, name, a, d], i) => ({
  seq: i + 1,
  code,
  name,
  schedArr: a ? toMinutes(a) : null,
  schedDep: d ? toMinutes(d) : null,
  minDwell: 2,
}));
const by = (code: string) => halts.find((h) => h.code === code)!.seq;

const delhi: Report = { seq: by("NDLS"), kind: "dep", at: toMinutes("06:35"), source: "station_master", reason: "Fog", enteredAt: "2026-12-22T01:05:00Z" };
const alwar: Report = { seq: by("AWR"), kind: "arr", at: toMinutes("09:10"), source: "station_master", reason: "Signal failure", enteredAt: "2026-12-22T03:40:00Z" };

describe("cascade on the worked example", () => {
  const res = computeRun(halts, [delhi, alwar]);
  const at = (code: string) => res.find((r) => r.code === code)!;

  it("matches the numbers in the plan", () => {
    expect(fmt(at("JP").expArr)).toBe("11:04");
    expect(at("JP").arrDelay).toBe(29);
    expect(at("JP").depDelay).toBe(21);
    expect(fmt(at("KSG").expArr)).toBe("12:20");
    expect(at("AII").arrDelay).toBe(14);
    expect(at("DOZ").arrDelay).toBe(4);
  });

  it("breakdown at Jaipur adds up to +29 with the right reasons", () => {
    const parts = breakdown(res, by("JP"), "arr");
    expect(parts.reduce((s, p) => s + p.minutes, 0)).toBe(29);
    expect(parts[0]).toMatchObject({ label: "Left New Delhi", minutes: 25, reason: "Fog" });
    expect(parts.find((p) => p.reason === "Signal failure")?.minutes).toBe(13);
    expect(parts.at(-1)).toMatchObject({ kind: "expected", minutes: -9 });
  });

  it("breakdown at Ajmer adds up to +14", () => {
    const parts = breakdown(res, by("AII"), "arr");
    expect(parts.reduce((s, p) => s + p.minutes, 0)).toBe(14);
  });

  it("never departs before the scheduled time", () => {
    for (const r of res) if (r.expDep !== null && r.schedDep !== null) expect(r.expDep).toBeGreaterThanOrEqual(r.schedDep);
  });
});

describe("sources and edge cases", () => {
  it("station master beats the live feed at the same halt", () => {
    const feed: Report = { seq: by("AWR"), kind: "arr", at: toMinutes("09:30"), source: "live_feed", enteredAt: "2026-12-22T04:00:00Z" };
    const res = computeRun(halts, [delhi, alwar, feed]);
    expect(res.find((r) => r.code === "AWR")!.arrDelay).toBe(38);
  });

  it("latest station master correction wins", () => {
    const fix: Report = { ...alwar, at: toMinutes("09:00"), enteredAt: "2026-12-22T03:50:00Z" };
    const res = computeRun(halts, [delhi, alwar, fix]);
    expect(res.find((r) => r.code === "AWR")!.arrDelay).toBe(28);
  });

  it("feed-only delay says the cause was not reported", () => {
    const feed: Report = { seq: by("RE"), kind: "dep", at: toMinutes("08:20"), source: "live_feed" };
    const res = computeRun(halts, [feed]);
    const parts = breakdown(res, by("RE"), "dep");
    expect(parts.some((p) => p.reason.startsWith("Cause not reported"))).toBe(true);
    expect(parts.reduce((s, p) => s + p.minutes, 0)).toBe(33);
  });

  it("out-of-order report: a later halt drives everything after it", () => {
    const jp: Report = { seq: by("JP"), kind: "arr", at: toMinutes("11:00"), source: "station_master", reason: "Crossing" };
    const res = computeRun(halts, [jp]);
    expect(res.find((r) => r.code === "AWR")!.arrStatus).toBe("expected");
    expect(res.find((r) => r.code === "JP")!.arrDelay).toBe(25);
  });

  it("uses real history before any report exists", () => {
    const res = computeRun(halts, [], {}, { [by("JP")]: { median: 12, p25: 6, p75: 21, samples: 27 } });
    const jp = res.find((r) => r.code === "JP")!;
    expect(jp.arrStatus).toBe("history");
    expect(jp.arrDelay).toBe(12);
    expect(jp.range).toEqual({ low: toMinutes("10:41"), high: toMinutes("10:56"), samples: 27 });
  });

  it("uses a real stretch running time when there is enough history", () => {
    const res = computeRun(halts, [delhi], { [by("NDLS")]: { medianRun: 35, samples: 20 } });
    expect(res.find((r) => r.code === "DEC")!.expArr).toBe(toMinutes("07:10"));
  });

  it("handles day 2 (overnight train)", () => {
    const night: Halt[] = [
      { seq: 1, code: "DHD", name: "Dahod", schedArr: toMinutes("22:47"), schedDep: toMinutes("22:49"), minDwell: 2 },
      { seq: 2, code: "BRC", name: "Vadodara Jn", schedArr: toMinutes("00:56", 2), schedDep: toMinutes("01:06", 2), minDwell: 2 },
    ];
    const late: Report = { seq: 1, kind: "dep", at: toMinutes("23:40"), source: "station_master", reason: "Loco or technical fault" };
    const res = computeRun(night, [late]);
    expect(res[1].arrDelay).toBeGreaterThan(0);
    expect(fmt(res[1].expArr)).toMatch(/^0[12]:/);
  });

  it("rake link delays the next train's departure", () => {
    const res = computeRun(halts.slice(0, 2), [], {}, {}, { originReadyAt: { at: toMinutes("06:40"), reason: "Incoming train late" } });
    expect(res[0].depDelay).toBe(30);
    expect(breakdown(res, 1, "dep", "Incoming train late")[0].reason).toBe("Incoming train late");
  });
});

import { backtest } from "../lib/stats";
describe("backtest", () => {
  it("builds on earlier runs, tests on later runs, reports % within 10 min", () => {
    const halts = [
      { seq: 1, code: "A", schedArr: null, schedDep: 0, dayOffset: 0, km: 0 },
      { seq: 2, code: "B", schedArr: 60, schedDep: 62, dayOffset: 0, km: 80 },
      { seq: 3, code: "C", schedArr: 120, schedDep: null, dayOffset: 0, km: 160 },
    ] as any;
    const runs = Array.from({ length: 9 }, (_, i) => ({
      runDate: `2026-12-0${i + 1}`,
      byseq: { 1: { arr: null, dep: 0 }, 2: { arr: 10 + i, dep: 10 + i }, 3: { arr: 8 + i, dep: null } },
    }));
    const [cf, wl] = backtest(halts, runs);
    expect(wl.train_runs).toBe(6);
    expect(wl.runs).toBe(3);
    expect(cf.method).toBe("carry_forward");
    expect(wl.within_10).toBe(100);
    expect(wl.mae).not.toBeNull();
  });
});

import { syntheticRun } from "../lib/synthetic";
describe("synthetic runs", () => {
  it("are deterministic, never leave early, and look like a train", () => {
    const a = syntheticRun("12015", "2026-12-10", halts), b = syntheticRun("12015", "2026-12-10", halts);
    expect(a).toEqual(b);
    for (const h of halts) {
      const x = a.byseq[h.seq];
      if (x?.dep != null) expect(x.dep).toBeGreaterThanOrEqual(0);
      if (x?.arr != null) expect(x.arr).toBeGreaterThanOrEqual(-4);
      if (x?.arr != null) expect(x.arr).toBeLessThan(180);
    }
    expect(Object.keys(a.byseq).length).toBe(halts.length);
  });
});

describe("a reported departure after an estimated arrival", () => {
  const live: Report[] = [
    { seq: by("GADJ"), kind: "arr", at: toMinutes("10:32"), source: "live_feed", enteredAt: "2026-12-22T05:00:00Z" },
    { seq: by("JP"), kind: "dep", at: toMinutes("11:15"), source: "station_master", reason: "Platform not free", enteredAt: "2026-12-22T05:50:00Z" },
  ];
  const res = computeRun(halts, live);

  it("puts the reported reason on the halt, not on the stretch before it", () => {
    const parts = breakdown(res, by("KSG"), "arr");
    const atJaipur = parts.find((p) => p.label === "At Jaipur");
    expect(atJaipur?.reason).toBe("Platform not free");
    expect(atJaipur!.minutes).toBe(16);
    const before = parts.find((p) => p.label === "Gandhinagar Jaipur to Jaipur");
    expect(before?.kind).toBe("expected");
    const ksg = res.find((r) => r.code === "KSG")!;
    expect(parts.reduce((s, p) => s + p.minutes, 0)).toBe(ksg.arrDelay);
  });
});

import { inShort } from "../lib/inshort";
describe("inShort", () => {
  it("names the reported cause and the total", () => {
    const res = computeRun(halts, [delhi, alwar]);
    const s = inShort(res, by("JP"), {})!;
    expect(s.startsWith("29 min late at Jaipur.")).toBe(true);
    expect(s).toContain("staff reported fog");
    expect(s).toContain("staff reported signal failure");
  });
});
