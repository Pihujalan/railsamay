"use client";
import { useActionState } from "react";

export default function AuthForm({ action, mode, next }: { action: (s: unknown, f: FormData) => Promise<{ error?: string } | undefined>; mode: "in" | "up"; next?: string }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className="panel workpanel mx-auto max-w-sm space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold">{mode === "in" ? "Sign in" : "Create your account"}</h1>
        <p className="subline mt-1">{mode === "in" ? "Passengers and station staff use the same sign-in. Your role decides what you see." : "New accounts are passengers. Station staff request access after signing up."}</p>
      </div>
      {mode === "up" && (
        <label className="flex flex-col gap-1"><span className="text-sm font-bold">Your name</span><input name="name" className="input" autoComplete="name" /></label>
      )}
      <label className="flex flex-col gap-1"><span className="text-sm font-bold">Email</span><input name="email" type="email" required className="input" autoComplete="email" /></label>
      <label className="flex flex-col gap-1"><span className="text-sm font-bold">Password</span><input name="password" type="password" required minLength={mode === "up" ? 8 : undefined} className="input" autoComplete={mode === "in" ? "current-password" : "new-password"} />{mode === "up" && <span className="subline">At least 8 characters</span>}</label>
      <input type="hidden" name="next" value={next ?? ""} />
      {state?.error && !pending && <p className="text-sm font-bold text-rose-700" role="alert">{state.error === "Invalid login credentials" ? "That email and password don't match an account. Check both, or use a one-click button above." : state.error}</p>}
      <button className="btn-primary w-full" disabled={pending}>{pending ? (mode === "in" ? "Signing in…" : "Creating account…") : mode === "in" ? "Sign in" : "Create account"}</button>
    </form>
  );
}
