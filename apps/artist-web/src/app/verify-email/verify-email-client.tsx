"use client";

import Link from "next/link";
import { useState } from "react";
import { artistApiJson } from "@/lib/api-client";

type VerificationResult = { verified: boolean; status: string };

export default function VerifyEmailClient({ token }: { token: string | null }) {
  const [state, setState] = useState<"ready" | "checking" | "success" | "error">(token ? "ready" : "error");
  const [message, setMessage] = useState(token
    ? "Confirm that you want to verify this email address. This link can only be used once."
    : "This verification link is incomplete. Request a new link to continue.");

  async function verify() {
    if (!token || state === "checking") return;
    setState("checking");
    setMessage("Verifying your email address…");
    try {
      const result = await artistApiJson<VerificationResult>("/api/bff/auth/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      }, false);
      setState("success");
      setMessage(result.verified
        ? "Your email is verified. Your artist application is now waiting for the Orpheo team to review."
        : "Your email could not be verified.");
    } catch (error) {
      setState("error");
      setMessage(error instanceof Error ? error.message : "This verification link is invalid or has expired. Request a new one.");
    }
  }

  return (
    <main style={{ maxWidth: 600, margin: "10vh auto", padding: "0 22px" }}>
      <Link href="/" className="artist-brand">orpheo</Link>
      <section className="panel" style={{ marginTop: 48, padding: 28 }}>
        <div className="eyebrow">EMAIL VERIFICATION</div>
        <h1 className="display" style={{ fontSize: 40, margin: "12px 0" }}>
          {state === "success" ? "Email confirmed." : state === "error" ? "Verification unavailable." : "One quick check."}
        </h1>
        <p className="muted" role="status" aria-live="polite" style={{ fontSize: 14, lineHeight: 1.8 }}>{message}</p>
        {state === "ready" && <button className="primary" type="button" onClick={() => void verify()} style={{ marginTop: 18 }}>Verify email address</button>}
        {state === "checking" && <button className="primary" type="button" disabled style={{ marginTop: 18 }}>Verifying…</button>}
        {state === "success" && <Link href="/login" className="primary" style={{ display: "inline-flex", marginTop: 18 }}>Continue to sign in</Link>}
        {state === "error" && <Link href="/register" className="primary" style={{ display: "inline-flex", marginTop: 18 }}>Return to registration</Link>}
      </section>
    </main>
  );
}
