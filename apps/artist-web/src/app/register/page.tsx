"use client";

import Link from "next/link";
import { useState } from "react";
import { ArtistApiError, artistApiJson } from "@/lib/api-client";

const GENRES = ["Pop", "Hip-hop", "R&B", "Rock", "Electronic", "Indie", "Classical", "Folk", "Qawwali", "Other"];

export default function RegisterPage() {
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [emailVerificationRequired, setEmailVerificationRequired] = useState(false);
  const [resending, setResending] = useState(false);
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({
    displayName: "", email: "", password: "", stageName: "", city: "Lahore", bio: "",
    instagramUrl: "", spotifyUrl: "", youtubeUrl: "", genres: [] as string[],
  });
  const update = (key: string, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const toggleGenre = (genre: string) => setForm((current) => ({
    ...current,
    genres: current.genres.includes(genre) ? current.genres.filter((item) => item !== genre) : [...current.genres, genre],
  }));

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await artistApiJson<{ emailVerificationRequired: boolean }>("/api/bff/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: form.displayName.trim(),
          email: form.email.trim(),
          password: form.password,
          stageName: form.stageName.trim(),
          city: form.city.trim(),
          genres: form.genres,
          bio: form.bio || undefined,
          instagramUrl: form.instagramUrl || undefined,
          spotifyUrl: form.spotifyUrl || undefined,
          youtubeUrl: form.youtubeUrl || undefined,
        }),
      }, false);
      setEmailVerificationRequired(result.emailVerificationRequired);
      setSubmitted(true);
    } catch (cause) {
      if (cause instanceof ArtistApiError && cause.code === "EMAIL_DELIVERY_FAILED") {
        setEmailVerificationRequired(true);
        setSubmitted(true);
        setError(cause.message);
        return;
      }
      setError(cause instanceof Error ? cause.message : "We couldn't submit your application. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function resendVerification() {
    if (resending) return;
    setResending(true);
    setError("");
    setNotice("");
    try {
      const result = await artistApiJson<{ emailVerificationRequired: boolean }>("/api/bff/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: form.email.trim(), password: form.password }),
      }, false);
      setNotice(result.emailVerificationRequired ? "A fresh verification link has been sent." : "Your email is already verified. You can sign in.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We couldn't resend the verification link.");
    } finally {
      setResending(false);
    }
  }

  if (submitted) {
    return (
      <main style={{ maxWidth: 600, margin: "10vh auto", padding: "0 22px" }}>
        <Link href="/" className="artist-brand">orpheo</Link>
        <section className="panel" style={{ marginTop: 48, padding: 28 }}>
          <div className="eyebrow">{emailVerificationRequired ? "VERIFY YOUR EMAIL" : "APPLICATION SUBMITTED"}</div>
          <h1 className="display" style={{ fontSize: 42, margin: "12px 0" }}>
            {emailVerificationRequired ? "Check your inbox." : "You’re on your way."}
          </h1>
          <p className="muted" style={{ fontSize: 14, lineHeight: 1.8 }}>
            {emailVerificationRequired
              ? "Your application is saved. Verify your email before the team can review it or you can sign in to follow its status."
              : "Your artist application has been received. Sign in to follow its status and respond if the Orpheo team requests more information."}
          </p>
          {error && <p role="alert" className="muted">{error}</p>}
          {notice && <p role="status" className="muted">{notice}</p>}
          {emailVerificationRequired && (
            <button type="button" className="secondary" style={{ marginTop: 18 }} disabled={resending} onClick={() => void resendVerification()}>
              {resending ? "Sending…" : "Resend verification email"}
            </button>
          )}
          <Link href="/login" className="primary" style={{ display: "inline-flex", marginTop: 18 }}>Continue to sign in</Link>
        </section>
      </main>
    );
  }

  return (
    <main style={{ maxWidth: 760, margin: "0 auto", padding: "38px 22px 80px" }}>
      <Link href="/" className="artist-brand">orpheo</Link>
      <div style={{ marginTop: 54 }}>
        <div className="eyebrow">ARTIST REGISTRATION · STEP {step} OF 2</div>
        <h1 className="display" style={{ fontSize: 48, margin: "14px 0 8px" }}>
          {step === 1 ? "Start with you." : "Tell us about your sound."}
        </h1>
        <p className="muted" style={{ fontSize: 14, lineHeight: 1.7 }}>
          {step === 1
            ? "Create your Orpheo account. After review, you can manage your artist presence here."
            : "Add the details operators use to review your application."}
        </p>
      </div>
      <div style={{ height: 3, background: "var(--soft)", margin: "28px 0 30px" }}>
        <div style={{ height: 3, width: step === 1 ? "50%" : "100%", background: "var(--accent)", transition: "width .2s" }} />
      </div>
      {step === 1 ? (
        <section style={{ display: "grid", gap: 18 }}>
          <div className="field"><label htmlFor="displayName">Your name</label><input id="displayName" autoComplete="name" value={form.displayName} onChange={(event) => update("displayName", event.target.value)} required minLength={2} maxLength={60} /></div>
          <div className="field"><label htmlFor="email">Email address</label><input id="email" type="email" autoComplete="email" value={form.email} onChange={(event) => update("email", event.target.value)} required maxLength={254} /></div>
          <div className="field"><label htmlFor="password">Password</label><input id="password" type="password" autoComplete="new-password" minLength={10} maxLength={128} value={form.password} onChange={(event) => update("password", event.target.value)} required /><small className="muted">Use at least 10 characters.</small></div>
          <button className="primary" type="button" onClick={() => {
            if (form.displayName.trim().length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()) || form.password.length < 10) {
              setError("Enter your name, a valid email and a password of at least 10 characters.");
              return;
            }
            setError("");
            setStep(2);
          }}>Continue to artist profile →</button>
        </section>
      ) : (
        <section style={{ display: "grid", gap: 18 }}>
          <div className="field"><label htmlFor="stageName">Artist / stage name</label><input id="stageName" value={form.stageName} onChange={(event) => update("stageName", event.target.value)} required minLength={2} maxLength={80} /></div>
          <div className="field"><label htmlFor="city">City</label><input id="city" value={form.city} onChange={(event) => update("city", event.target.value)} required maxLength={80} /></div>
          <div className="field"><label>Genres</label><div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{GENRES.map((genre) => <button type="button" className="genre" aria-pressed={form.genres.includes(genre)} key={genre} onClick={() => toggleGenre(genre)}>{genre}</button>)}</div></div>
          <div className="field"><label htmlFor="bio">Short artist bio <span className="muted">(optional)</span></label><textarea id="bio" maxLength={500} value={form.bio} onChange={(event) => update("bio", event.target.value)} placeholder="A few lines about your sound and story." /></div>
          <div className="field"><label htmlFor="instagram">Instagram URL <span className="muted">(optional)</span></label><input id="instagram" type="url" maxLength={500} value={form.instagramUrl} onChange={(event) => update("instagramUrl", event.target.value)} placeholder="https://instagram.com/…" /></div>
          <div className="field"><label htmlFor="spotify">Spotify artist link <span className="muted">(optional)</span></label><input id="spotify" type="url" maxLength={500} value={form.spotifyUrl} onChange={(event) => update("spotifyUrl", event.target.value)} placeholder="https://open.spotify.com/artist/…" /></div>
          <div className="field"><label htmlFor="youtube">YouTube channel <span className="muted">(optional)</span></label><input id="youtube" type="url" maxLength={500} value={form.youtubeUrl} onChange={(event) => update("youtubeUrl", event.target.value)} placeholder="https://youtube.com/@…" /></div>
        </section>
      )}
      {error && <p role="alert" style={{ color: "#b91c1c", fontSize: 13, marginTop: 18 }}>{error}</p>}
      <div style={{ display: "flex", gap: 12, marginTop: 24 }}>
        {step === 2 && <button className="secondary" type="button" onClick={() => setStep(1)} disabled={busy}>Back</button>}
        {step === 2 && <button className="primary" type="button" disabled={busy || form.stageName.trim().length < 2 || form.city.trim().length < 2 || form.genres.length === 0} onClick={() => void submit()}>{busy ? "Submitting application…" : "Submit application"}</button>}
      </div>
      <p className="muted" style={{ fontSize: 12, lineHeight: 1.7, marginTop: 28 }}>
        By registering, you confirm that the details are accurate and that you have permission to share the links provided. Registration is free; verification, opportunities and earnings are not guaranteed. Already registered? <Link href="/login" style={{ color: "var(--accent)" }}>Sign in</Link>.
      </p>
    </main>
  );
}
