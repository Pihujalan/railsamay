import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";
import { signOut } from "./actions";
import NavLink from "@/components/NavLink";
import { currentUser } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "RailSamay", description: "When your train arrives, and why it is late", manifest: "/manifest.json", icons: "/icon.svg" };
export const viewport: Viewport = { themeColor: "#173d3b", width: "device-width", initialScale: 1 };

const roleName: Record<string, string> = { passenger: "Passenger", station_master: "Station master", supervisor: "Supervisor", admin: "Admin" };
const roleShort: Record<string, string> = { passenger: "P", station_master: "SM", supervisor: "SV", admin: "A" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { sb, user, profile, dbError } = await currentUser();
  let unread = 0;
  if (user) {
    const { count } = await sb.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", user.id).is("read_at", null);
    unread = count ?? 0;
  }
  const role = profile?.role ?? "passenger";
  const staff = ["station_master", "supervisor", "admin"].includes(role);
  return (
    <html lang="en">
      <body>
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:p-2">Skip to content</a>
        <header className="topbar">
          <div className="mx-auto flex max-w-[1240px] flex-wrap items-center gap-x-8 gap-y-0 px-4 py-2 sm:px-6 md:h-[71px] md:flex-nowrap md:py-0">
            <Link href={user ? "/trains" : "/"} className="brand" aria-label="RailSamay home">
              <span className="logo" aria-hidden="true" />
              <strong>Rail<span>Samay</span></strong>
            </Link>
            {user && (
              <nav aria-label="Main" className="order-3 flex w-full gap-6 overflow-x-auto md:order-none md:w-auto md:self-stretch">
                <NavLink href="/trains">Track a train</NavLink>
                <NavLink href="/board">Station board</NavLink>
                <NavLink href="/alerts">My journeys</NavLink>
                {staff && <NavLink href="/station">Station desk</NavLink>}
                {role === "admin" && <NavLink href="/admin">Admin</NavLink>}
              </nav>
            )}
            <div className="ml-auto flex items-center gap-2">
              {user && (
                <Link href="/alerts" className="iconbtn" aria-label={unread ? `Alerts, ${unread} unread` : "Alerts"}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 20h4" /></svg>
                  {unread > 0 && <span className="badge-count">{unread > 9 ? "9+" : unread}</span>}
                </Link>
              )}
              {user ? (
                <>
                  <span className="rolepill" title={profile?.email ?? ""}><i aria-hidden="true">{roleShort[role]}</i><span className="hidden sm:inline">{roleName[role]}</span><span className="sr-only sm:hidden">{roleName[role]}</span></span>
                  <form action={signOut}><button className="btn-ghost">Sign out</button></form>
                </>
              ) : (
                <Link href="/login" className="btn-primary">Sign in</Link>
              )}
            </div>
          </div>
        </header>
        <main id="main" className="mx-auto max-w-[1240px] px-4 py-7 sm:px-6">
          {dbError && (
            <div className="mb-5 rounded-md bg-rose-50 p-3 text-sm text-rose-900 ring-1 ring-rose-200" role="alert">
              <b>RailSamay can&apos;t read its database right now,</b> so trains and roles won&apos;t show. ({dbError}) If you run this site, re-run <code>supabase/schema.sql</code> in the Supabase SQL Editor.
            </div>
          )}
          {children}
        </main>
        <footer className="mx-auto flex max-w-[1240px] flex-col justify-between gap-2 border-t border-slate-200 px-4 py-4 text-xs text-slate-600 sm:flex-row sm:px-6">
          <span>RailSamay · Times in IST, 24-hour clock</span>
          <span>Timetables and observed times from the RailRadar API (crowd-sourced GPS, not official Indian Railways data). Reasons come only from station staff. <Link href="/how-it-works" className="underline">How it works</Link></span>
        </footer>
      </body>
    </html>
  );
}
