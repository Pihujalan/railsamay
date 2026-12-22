"use client";
import { useActionState } from "react";

export default function AuthForm({ action, mode, next }: { action: (s: unknown, f: FormData) => Promise<{ error?: string } | undefined>; mode: "in" | "up"; next?: string }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className="card mx-auto max-w-sm space-y-3">
      <h1 className="text-xl font-bold">{mode === "in" ? "Sign in" : "Create your account"}</h1>
      {mode === "up" && <input name="name" placeholder="Your name" className="input" />}
      <input name="email" type="email" required placeholder="Email" className="input" autoComplete="email" />
      <input name="password" type="password" required placeholder="Password (8+ characters)" className="input" autoComplete={mode === "in" ? "current-password" : "new-password"} />
      <input type="hidden" name="next" value={next ?? ""} />
      {state?.error && <p className="text-sm text-rose-700">{state.error}</p>}
      <button className="btn-primary w-full" disabled={pending}>{pending ? "Please wait…" : mode === "in" ? "Sign in" : "Create account"}</button>
    </form>
  );
}
