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
  operatorNote: string | null;
  reviews: {
    action: string;
    note: string | null;
    createdAt: string;
    reviewerId: string;
    reviewer: { email: string; profile: { displayName: string } | null } | null;
  }[];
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

type ApplicationPage = {
  items: Application[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

const PAGE_SIZE = 20;

export default function OperatorPage() {
  const router = useRouter();
  const [items, setItems] = useState<Application[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [statusFilter, setStatusFilter] = useState("OPEN");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const fetchApplications = useCallback(async () => {
    const session = await refreshArtistSession();
    if (!session?.accessToken) throw new ArtistApiError("Your operator session has expired. Sign in again.", 401, "UNAUTHORIZED");
    const query = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (statusFilter !== "OPEN") query.set("status", statusFilter);
    if (search) query.set("search", search);
    return artistApiJson<ApplicationPage>(`/api/bff/operator/applications?${query}`, {
      headers: { Authorization: `Bearer ${session.accessToken}` },
    });
  }, [page, search, statusFilter]);

  useEffect(() => {
    let active = true;
    const initialize = async () => {
      try {
        const data = await fetchApplications();
        if (active) {
          setItems(data.items);
          setTotal(data.total);
          setTotalPages(data.totalPages);
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Unable to load applications. Please retry.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void initialize();
    return () => { active = false; };
  }, [fetchApplications]);

  async function review(applicationId: string, action: string, note?: string) {
    if (busy) return;
    setBusy(applicationId + action);
    setError("");
    try {
      await artistApiJson("/api/bff/operator/applications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ applicationId, action, ...(note ? { note } : {}) }),
      });
      const data = await fetchApplications();
      if (page > data.totalPages) {
        setPage(data.totalPages);
        return;
      }
      setItems(data.items);
      setTotal(data.total);
      setTotalPages(data.totalPages);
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
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "end", marginTop: 22 }}>
            <label htmlFor="application-filter" className="field" style={{ minWidth: 220, margin: 0 }}>
              <span className="eyebrow">FILTER BY STATUS</span>
              <select id="application-filter" value={statusFilter} onChange={(event) => { setLoading(true); setError(""); setStatusFilter(event.target.value); setPage(1); }} style={{ minHeight: 42, border: "1px solid var(--line)", borderRadius: 9, padding: "0 12px", background: "white", color: "var(--ink)" }}>
                <option value="OPEN">Pending and information requested</option>
                <option value="PENDING_REVIEW">Pending review</option>
                <option value="INFORMATION_REQUESTED">Information requested</option>
                <option value="APPROVED">Approved artists</option>
                <option value="SUSPENDED">Suspended artists</option>
                <option value="REJECTED">Rejected applications</option>
              </select>
            </label>
            <form onSubmit={(event) => {
              event.preventDefault();
              const nextSearch = searchInput.trim();
              if (nextSearch !== search || page !== 1) {
                setLoading(true);
                setError("");
                setSearch(nextSearch);
                setPage(1);
              }
            }} style={{ display: "flex", gap: 8, flex: "1 1 320px", maxWidth: 520 }}>
              <label htmlFor="application-search" className="field" style={{ flex: 1, margin: 0 }}>
                <span className="eyebrow">SEARCH APPLICATIONS</span>
                <input id="application-search" type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} maxLength={100} placeholder="Artist, email or city" />
              </label>
              <button className="secondary" type="submit" style={{ alignSelf: "end", minHeight: 42 }}>Search</button>
            </form>
          </div>
          {error && <p role="alert" style={{ color: "#b91c1c", fontSize: 13 }}>{error}</p>}
          {loading ? <p className="muted">Loading queue…</p> : items.length === 0 ? (
            <section className="panel" style={{ marginTop: 28 }}>
              <strong>{search || statusFilter !== "OPEN" ? "No applications match these filters." : "No applications waiting."}</strong>
              {!search && statusFilter === "OPEN" && <p className="muted" style={{ fontSize: 13 }}>New artist applications will appear here for review.</p>}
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
                  {application.operatorNote && <p className="muted" style={{ fontSize: 12, lineHeight: 1.6 }}>Latest operator note: {application.operatorNote}</p>}
                  {application.reviews.length > 0 && (
                    <section aria-label="Application review history" style={{ marginTop: 16 }}>
                      <div className="eyebrow">REVIEW HISTORY</div>
                      <ol style={{ display: "grid", gap: 10, margin: "10px 0 0", paddingLeft: 18 }}>
                        {application.reviews.map((review, index) => (
                          <li key={review.createdAt + review.action + index} style={{ paddingLeft: 4 }}>
                            <div style={{ fontSize: 12, fontWeight: 700 }}>{review.action.replaceAll("_", " ")}</div>
                            {review.note && <p className="muted" style={{ fontSize: 12, lineHeight: 1.6, margin: "4px 0" }}>{review.note}</p>}
                            <div className="muted" style={{ fontSize: 11 }}>Recorded by {review.reviewer?.profile?.displayName || review.reviewer?.email || review.reviewerId}</div>
                            <time className="muted" dateTime={review.createdAt} style={{ fontSize: 11 }}>{new Date(review.createdAt).toLocaleString()}</time>
                          </li>
                        ))}
                      </ol>
                    </section>
                  )}
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{(application.user.artistProfile?.genres ?? []).map((genre) => <span className="genre" key={genre}>{genre}</span>)}</div>
                  <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 12, marginTop: 14 }}>
                    {application.user.artistProfile?.instagramUrl && <a href={application.user.artistProfile.instagramUrl} target="_blank" rel="noreferrer">Instagram ↗</a>}
                    {application.user.artistProfile?.spotifyUrl && <a href={application.user.artistProfile.spotifyUrl} target="_blank" rel="noreferrer">Spotify ↗</a>}
                    {application.user.artistProfile?.youtubeUrl && <a href={application.user.artistProfile.youtubeUrl} target="_blank" rel="noreferrer">YouTube ↗</a>}
                  </div>
                  {(application.status === "PENDING_REVIEW" || application.status === "INFORMATION_REQUESTED") && (
                    <>
                      {application.status === "PENDING_REVIEW" && (
                        <div className="field" style={{ marginTop: 18 }}>
                          <label htmlFor={`note-${application.id}`}>Note for the artist (required when requesting information)</label>
                          <textarea id={`note-${application.id}`} value={notes[application.id] ?? ""} onChange={(event) => setNotes((current) => ({ ...current, [application.id]: event.target.value }))} maxLength={2000} placeholder="Explain what information is needed…" />
                        </div>
                      )}
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                        <button className="primary" disabled={!!busy} onClick={() => void review(application.id, "APPROVE")}>{busy === application.id + "APPROVE" ? "Approving…" : "Approve artist"}</button>
                        {application.status === "PENDING_REVIEW" && <button className="secondary" disabled={!!busy || (notes[application.id] ?? "").trim().length < 3} onClick={() => void review(application.id, "REQUEST_INFORMATION", notes[application.id])}>Request information</button>}
                        <button className="secondary" disabled={!!busy} onClick={() => void review(application.id, "REJECT")}>Reject</button>
                      </div>
                    </>
                  )}
                  {application.status === "APPROVED" && <button className="secondary" style={{ marginTop: 18 }} disabled={!!busy} onClick={() => void review(application.id, "SUSPEND")}>Suspend artist access</button>}
                  {application.status === "SUSPENDED" && <button className="primary" style={{ marginTop: 18 }} disabled={!!busy} onClick={() => void review(application.id, "RESTORE")}>Restore artist access</button>}
                </article>
              ))}
            </div>
          )}
          {!loading && total > 0 && (
            <nav aria-label="Application pages" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 22 }}>
              <span className="muted" style={{ fontSize: 12 }}>{total} application{total === 1 ? "" : "s"} · Page {page} of {totalPages}</span>
              <div style={{ display: "flex", gap: 8 }}>
                <button className="secondary" type="button" disabled={page <= 1} onClick={() => { setLoading(true); setError(""); setPage((current) => current - 1); }}>Previous</button>
                <button className="secondary" type="button" disabled={page >= totalPages} onClick={() => { setLoading(true); setError(""); setPage((current) => current + 1); }}>Next</button>
              </div>
            </nav>
          )}
        </main>
      </div>
    </div>
  );
}
