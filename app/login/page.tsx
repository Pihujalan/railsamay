import Link from "next/link";
import AuthForm from "@/components/AuthForm";
import { signIn } from "../actions";

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <div className="space-y-4 py-8">
      <AuthForm action={signIn as any} mode="in" next={next} />
      <p className="text-center text-sm">New here? <Link href="/signup" className="text-indigo-700 underline">Create an account</Link></p>
    </div>
  );
}
