import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";
import { signOut } from "./actions";
import { currentUser } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "RailSamay", description: "When your train arrives, and why it is late", manifest: "/manifest.json", icons: "/icon.svg" };
export const viewport: Viewport = { themeColor: "#4f46e5", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { sb, user, profile } = await currentUser();
  let unread = 0;
  if (user) {
    const { count } = await sb.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", user.id).is("read_at", null);
    unread = count ?? 0;
  }
  const staff = profile && ["station_master", "supervisor", "admin"].includes(profile.role);
  return (
    <html lang="en">
      <body>
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur">
          <nav className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3 text-sm">
            <Link href={user ? "/trains" : "/"} className="flex items-center gap-2 font-bold text-indigo-700">
              <img src="/icon.svg" alt="" className="h-6 w-6" /> RailSamay
            </Link>
            <div className="ml-auto flex items-center gap-3">
              {user && <Link href="/trains" className="hover:text-indigo-700">Trains</Link>}
              {staff && <Link href="/station" className="hover:text-indigo-700">Station</Link>}
              {profile?.role === "admin" && <Link href="/admin" className="hover:text-indigo-700">Admin</Link>}
              {user && (
                <Link href="/alerts" className="relative hover:text-indigo-700" aria-label="Alerts">
                  🔔{unread > 0 && <span className="absolute -right-2 -top-1 rounded-full bg-rose-600 px-1.5 text-[10px] font-bold text-white">{unread}</span>}
                </Link>
              )}
              {user ? (
                <form action={signOut}><button className="text-slate-500 hover:text-slate-800">Sign out</button></form>
              ) : (
                <Link href="/login" className="btn-primary">Sign in</Link>
              )}
            </div>
          </nav>
          {profile && profile.role !== "passenger" && (
            <div className="bg-indigo-50 py-1 text-center text-xs text-indigo-800">
              Signed in as {profile.display_name} · {profile.role.replace("_", " ")}
            </div>
          )}
        </header>
        <main className="mx-auto max-w-3xl px-4 py-6">{children}</main>
        <footer className="mx-auto max-w-3xl px-4 pb-10 text-xs text-slate-500">
          Real timetables and observed times from the RailRadar API (crowd-sourced GPS, not official Indian Railways data). Reasons come only from station staff. <Link href="/how-it-works" className="underline">How it works</Link>
        </footer>
      </body>
    </html>
  );
}
