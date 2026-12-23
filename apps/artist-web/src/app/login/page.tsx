"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArtistApiError, artistApiJson } from "@/lib/api-client";

type LoginResponse = { accessToken: string; portalRole: string };

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [verificationNotice, setVerificationNotice] = useState("");
  const [needsVerification, setNeedsVerification] = useState(false);

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError("");
    setNeedsVerification(false);
    setVerificationNotice("");
    try {
      const data = await artistApiJson<LoginResponse>("/api/bff/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      }, false);
      router.push(data.portalRole === "OPERATOR" || data.portalRole === "ADMIN" ? "/operator" : data.portalRole === "APPLICANT" ? "/application-pending" : "/studio");
    } catch (cause) {
      if (cause instanceof ArtistApiError && cause.code === "ARTIST_APPLICATION_PENDING") {
        router.push("/application-pending");
        return;
      }
      if (cause instanceof ArtistApiError && cause.code === "EMAIL_NOT_VERIFIED") setNeedsVerification(true);
      setError(cause instanceof Error ? cause.message : "We couldn't sign you in. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function resendVerification() {
    if (resending) return;
    setResending(true);
    setError("");
    setVerificationNotice("");
    try {
      const result = await artistApiJson<{ emailVerificationRequired: boolean }>("/api/bff/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      }, false);
      setVerificationNotice(result.emailVerificationRequired ? "A fresh verification link has been sent." : "Your email is already verified. Sign in to continue.");
      if (!result.emailVerificationRequired) setNeedsVerification(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We couldn't resend the verification link.");
    } finally {
      setResending(false);
    }
  }

  return (
    <main style={{ maxWidth: 440, margin: "10vh auto", padding: "0 22px" }}>
      <Link href="/" className="artist-brand">orpheo</Link>
      <div className="eyebrow" style={{ marginTop: 54 }}>ARTIST STUDIO</div>
      <h1 className="display" style={{ fontSize: 48 }}>Welcome back.</h1>
      <form onSubmit={(event) => { event.preventDefault(); void submit(); }} style={{ display: "grid", gap: 18, marginTop: 28 }}>
        <div className="field"><label htmlFor="email">Email</label><input id="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={254} /></div>
        <div className="field"><label htmlFor="password">Password</label><input id="password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required maxLength={128} /></div>
        <button className="primary" type="submit" disabled={busy || !email.trim() || !password}>{busy ? "Signing in…" : "Sign in"}</button>
        {error && <p role="alert" style={{ color: "#b91c1c", fontSize: 13 }}>{error}</p>}
        {needsVerification && <button className="secondary" type="button" disabled={resending} onClick={() => void resendVerification()}>{resending ? "Sending…" : "Resend verification email"}</button>}
        {verificationNotice && <p role="status" className="muted">{verificationNotice}</p>}
      </form>
      <p className="muted" style={{ fontSize: 13, marginTop: 24 }}>
        New to Orpheo? <Link href="/register" style={{ color: "var(--accent)" }}>Register as an artist</Link>
      </p>
    </main>
  );
}
