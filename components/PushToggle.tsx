"use client";
import { useState } from "react";

const toKey = (b64: string) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};

export default function PushToggle({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<string | null>(null);
  if (!publicKey) return <p className="text-sm text-slate-500">Phone push is not set up on this site yet; alerts still appear in the bell.</p>;
  async function enable() {
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return setState("This browser does not support push alerts.");
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState("Alerts are blocked in this browser's settings.");
      const reg = await navigator.serviceWorker.register("/sw.js");
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(publicKey) });
      const res = await fetch("/api/push/subscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(sub) });
      setState(res.ok ? "Phone alerts are on for this device." : "Could not save this device.");
    } catch (e) {
      setState(`Could not turn on alerts: ${(e as Error).message}`);
    }
  }
  return (
    <div className="space-y-1">
      <button className="btn-primary" onClick={enable}>Turn on phone alerts</button>
      {state && <p className="text-sm text-slate-600">{state}</p>}
    </div>
  );
}
