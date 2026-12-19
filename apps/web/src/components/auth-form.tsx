"use client";

import Link from "next/link";
import { FormEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, LoaderCircle } from "lucide-react";
import { useAuth } from "./auth-provider";
import { AuthLayout } from "./auth-layout";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { ApiRequestError, getUserErrorMessage, readApiResponse } from "@/lib/api-errors";
import { fetchWithTimeout } from "@/lib/auth-session";

type AuthResult = { accessToken: string; user: { id: string; email: string; profile: { displayName: string; avatarUrl: string | null } | null } };

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const { setSession } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const isRegister = mode === "register";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setError("");
    if (isRegister && displayName.trim().length < 2) {
      setError("Enter a display name with at least 2 characters.");
      nameRef.current?.focus();
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Enter a valid email address.");
      emailRef.current?.focus();
      return;
    }
    if (isRegister && password.length < 10) {
      setError("Use a password with at least 10 characters.");
      passwordRef.current?.focus();
      return;
    }
    if (!password) {
      setError("Enter your password.");
      passwordRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetchWithTimeout(`/api/bff/auth/${mode}`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password, ...(isRegister ? { displayName: displayName.trim() } : {}) }),
      });
      const result = await readApiResponse<AuthResult>(response);
      if (!result?.accessToken || !result.user) {
        throw new ApiRequestError("We couldn't complete sign in. Please try again.", { code: "INVALID_AUTH_RESPONSE" });
      }
      setSession(result.accessToken, result.user);
      const next = new URLSearchParams(window.location.search).get("next");
      router.replace(next?.startsWith("/") && !next.startsWith("//") ? next : "/");
    } catch (cause) {
      setError(getUserErrorMessage(cause, "We couldn't sign you in. Please try again."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      eyebrow={isRegister ? "Create your account" : "Welcome back"}
      title={isRegister ? "Make yourself at home." : "Pick up where you left off."}
      description={isRegister ? "Create an account and bring your people together." : "Sign in to get back to your rooms and the music you share."}
      footer={<>{isRegister ? "Already have an account?" : "New to Orpheo?"}{" "}<Link className="font-semibold text-primary underline-offset-4 hover:underline" href={isRegister ? "/login" : "/register"}>{isRegister ? "Log in" : "Create an account"}</Link></>}
    >
      <form noValidate onSubmit={handleSubmit} className="space-y-5">
        {isRegister && <div className="space-y-2"><Label htmlFor="display-name">Display name</Label><Input id="display-name" ref={nameRef} required minLength={2} maxLength={60} autoComplete="nickname" value={displayName} onChange={event => setDisplayName(event.target.value)} placeholder="How should we call you?" /></div>}
        <div className="space-y-2"><Label htmlFor="email">Email address</Label><Input id="email" ref={emailRef} required type="email" maxLength={254} autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="you@example.com" /></div>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3"><Label htmlFor="password">Password</Label>{!isRegister && <Link href="/forgot-password" className="text-xs font-medium text-primary underline-offset-4 hover:underline">Forgot password?</Link>}</div>
          <div className="relative">
            <Input id="password" ref={passwordRef} required type={showPassword ? "text" : "password"} minLength={isRegister ? 10 : 1} maxLength={128} autoComplete={isRegister ? "new-password" : "current-password"} value={password} onChange={event => setPassword(event.target.value)} placeholder={isRegister ? "At least 10 characters" : "Your password"} className="pr-12" />
            <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)} className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button>
          </div>
        </div>
        {error && <p role="alert" className="border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={submitting} aria-busy={submitting} className="h-11 w-full rounded-md font-semibold">{submitting ? <><LoaderCircle size={16} className="animate-spin" aria-hidden /><span className="sr-only">{isRegister ? "Create account" : "Log in"}</span></> : <>{isRegister ? "Create account" : "Log in"} <ArrowRight size={16} /></>}</Button>
      </form>
    </AuthLayout>
  );
}
