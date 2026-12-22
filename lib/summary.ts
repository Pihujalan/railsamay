import { fmt, type HaltResult } from "./cascade";
import { trainPosition } from "./position";

// One line for a run: where it is and how late, for lists and the home page.
export type RunSummary = { where: string; delay: number | null; live: boolean; state: string };

const real = (s: string | null) => s === "reported" || s === "feed";

export function summarize(results: HaltResult[], nowMin: number | null, status?: string): RunSummary {
  if (status === "cancelled") return { where: "Cancelled", delay: null, live: true, state: "cancelled" };
  const pos = trainPosition(results, nowMin);
  const anyReal = results.some((r) => real(r.arrStatus) || real(r.depStatus));
  const at = results[pos.at], next = pos.next !== null ? results[pos.next] : null;
  // Delay the passenger cares about: at the next halt if moving, else where it is.
  const ref = next ?? at;
  const delay = pos.state === "not_started" ? results[0].depDelay : (ref === results[0] ? ref.depDelay : ref.arrDelay);
  const where =
    pos.state === "not_started" ? `Not started · leaves ${results[0].name} ${fmt(results[0].expDep)}`
    : pos.state === "arrived" ? `Arrived at ${at.name}`
    : pos.state === "at" ? `At ${at.name}`
    : pos.state === "about_to_reach" ? `About to reach ${next!.name}`
    : `Moving towards ${next!.name}`;
  return { where, delay, live: anyReal && !pos.estimated, state: pos.state };
}

export const delayText = (d: number | null) => (d === null ? "" : d > 0 ? `${d} min late` : d < 0 ? `${-d} min early` : "On time");
