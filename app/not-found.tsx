import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md space-y-3 py-10 text-center">
      <h1>We couldn't find that page</h1>
      <p className="subline">The link may be old, or the journey was removed.</p>
      <Link href="/trains" className="btn-primary inline-flex">Track a train</Link>
    </div>
  );
}
