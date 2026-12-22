"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArtistApiError, artistApiJson, refreshArtistSession } from "@/lib/api-client";

type ArtistTrack = {
  id: string; title: string; artist: string | null; mimeType: string | null;
  fileSizeBytes: number | null; createdAt: string;
};

export default function ArtistCatalogPage() {
  const router = useRouter();
  const [tracks, setTracks] = useState<ArtistTrack[]>([]);
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const session = await refreshArtistSession();
        if (!session) { router.replace("/login"); return; }
        const data = await artistApiJson<ArtistTrack[]>("/api/bff/artists/tracks", {
          headers: { Authorization: `Bearer ${session.accessToken}` }, signal: controller.signal,
        });
        setTracks(data);
      } catch (cause) {
        if (controller.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : "Couldn't load your music.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [router]);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || !rightsConfirmed || uploading) return;
    setError(""); setSuccess(""); setUploading(true);
    try {
      const session = await refreshArtistSession();
      if (!session) { router.replace("/login"); return; }
      const form = new FormData();
      form.set("file", file); form.set("title", title.trim());
      form.set("artist", artist.trim()); form.set("licenseConfirmed", "true");
      const created = await artistApiJson<ArtistTrack>("/api/bff/artists/tracks", {
        method: "POST", headers: { Authorization: `Bearer ${session.accessToken}` }, body: form,
      });
      setTracks(current => [created, ...current]);
      setTitle(""); setArtist(""); setFile(null); setRightsConfirmed(false);
      const input = document.getElementById("artist-audio-file") as HTMLInputElement | null;
      if (input) input.value = "";
      setSuccess("Your audio file has been added to your private artist catalogue.");
    } catch (cause) {
      setError(cause instanceof ArtistApiError ? cause.message : "Upload failed. Please try again.");
    } finally { setUploading(false); }
  }

  return (
    <div className="artist-shell">
      <aside className="artist-sidebar">
        <Link href="/" className="artist-brand">orpheo</Link>
        <div><div className="eyebrow">YOUR WORKSPACE</div><nav className="artist-nav" style={{ marginTop: 12 }}>
          <Link href="/studio">Overview</Link><Link href="/studio/profile">Artist profile</Link>
          <Link className="active" href="/studio/catalog">My music</Link><Link href="/studio/music">Music studio</Link>
        </nav></div>
      </aside>
      <div className="artist-main">
        <header className="artist-topbar"><span className="muted" style={{ fontSize: 12 }}>Artist Studio / My music</span><span className="eyebrow">ORPHEO</span></header>
        <main className="artist-content">
          <div className="eyebrow">YOUR CATALOGUE</div>
          <h1 className="display" style={{ fontSize: 42, margin: "12px 0" }}>My music</h1>
          <p className="muted" style={{ fontSize: 14, lineHeight: 1.7, maxWidth: 620 }}>Upload original audio and keep your artist catalogue in one place. Files are private and accessible only through your authenticated artist account.</p>
          <section className="panel" style={{ marginTop: 28 }}>
            <h2 style={{ fontSize: 18, marginTop: 0 }}>Add a track</h2>
            <form onSubmit={upload} style={{ display: "grid", gap: 12 }}>
              <label style={{ display: "grid", gap: 6, fontSize: 12 }}>Track title<input required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} /></label>
              <label style={{ display: "grid", gap: 6, fontSize: 12 }}>Artist name<input maxLength={200} value={artist} onChange={e => setArtist(e.target.value)} /></label>
              <label style={{ display: "grid", gap: 6, fontSize: 12 }}>Audio file (MP3, WAV, FLAC or M4A; max 25 MB)<input id="artist-audio-file" required type="file" accept=".mp3,.wav,.flac,.m4a,audio/mpeg,audio/wav,audio/flac,audio/mp4" onChange={e => setFile(e.target.files?.[0] ?? null)} /></label>
              <label style={{ display: "flex", gap: 9, alignItems: "flex-start", fontSize: 12 }}><input type="checkbox" checked={rightsConfirmed} onChange={e => setRightsConfirmed(e.target.checked)} />I confirm I own this recording or have permission to upload and distribute it.</label>
              {error && <p role="alert" style={{ color: "var(--danger, #dc2626)", fontSize: 13 }}>{error}</p>}
              {success && <p role="status" style={{ color: "var(--success, #059669)", fontSize: 13 }}>{success}</p>}
              <button className="primary" disabled={!file || !title.trim() || !rightsConfirmed || uploading} type="submit">{uploading ? "Uploading…" : "Upload track"}</button>
            </form>
          </section>
          <section style={{ marginTop: 30 }}>
            <div className="eyebrow">UPLOADED TRACKS</div>
            {loading ? <p className="muted">Loading your catalogue…</p> : tracks.length ? <div style={{ display: "grid", gap: 10, marginTop: 14 }}>
              {tracks.map(track => <article className="panel" key={track.id} style={{ display: "flex", justifyContent: "space-between", gap: 14, flexWrap: "wrap" }}>
                <div><h3 style={{ fontSize: 15, margin: "0 0 5px" }}>{track.title}</h3><p className="muted" style={{ fontSize: 12, margin: 0 }}>{track.artist || "Artist not specified"} · {track.mimeType || "Audio"}{track.fileSizeBytes ? ` · ${(track.fileSizeBytes / 1024 / 1024).toFixed(1)} MB` : ""}</p></div>
                <span className="muted" style={{ fontSize: 11 }}>Private upload</span>
              </article>)}
            </div> : <div className="panel" style={{ marginTop: 14 }}><p className="muted" style={{ fontSize: 13, margin: 0 }}>Your catalogue is empty. Upload your first track to get started.</p></div>}
          </section>
        </main>
      </div>
    </div>
  );
}
