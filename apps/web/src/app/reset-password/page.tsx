"use client";

import Link from "next/link";
import { FormEvent, Suspense, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, LoaderCircle } from "lucide-react";
import { AuthLayout } from "@/components/auth-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fetchWithTimeout } from "@/lib/auth-session";
import { getUserErrorMessage, readApiResponse } from "@/lib/api-errors";

function ResetPasswordForm() {
  const params = useSearchParams();
  const router = useRouter();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    setError("");
    if (password !== confirm) {
      setError("The passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const response = await fetchWithTimeout("/api/bff/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      await readApiResponse<{ message: string }>(response);
      router.replace("/login?passwordReset=1");
    } catch (cause) {
      setError(getUserErrorMessage(cause, "This reset link is invalid or expired. Request a new one."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout
      eyebrow="Account recovery"
      title="Choose a new password."
      description="Use at least 10 characters. This will sign out your other sessions."
      footer={<Link href="/login" className="inline-flex items-center gap-2 font-medium text-primary underline-offset-4 hover:underline"><ArrowLeft size={14} /> Back to log in</Link>}
    >
      {!token ? <p role="alert" className="border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">This reset link is missing its token. Request a new one.</p> : (
        <form onSubmit={submit} className="space-y-5">
          <div className="space-y-2"><Label htmlFor="new-password">New password</Label><Input id="new-password" type="password" required minLength={10} maxLength={128} autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} /></div>
          <div className="space-y-2"><Label htmlFor="confirm-password">Confirm password</Label><Input id="confirm-password" type="password" required minLength={10} maxLength={128} autoComplete="new-password" value={confirm} onChange={event => setConfirm(event.target.value)} /></div>
          {error && <p role="alert" className="border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={loading} className="h-11 w-full rounded-md font-semibold">{loading ? <LoaderCircle size={16} className="animate-spin" /> : <>Update password <ArrowRight size={16} /></>}</Button>
        </form>
      )}
    </AuthLayout>
  );
}

export default function ResetPasswordPage() {
  return <Suspense fallback={<main className="grid min-h-screen place-items-center text-sm text-muted-foreground">Loading reset form…</main>}><ResetPasswordForm /></Suspense>;
}
