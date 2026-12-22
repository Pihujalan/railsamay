import Link from "next/link";
import AuthForm from "@/components/AuthForm";
import QuickSignIn from "@/components/QuickSignIn";
import { signUp } from "../actions";

export default function Signup() {
  return (
    <div className="space-y-5 py-6">
      <QuickSignIn />
      <AuthForm action={signUp as any} mode="up" />
      <p className="text-center text-sm">Have an account? <Link href="/login" className="font-bold text-indigo-700 underline">Sign in</Link></p>
    </div>
  );
}
