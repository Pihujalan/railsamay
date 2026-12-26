import { cardSvg } from "@/lib/card";
import { loadRun, nowMinutes, todayIST } from "@/lib/run";
import { summarize } from "@/lib/summary";
import { adminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

// GET /api/card: an SVG of the most interesting real run right now (same pick as the home page).
// Reads only what RailSamay already stored, so it never calls the RailRadar API.
export async function GET() {
  const checkedAt = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(11, 16) + " IST";
  let svg: string;
  try {
    const db = adminClient();
    const today = todayIST();
    // Newest stored runs first, so the card still shows the last real run after the monthly API cap stops new updates.
    const { data: runs } = await db.from("train_runs").select("id, train, run_date, status, trains(name)").eq("kind", "live").lte("run_date", today).order("run_date", { ascending: false }).limit(6);
    const rows = await Promise.all((runs ?? []).map(async (r: any) => {
      const b = await loadRun(db, r.id);
      if (!b) return null;
      const s = summarize(b.results, nowMinutes(r.run_date), r.status);
      const score = (s.realStops > 0 ? 1000 : 0) + Date.parse(r.run_date) / 86400000 * 100 + (["moving", "at", "about_to_reach"].includes(s.state) ? 50 : 0) + s.realStops;
      return { r, b, s, score };
    }));
    const best = rows.filter((x): x is NonNullable<typeof x> => Boolean(x) && x!.s.realStops > 0).sort((a, b) => b.score - a.score)[0];
    if (!best) throw new Error("no real run");
    const real = (x: string | null) => x === "feed" || x === "reported";
    svg = cardSvg({
      live: best.r.run_date === today,
      runDate: best.r.run_date,
      today,
      train: best.r.train,
      name: best.r.trains?.name ?? "",
      delay: best.s.delay,
      where: best.s.where,
      stations: best.b.results.map((h) => ({ name: h.name, passed: real(h.arrStatus) || real(h.depStatus) })),
      checkedAt,
    });
  } catch {
    svg = cardSvg({ live: false, train: "RailSamay", name: "live train delays", delay: null, where: "No real run to show right now. Open the app to see today's trains.", stations: [], checkedAt });
  }
  return new Response(svg, {
    headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "public, max-age=0, s-maxage=600, stale-while-revalidate=600" },
  });
}
