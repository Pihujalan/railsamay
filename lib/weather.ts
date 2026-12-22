import "server-only";
import type { HaltResult } from "./cascade";
import type { Weather } from "./factors";

// Hourly weather at each halt around the train's expected time, from Open-Meteo (free, no key).
// One request for all halts; cached for 30 minutes. Fails quietly: weather is only a likely factor.
export async function weatherAlong(results: HaltResult[], coords: Record<number, { lat: number; lng: number }>, runDate: string): Promise<Record<number, Weather>> {
  const pts = results.filter((r) => coords[r.seq]).slice(0, 20);
  if (!pts.length) return {};
  const start = runDate;
  const end = new Date(Date.parse(runDate + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
  const ageDays = (Date.now() - Date.parse(runDate + "T00:00:00+05:30")) / 86400000;
  if (ageDays > 90 || ageDays < -2) return {};
  const q = new URLSearchParams({
    latitude: pts.map((r) => coords[r.seq].lat).join(","),
    longitude: pts.map((r) => coords[r.seq].lng).join(","),
    hourly: "weather_code,visibility",
    timezone: "Asia/Kolkata",
    start_date: start,
    end_date: end,
  });
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`, { next: { revalidate: 1800 }, signal: AbortSignal.timeout(2500) });
    if (!res.ok) return {};
    const body = await res.json();
    const list = Array.isArray(body) ? body : [body];
    const out: Record<number, Weather> = {};
    pts.forEach((r, i) => {
      const h = list[i]?.hourly;
      const m = r.expArr ?? r.expDep;
      if (!h || m === null) return;
      const idx = Math.floor(m / 60); // hours since 00:00 IST on the run date (day 2 adds 24)
      if (idx < 0 || idx >= h.time.length) return;
      out[r.seq] = { code: h.weather_code[idx], visibility: h.visibility?.[idx] ?? null, hour: String(h.time[idx]).slice(11, 16) };
    });
    return out;
  } catch {
    return {};
  }
}
