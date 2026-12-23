"use client";

import Link from "next/link";
import { useState } from "react";
import { artistApiJson } from "@/lib/api-client";

export default function VerifyEmailPage() {
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(false);
  const [error, setError] = useState("");

  async function verify() {
    if (busy) return;
    const token = new URLSearchParams(window.location.search).get("token");
    if (!token) {
      setError("This verification link is missing its token.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await artistApiJson("/api/bff/auth/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      }, false);
      setVerified(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We couldn't verify this email address.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ maxWidth: 600, margin: "10vh auto", padding: "0 22px" }}>
      <Link href="/" className="artist-brand">orpheo</Link>
      <section className="panel" style={{ marginTop: 48, padding: 28 }}>
        <div className="eyebrow">EMAIL VERIFICATION</div>
        <h1 className="display" style={{ fontSize: 40, margin: "12px 0" }}>
          {verified ? "Email verified." : "Confirm your email."}
        </h1>
        <p className="muted" style={{ fontSize: 14, lineHeight: 1.8 }}>
          {verified
            ? "Your artist application can now be reviewed. Sign in to follow its status."
            : "Confirm this address to continue with your artist application. This link can only be used once."}
        </p>
        {error && <p role="alert" className="muted">{error}</p>}
        {error && <Link href="/login" className="secondary">Sign in to request a new link</Link>}
        {!verified && (
          <button type="button" className="primary" disabled={busy} onClick={() => void verify()}>{busy ? "Verifying…" : "Verify email address"}</button>
        )}
        {verified && <Link href="/login" className="primary" style={{ display: "inline-flex" }}>Continue to sign in</Link>}
      </section>
    </main>
  );
}
