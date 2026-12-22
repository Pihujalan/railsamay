"use client";
import { useEffect, useState } from "react";

const toKey = (b64: string) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};

export default function PushToggle({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<string | null>(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);

  // Show whether this device already gets phone alerts.
  useEffect(() => {
    if (!publicKey || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.getRegistration("/sw.js").then(async (reg) => setOn(Boolean(await reg?.pushManager.getSubscription()))).catch(() => {});
  }, [publicKey]);

  if (!publicKey) return <p className="text-sm text-slate-500">Alerts appear in the bell at the top and in the list here.</p>;

  async function enable() {
    setBusy(true);
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return setState("This browser does not support phone alerts. On an iPhone, add RailSamay to the Home Screen first (Share, then Add to Home Screen) and open it from there.");
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState("Alerts are blocked in this browser's settings.");
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(publicKey) }));
      const res = await fetch("/api/push/subscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(sub) });
      setOn(res.ok);
      setState(res.ok ? "Phone alerts are on for this device." : "Could not save this device.");
    } catch (e) {
      setState(`Could not turn on alerts: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }
  async function test() {
    setBusy(true);
    const res = await fetch("/api/push/test", { method: "POST" });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    setState(data.ok ? "Test alert sent. It should appear on this device in a few seconds." : data.error ?? "No device got the test. Turn phone alerts on again.");
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {!on && <button className="btn-primary" onClick={enable} disabled={busy}>Turn on phone alerts</button>}
        {on && <span className="status ok">Phone alerts on for this device</span>}
        {on && <button className="btn-ghost" onClick={test} disabled={busy}>Send a test alert</button>}
      </div>
      {state && <p className="text-sm text-slate-600" role="status">{state}</p>}
    </div>
  );
}
