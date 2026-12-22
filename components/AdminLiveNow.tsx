"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { importNow } from "@/app/actions";

export default function AdminLiveNow({ lastChecks }: { lastChecks: { train: string; date: string; checked: string | null }[] }) {
  const [log, setLog] = useState<string[]>([]);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <div className="space-y-2">
      <p className="subline">The hourly job calls this too. Each running tracked train uses one RailRadar request.</p>
      <button className="btn-primary" disabled={pending} onClick={() => start(async () => { setLog(["Fetching…"]); const r = await importNow(); setLog(r.log); router.refresh(); })}>
        {pending ? "Fetching live times…" : "Fetch live times now"}
      </button>
      {log.length > 0 && <pre className="whitespace-pre-wrap rounded bg-slate-50 p-2 text-xs">{log.join("\n")}</pre>}
      <ul className="text-sm">
        {lastChecks.map((c) => <li key={c.train + c.date}>{c.train} · {c.date}: {c.checked ? `live feed last checked ${new Date(c.checked).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour12: false })} IST` : "live feed never checked"}</li>)}
      </ul>
    </div>
  );
}
