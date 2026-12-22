import { NextResponse } from "next/server";
import { currentUser } from "@/lib/supabase/server";

export async function POST(req: Request) {
  const { sb, user } = await currentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const sub = await req.json();
  const { error } = await sb.from("push_subscriptions").upsert(
    { user_id: user.id, endpoint: sub.endpoint, p256dh: sub.keys?.p256dh, auth: sub.keys?.auth },
    { onConflict: "endpoint" },
  );
  return error ? NextResponse.json({ error: error.message }, { status: 400 }) : NextResponse.json({ ok: true });
}
