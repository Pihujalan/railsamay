import { NextResponse } from "next/server";
import { push } from "@/lib/alerts";
import { currentUser } from "@/lib/supabase/server";

// Sends a test alert to the signed-in user's own devices only.
export async function POST() {
  const { user } = await currentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) return NextResponse.json({ error: "Phone alerts are not set up on the server yet." }, { status: 503 });
  const delivered = await push(user.id, "RailSamay test alert", "Phone alerts work on this device.", "/alerts");
  return NextResponse.json({ ok: delivered > 0, delivered });
}
