import Link from "next/link";
import AuthForm from "@/components/AuthForm";
import { signUp } from "../actions";

export default function Signup() {
  return (
    <div className="space-y-4 py-8">
      <AuthForm action={signUp as any} mode="up" />
      <p className="text-center text-sm">Have an account? <Link href="/login" className="text-indigo-700 underline">Sign in</Link></p>
      <p className="text-center text-xs text-slate-500">Everyone starts as a passenger. Station staff request their role after signing up.</p>
    </div>
  );
}
