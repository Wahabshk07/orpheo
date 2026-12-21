"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { artistApiJson } from "@/lib/api-client";

type VerificationResult = { verified: boolean; status: string };

export default function VerifyEmailPage() {
  const params = useSearchParams();
  const token = params.get("token");
  const [state, setState] = useState<"checking" | "success" | "error">("checking");
  const [message, setMessage] = useState("Verifying your email address…");

  useEffect(() => {
    if (!token) {
      setState("error");
      setMessage("This verification link is incomplete. Request a new link to continue.");
      return;
    }
    let active = true;
    artistApiJson<VerificationResult>("/api/bff/auth/verify-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    }, false).then((result) => {
      if (!active) return;
      setState("success");
      setMessage(result.verified ? "Your email is verified. Your artist application is now waiting for the Orpheo team to review." : "Your email could not be verified.");
    }).catch((error: unknown) => {
      if (!active) return;
      setState("error");
      setMessage(error instanceof Error ? error.message : "This verification link is invalid or has expired. Request a new one.");
    });
    return () => { active = false; };
  }, [token]);

  return (
    <main style={{ maxWidth: 600, margin: "10vh auto", padding: "0 22px" }}>
      <Link href="/" className="artist-brand">orpheo</Link>
      <section className="panel" style={{ marginTop: 48, padding: 28 }}>
        <div className="eyebrow">EMAIL VERIFICATION</div>
        <h1 className="display" style={{ fontSize: 40, margin: "12px 0" }}>
          {state === "success" ? "Email confirmed." : state === "error" ? "Verification unavailable." : "One quick check."}
        </h1>
        <p className="muted" role="status" aria-live="polite" style={{ fontSize: 14, lineHeight: 1.8 }}>{message}</p>
        {state === "success" && <Link href="/login" className="primary" style={{ display: "inline-flex", marginTop: 18 }}>Continue to sign in</Link>}
        {state === "error" && <Link href="/register" className="primary" style={{ display: "inline-flex", marginTop: 18 }}>Return to registration</Link>}
      </section>
    </main>
  );
}
