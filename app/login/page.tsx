import Link from "next/link";
import AuthForm from "@/components/AuthForm";
import QuickSignIn from "@/components/QuickSignIn";
import { signIn, startTour } from "../actions";
import SubmitButton from "@/components/SubmitButton";

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; quick?: string }> }) {
  const { next, quick } = await searchParams;
  return (
    <div className="space-y-5 py-6">
      <form action={startTour} className="mx-auto w-full max-w-sm"><SubmitButton className="btn-primary w-full">New here? Take the guided tour</SubmitButton></form>
      <QuickSignIn failed={quick === "failed"} next={next} />
      <AuthForm action={signIn as any} mode="in" next={next} />
      <p className="text-center text-sm">New here? <Link href="/signup" className="font-bold text-indigo-700 underline">Create an account</Link></p>
    </div>
  );
}
