"use client";
// Shown instead of a bare "500" if a page fails, so a reviewer always has a way forward.
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section className="panel workpanel mx-auto max-w-lg space-y-3" role="alert">
      <h1 className="text-xl font-extrabold">This page didn&apos;t load</h1>
      <p className="subline">Something went wrong while reading train data. Trying again usually works. If it keeps happening, the site owner can check the server log{error.digest ? ` for reference ${error.digest}` : ""}.</p>
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" onClick={() => reset()}>Try again</button>
        <a href="/how-it-works" className="btn-ghost">How it works</a>
      </div>
    </section>
  );
}
