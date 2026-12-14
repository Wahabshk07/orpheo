"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArtistApiError, artistApiFetch, artistApiJson, clearArtistSession, refreshArtistSession,
} from "@/lib/api-client";

type Application = {
  id: string;
  status: string;
  submittedAt: string;
  user: {
    id: string;
    email: string;
    profile: { displayName: string } | null;
    artistProfile: {
      stageName: string; city: string; genres: string[]; bio: string | null;
      instagramUrl: string | null; spotifyUrl: string | null; youtubeUrl: string | null;
    } | null;
  };
};

export default function OperatorPage() {
  const router = useRouter();
  const [items, setItems] = useState<Application[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    const session = await refreshArtistSession();
    if (!session?.accessToken) throw new ArtistApiError("Your operator session has expired. Sign in again.", 401, "UNAUTHORIZED");
    const data = await artistApiJson<Application[]>("/api/bff/operator/applications", {
      headers: { Authorization: `Bearer ${session.accessToken}` },
    });
    setItems(data);
  }, []);

  useEffect(() => {
    let active = true;
    void load().catch((cause: unknown) => {
      if (active) {
        // This is the asynchronous initial-load error state, not a render-time state update.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setError(cause instanceof Error ? cause.message : "Unable to load applications. Please retry.");
      }
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [load]);

  async function review(applicationId: string, action: string) {
    if (busy) return;
    setBusy(applicationId + action);
    setError("");
    try {
      await artistApiJson("/api/bff/operator/applications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ applicationId, action }),
      });
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Review action failed. Please try again.");
    } finally {
      setBusy("");
    }
  }

  async function logout() {
    try {
      await artistApiFetch("/api/bff/auth/logout", { method: "POST" }, false);
    } finally {
      clearArtistSession();
      router.push("/login");
    }
  }

  return (
    <div className="artist-shell">
      <aside className="artist-sidebar">
        <Link href="/" className="artist-brand">orpheo</Link>
        <div className="eyebrow">OPERATIONS</div>
        <nav className="artist-nav"><a className="active" href="/operator">Artist applications</a></nav>
        <button className="secondary" style={{ marginTop: "auto" }} onClick={() => void logout()}>Sign out</button>
      </aside>
      <div className="artist-main">
        <header className="artist-topbar"><strong>Artist application review</strong><span className="eyebrow">OPERATOR CONSOLE</span></header>
        <main className="artist-content">
          <div className="eyebrow">ACCESS CONTROL</div>
          <h1 className="display" style={{ fontSize: 48, margin: "12px 0" }}>Review applications.</h1>
          <p className="muted" style={{ fontSize: 13, lineHeight: 1.7 }}>Only accounts with the backend OPERATOR or ADMIN role can access this queue. Approval grants Artist Studio access.</p>
          {error && <p role="alert" style={{ color: "#b91c1c", fontSize: 13 }}>{error}</p>}
          {loading ? <p className="muted">Loading queue…</p> : items.length === 0 ? (
            <section className="panel" style={{ marginTop: 28 }}>
              <strong>No applications waiting.</strong>
              <p className="muted" style={{ fontSize: 13 }}>New artist applications will appear here for review.</p>
            </section>
          ) : (
            <div style={{ display: "grid", gap: 14, marginTop: 26 }}>
              {items.map((application) => (
                <article className="panel" key={application.id}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                    <div>
                      <div className="eyebrow">{application.status.replaceAll("_", " ")}</div>
                      <h2 style={{ fontSize: 20, margin: "8px 0 4px" }}>{application.user.artistProfile?.stageName ?? "Artist profile"}</h2>
                      <p className="muted" style={{ fontSize: 12, margin: 0 }}>{application.user.profile?.displayName} · {application.user.email} · {application.user.artistProfile?.city}</p>
                    </div>
                    <span className="muted" style={{ fontSize: 11 }}>Submitted {new Date(application.submittedAt).toLocaleDateString()}</span>
                  </div>
                  <p style={{ fontSize: 13, lineHeight: 1.6 }}>{application.user.artistProfile?.bio || "No biography provided."}</p>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{(application.user.artistProfile?.genres ?? []).map((genre) => <span className="genre" key={genre}>{genre}</span>)}</div>
                  <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 12, marginTop: 14 }}>
                    {application.user.artistProfile?.instagramUrl && <a href={application.user.artistProfile.instagramUrl} target="_blank" rel="noreferrer">Instagram ↗</a>}
                    {application.user.artistProfile?.spotifyUrl && <a href={application.user.artistProfile.spotifyUrl} target="_blank" rel="noreferrer">Spotify ↗</a>}
                    {application.user.artistProfile?.youtubeUrl && <a href={application.user.artistProfile.youtubeUrl} target="_blank" rel="noreferrer">YouTube ↗</a>}
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 18 }}>
                    <button className="primary" disabled={!!busy} onClick={() => void review(application.id, "APPROVE")}>{busy === application.id + "APPROVE" ? "Approving…" : "Approve artist"}</button>
                    <button className="secondary" disabled={!!busy} onClick={() => void review(application.id, "REQUEST_INFORMATION")}>Request information</button>
                    <button className="secondary" disabled={!!busy} onClick={() => void review(application.id, "REJECT")}>Reject</button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
