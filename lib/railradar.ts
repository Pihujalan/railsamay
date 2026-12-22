import "server-only";
import { adminClient } from "./supabase/admin";

// RailRadar API (railradar.in). Free plan: 500 requests a month, 30 a minute, errors count too.
// Every call goes through the monthly cap first, so the free quota can never be exceeded.
const API = "https://api.railradar.in/v1";

export class QuotaReached extends Error {}

// Free plan allows 30 requests a minute, so keep at least 2.1 s between calls from one server run.
let lastCall = 0;
const pace = async () => {
  const wait = lastCall + 2100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall = Date.now();
};

export async function railradar(path: string, params: Record<string, string> = {}) {
  const key = process.env.RAILRADAR_API_KEY;
  if (!key) throw new Error("RAILRADAR_API_KEY is not set");
  const cap = Number(process.env.RAILRADAR_MONTHLY_CAP ?? 450);
  const month = new Date().toISOString().slice(0, 7);
  const { data: used, error } = await adminClient().rpc("bump_api_usage", { p_month: month, p_cap: cap });
  if (error) throw error;
  if (used === -1) throw new QuotaReached(`Monthly cap of ${cap} RailRadar requests reached`);
  await pace();
  const url = `${API}${path}?${new URLSearchParams(params)}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, cache: "no-store" });
  const body = await res.json().catch(() => null);
  if (res.status === 429) throw new QuotaReached("RailRadar says the quota or rate limit is reached");
  if (res.status === 401 || res.status === 403) throw new QuotaReached(`RailRadar refused the API key (HTTP ${res.status}); check RAILRADAR_API_KEY in Vercel`);
  if (!res.ok) return { ok: false as const, status: res.status, body };
  return { ok: true as const, status: res.status, body };
}

// "06:10", "06:10:00" -> minutes after midnight on the given day (1-based).
export const hhmm = (t: unknown, day: unknown = 1): number | null => {
  if (typeof t !== "string" || !/^\d{1,2}:\d{2}/.test(t)) return null;
  const [h, m] = t.split(":").map(Number);
  return (Number(day || 1) - 1) * 1440 + h * 60 + m;
};

export type TimetableStop = {
  code: string; name: string; lat: number | null; lng: number | null;
  arr: number | null; dep: number | null; day: number; km: number | null; platform: string | null;
};

export function parseTimetable(body: any): { name: string; returnTrain: string | null; stops: TimetableStop[] } | null {
  const data = body?.data;
  const route: any[] = data?.route ?? [];
  if (!data || route.length < 2) return null;
  const stops = route
    .filter((s) => s.isHalt !== false)
    .map((s, i, all) => {
      const station = s.station ?? {};
      return {
        code: String(station.code ?? s.stationCode),
        name: String(station.name ?? s.stationName ?? station.code),
        lat: station.latitude ?? station.lat ?? null,
        lng: station.longitude ?? station.lng ?? null,
        arr: i === 0 ? null : hhmm(s.arrival ?? s.scheduledArrival, s.arrivalDay),
        dep: i === all.length - 1 ? null : hhmm(s.departure ?? s.scheduledDeparture, s.departureDay ?? s.arrivalDay),
        day: Number(s.arrivalDay ?? s.departureDay ?? 1),
        km: s.distance != null ? Math.round(Number(s.distance)) : null,
        platform: s.platform != null ? String(s.platform) : null,
      };
    });
  return { name: String(data.train?.name ?? ""), returnTrain: data.train?.returnTrain ? String(data.train.returnTrain) : null, stops };
}

// Real observed times for one run, keyed by station code.
export type Observed = { code: string; arr?: { iso?: string; delay?: number }; dep?: { iso?: string; delay?: number } };

export function parseLive(body: any): { observed: Observed[]; exception: string | null; status: string | null } {
  const data = body?.data ?? {};
  const route: any[] = data.route ?? [];
  const observed: Observed[] = [];
  for (const s of route) {
    const code = String(s.stationCode ?? s.station?.code ?? "");
    if (!code) continue;
    if (s.provenance && s.provenance !== "observed") continue; // skip predicted times: we only store real ones
    const o: Observed = { code };
    if (s.actualArrival || s.delayArrival != null) o.arr = { iso: s.actualArrival, delay: s.delayArrival ?? undefined };
    if (s.actualDeparture || s.delayDeparture != null) o.dep = { iso: s.actualDeparture, delay: s.delayDeparture ?? undefined };
    if (o.arr || o.dep) observed.push(o);
  }
  const ex: any[] = data.exceptions ?? [];
  return {
    observed,
    exception: ex.length ? ex.map((e) => e.type ?? e.message ?? JSON.stringify(e)).join("; ") : null,
    status: data.status ?? null,
  };
}

// Trains polled live (the free plan has 500 requests a month). Same default as the hourly import.
export const liveTrainList = () => (process.env.LIVE_TRAINS ?? "12015,12016").split(",").map((x) => x.trim()).filter(Boolean);
