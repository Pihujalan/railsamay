import type { HaltResult } from "./cascade";

// Checks on a station master's entry before it is saved. Errors block the save;
// warnings need an explicit "save anyway".
export type Check = { errors: string[]; warnings: string[]; needsReason: boolean; lostMinutes: number };

const MAX_KMPH = 160; // fastest Indian passenger trains run at about 160 km/h

export function checkReport(opts: {
  results: HaltResult[];
  seq: number;
  kind: "arr" | "dep";
  at: number;
  nowMin: number | null; // null on a replay (no real clock)
  kmBySeq: Record<number, number | null>;
}): Check {
  const { results, seq, kind, at, nowMin, kmBySeq } = opts;
  const errors: string[] = [];
  const warnings: string[] = [];
  const i = results.findIndex((r) => r.seq === seq);
  const h = results[i];
  if (!h) return { errors: ["Unknown halt"], warnings, needsReason: false, lostMinutes: 0 };
  if (kind === "arr" && h.schedArr === null) errors.push(`${h.name} is the first station, so there is no arrival to report.`);
  if (kind === "dep" && h.schedDep === null) errors.push(`${h.name} is the last station, so there is no departure to report.`);

  if (nowMin !== null && at > nowMin + 5) errors.push("That time is in the future. Report a time once it has happened.");

  if (kind === "dep" && h.arrReport && at < h.arrReport.at) errors.push("Departure can't be before the arrival already reported here.");
  if (kind === "arr" && h.depReport && at > h.depReport.at) errors.push("Arrival can't be after the departure already reported here.");

  // The last real report before this halt.
  for (let j = i - (kind === "arr" ? 1 : 0); j >= 0; j--) {
    const r = results[j];
    const prevRep = (j === i ? r.arrReport : r.depReport ?? r.arrReport);
    if (!prevRep) continue;
    if (at < prevRep.at) errors.push(`That is earlier than the time already reported at ${r.name}.`);
    const km = (kmBySeq[seq] ?? 0) - (kmBySeq[r.seq] ?? 0);
    const mins = at - prevRep.at;
    if (km > 0 && mins > 0 && (km / mins) * 60 > MAX_KMPH) {
      errors.push(`That would mean ${Math.round((km / mins) * 60)} km/h since ${r.name}, faster than any train on this line.`);
    }
    break;
  }
  // A later halt already has a report: allowed (reports can arrive out of order) but flagged.
  if (results.slice(i + 1).some((r) => r.arrReport?.source === "station_master" || r.depReport?.source === "station_master")) {
    warnings.push("A later station has already reported this train. Check this is the right train.");
  }
  const existing = kind === "arr" ? h.arrReport : h.depReport;
  if (existing?.source === "station_master") warnings.push("A time is already reported here. Saving makes this a correction; the old one stays in the audit log.");
  if (existing?.source === "live_feed" && Math.abs(existing.at - at) > 15) {
    warnings.push(`The live feed says ${Math.abs(existing.at - at)} min ${existing.at > at ? "later" : "earlier"}. Your entry will be used.`);
  }
  const sched = kind === "arr" ? h.schedArr : h.schedDep;
  if (sched !== null && at - sched > 360) warnings.push("That is more than 6 hours late. Check the time.");

  const expected = kind === "arr" ? h.expArr : h.expDep;
  const lostMinutes = expected !== null ? at - expected : 0;
  return { errors, warnings, needsReason: lostMinutes > 5, lostMinutes };
}
