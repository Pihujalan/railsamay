"use client";
import { useFormStatus } from "react-dom";
import type { ReactNode } from "react";

// A form button that disables itself while its form is sending, so a double tap does nothing twice.
export default function SubmitButton({ className, children, ...rest }: { className?: string; children: ReactNode; "aria-label"?: string }) {
  const { pending } = useFormStatus();
  return <button className={className} disabled={pending} aria-busy={pending} {...rest}>{children}</button>;
}
