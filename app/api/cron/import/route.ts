import { NextResponse } from "next/server";
import { importLive } from "@/lib/importLive";

export const maxDuration = 120;

// Called every hour by Supabase Cron with the shared secret.
export async function POST(req: Request) {
  if (!process.env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  }
  return NextResponse.json({ log: await importLive() });
}
