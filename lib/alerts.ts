import "server-only";
import * as webpush from "web-push";
import { fmt } from "./cascade";
import { loadRun, nowMinutes } from "./run";
import { adminClient } from "./supabase/admin";

// After any new real time lands on a run, recompute it and alert saved trips that changed.
// Runs on the server with the elevated client, only after the caller's write was authorised.
export async function fanOut(runId: string) {
  const db = adminClient();
  const bundle = await loadRun(db, runId);
  if (!bundle) return { sent: 0 };
  const { data: trips } = await db.from("saved_trips").select("*").eq("run_id", runId);
  let sent = 0;
  const latestReason = [...bundle.reports].reverse().find((r) => r.source === "station_master" && r.reason);
  for (const t of trips ?? []) {
    const idx = bundle.results.findIndex((r) => r.seq === t.dest_seq);
    const dest = bundle.results[idx];
    if (!dest || dest.expArr === null || dest.schedArr === null) continue;
    // Stop alerting once the train has a real arrival at this stop.
    if (dest.arrStatus === "reported" || dest.arrStatus === "feed") continue;
    const eta = dest.expArr;
    const messages: string[] = [];
    const last = t.last_alerted_eta as number | null;
    const since = t.last_alerted_at ? (Date.now() - Date.parse(t.last_alerted_at)) / 60000 : Infinity;
    const change = last === null ? 0 : eta - last;
    // Live runs wait 10 min between small changes so passengers are not spammed; replays are demos, so no wait.
    const cooldown = (bundle.run as any).kind === "replay" ? 0 : 10;
    if (last !== null && Math.abs(change) >= 5 && (since >= cooldown || Math.abs(change) >= 15)) {
      const d = dest.arrDelay ?? 0;
      messages.push(`${dest.name} now expected at ${fmt(eta)}, ${d > 0 ? `${d} min late` : d < 0 ? `${-d} min early` : "on time"} (${Math.abs(change)} min ${change > 0 ? "later" : "earlier"} than the last alert).`);
    }
    if (latestReason && latestReason.seq <= t.dest_seq && messages.length) {
      const where = bundle.results.find((r) => r.seq === latestReason.seq)?.name;
      messages.push(`Station staff at ${where} reported: ${latestReason.reason}.`);
    }
    // Two halts away, based on the last real report.
    const lastReal = bundle.results.reduce((k, r, i) => (r.arrReport || r.depReport ? i : k), -1);
    const near = lastReal >= 0 && idx - lastReal <= 2 && idx > lastReal && !t.near_alert_sent;
    if (near) messages.push(idx - lastReal === 1 ? `${dest.name} is the next stop.` : `${dest.name} is 2 stops away.`);
    if (["cancelled", "diverted"].includes(bundle.run.status)) messages.push(`This run is ${bundle.run.status}. Check before you travel.`);
    if (!messages.length) {
      if (last === null) await db.from("saved_trips").update({ last_alerted_eta: eta }).eq("id", t.id);
      continue;
    }
    const title = `${bundle.train.number} ${bundle.train.name}`;
    const body = messages.join(" ");
    await db.from("notifications").insert({ user_id: t.user_id, trip_id: t.id, title, body });
    await db.from("saved_trips").update({ last_alerted_eta: eta, last_alerted_at: new Date().toISOString(), near_alert_sent: t.near_alert_sent || near }).eq("id", t.id);
    await push(t.user_id, title, body, `/run/${runId}?stop=${t.dest_seq}&why=${t.dest_seq}`);
    sent++;
  }
  return { sent, nowMin: nowMinutes(bundle.run.run_date) };
}

export async function push(userId: string, title: string, body: string, url: string): Promise<number> {
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return 0; // push not set up yet: the in-app bell still has the alert
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:railsamay@example.com", pub, priv);
  const db = adminClient();
  const { data: subs } = await db.from("push_subscriptions").select("*").eq("user_id", userId);
  let delivered = 0;
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ title, body, url }));
      delivered++;
    } catch (e: any) {
      if (e?.statusCode === 404 || e?.statusCode === 410) await db.from("push_subscriptions").delete().eq("id", s.id);
    }
  }
  return delivered;
}
