"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArtistApiError, artistApiJson, refreshArtistSession } from "@/lib/api-client";

type Application = {
  id: string;
  status: "PENDING_REVIEW" | "INFORMATION_REQUESTED" | "APPROVED" | "REJECTED" | "SUSPENDED";
  submittedAt: string;
  operatorNote: string | null;
  reviews: { action: string; note: string | null; createdAt: string }[];
};

export default function PendingPage() {
  const router = useRouter();
  const [application, setApplication] = useState<Application | null>(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadApplication() {
    const data = await artistApiJson<Application>("/api/bff/artists/application");
    setApplication(data);
  }

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const session = await refreshArtistSession();
        if (!session) {
          router.replace("/login");
          return;
        }
        if (session.portalRole !== "APPLICANT") {
          router.replace(session.portalRole === "OPERATOR" || session.portalRole === "ADMIN" ? "/operator" : "/studio");
          return;
        }
        const data = await artistApiJson<Application>("/api/bff/artists/application");
        if (active) setApplication(data);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "We couldn't load your application.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [router]);

  async function respond(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || message.trim().length < 3) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await artistApiJson("/api/bff/artists/application", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
      });
      setMessage("");
      await loadApplication();
      setNotice("Your response has been sent. The Orpheo team will review your application again.");
    } catch (cause) {
      setError(cause instanceof ArtistApiError ? cause.message : "We couldn't send your response. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const title = application?.status === "INFORMATION_REQUESTED"
    ? "We need a little more information."
    : application?.status === "APPROVED"
      ? "Your artist application is approved."
      : application?.status === "REJECTED"
        ? "Your application was not approved."
        : application?.status === "SUSPENDED"
          ? "Artist access is currently suspended."
          : "Your application is in review.";

  return (
    <main style={{ maxWidth: 680, margin: "10vh auto", padding: "0 24px" }}>
      <Link href="/" className="artist-brand">orpheo</Link>
      <div className="eyebrow" style={{ marginTop: 48 }}>APPLICATION STATUS</div>
      <h1 className="display" style={{ fontSize: 46, margin: "12px 0" }}>{title}</h1>
      {loading ? <p className="muted">Loading your application…</p> : (
        <>
          <p className="muted" style={{ fontSize: 14, lineHeight: 1.8 }}>
            Your application was submitted on {application ? new Date(application.submittedAt).toLocaleDateString() : "—"}.
            {application?.status === "PENDING_REVIEW" ? " The Orpheo team will review it and update its status here." : ""}
          </p>
          {application?.operatorNote && (
            <section className="panel" style={{ marginTop: 22 }}>
              <div className="eyebrow">MESSAGE FROM ORPHEO</div>
              <p style={{ fontSize: 14, lineHeight: 1.7, whiteSpace: "pre-wrap" }}>{application.operatorNote}</p>
            </section>
          )}
          {application?.status === "INFORMATION_REQUESTED" && (
            <form className="panel" onSubmit={respond} style={{ display: "grid", gap: 14, marginTop: 18 }}>
              <div className="field">
                <label htmlFor="application-response">Your response</label>
                <textarea id="application-response" value={message} onChange={(event) => setMessage(event.target.value)} maxLength={2000} minLength={3} required placeholder="Add the requested details…" />
              </div>
              <button className="primary" type="submit" disabled={saving || message.trim().length < 3}>{saving ? "Sending…" : "Send response"}</button>
            </form>
          )}
          {application?.reviews?.length ? (
            <section style={{ marginTop: 28 }}>
              <div className="eyebrow">APPLICATION HISTORY</div>
              <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
                {application.reviews.map((review, index) => (
                  <article className="panel" key={review.createdAt + review.action + index}>
                    <div style={{ fontSize: 12, fontWeight: 700 }}>{review.action === "ARTIST_RESPONSE" ? "Your response" : "Orpheo review"}</div>
                    {review.note && <p className="muted" style={{ fontSize: 13, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>{review.note}</p>}
                    <span className="muted" style={{ fontSize: 11 }}>{new Date(review.createdAt).toLocaleString()}</span>
                  </article>
                ))}
              </div>
            </section>
          ) : null}
        </>
      )}
      {error && <p role="alert" style={{ color: "#b91c1c", fontSize: 13, marginTop: 16 }}>{error}</p>}
      {notice && <p role="status" style={{ color: "var(--green)", fontSize: 13, marginTop: 16 }}>{notice}</p>}
      <Link href="/login" className="secondary" style={{ display: "inline-flex", alignItems: "center", marginTop: 22 }}>Back to sign in</Link>
    </main>
  );
}
