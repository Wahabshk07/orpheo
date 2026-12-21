"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArtistApiError, artistApiJson, refreshArtistSession } from "@/lib/api-client";

type ArtistProfile = {
  stageName: string;
  city: string;
  genres: string[];
  bio: string | null;
  instagramUrl: string | null;
  spotifyUrl: string | null;
  youtubeUrl: string | null;
};

export default function ArtistProfilePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<ArtistProfile | null>(null);
  const [stageName, setStageName] = useState("");
  const [city, setCity] = useState("");
  const [genres, setGenres] = useState("");
  const [bio, setBio] = useState("");
  const [instagramUrl, setInstagramUrl] = useState("");
  const [spotifyUrl, setSpotifyUrl] = useState("");
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const session = await refreshArtistSession();
        if (!session) {
          router.replace("/login");
          return;
        }
        if (session.portalRole === "OPERATOR" || session.portalRole === "ADMIN") {
          router.replace("/operator");
          return;
        }
        const data = await artistApiJson<ArtistProfile | null>("/api/bff/artists/me");
        if (!active) return;
        setProfile(data);
        setStageName(data?.stageName ?? "");
        setCity(data?.city ?? "");
        setGenres(data?.genres.join(", ") ?? "");
        setBio(data?.bio ?? "");
        setInstagramUrl(data?.instagramUrl ?? "");
        setSpotifyUrl(data?.spotifyUrl ?? "");
        setYoutubeUrl(data?.youtubeUrl ?? "");
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "We couldn't load your artist profile.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [router]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setSaved(false);
    setError("");
    try {
      const updated = await artistApiJson<ArtistProfile>("/api/bff/artists/me", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stageName,
          city,
          genres: genres.split(",").map((genre) => genre.trim()).filter(Boolean),
          bio,
          instagramUrl,
          spotifyUrl,
          youtubeUrl,
        }),
      });
      setProfile(updated);
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof ArtistApiError ? cause.message : "We couldn't save your profile. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="artist-shell">
      <aside className="artist-sidebar">
        <Link href="/" className="artist-brand">orpheo</Link>
        <div>
          <div className="eyebrow">YOUR WORKSPACE</div>
          <nav className="artist-nav" style={{ marginTop: 12 }}>
            <Link href="/studio">Overview</Link>
            <Link className="active" href="/studio/profile">Artist profile</Link>
            <Link href="/studio/music">Music studio</Link>
            <Link href="/studio/analytics">Analytics</Link>
          </nav>
        </div>
      </aside>
      <main className="artist-main">
        <header className="artist-topbar">
          <Link href="/studio" className="muted" style={{ fontSize: 12 }}>← Back to studio</Link>
          <span className="eyebrow">ORPHEO ARTIST</span>
        </header>
        <section className="artist-content" style={{ maxWidth: 760 }}>
          <div className="eyebrow">ARTIST IDENTITY</div>
          <h1 className="display" style={{ fontSize: 44, margin: "12px 0" }}>Your artist profile</h1>
          <p className="muted" style={{ fontSize: 14, lineHeight: 1.7 }}>Keep your public artist identity and links up to date.</p>
          {loading ? <p className="muted">Loading profile…</p> : (
            <form onSubmit={save} className="panel" style={{ display: "grid", gap: 18, marginTop: 28 }}>
              <div className="field">
                <label htmlFor="stageName">Artist / stage name</label>
                <input id="stageName" value={stageName} onChange={(event) => setStageName(event.target.value)} minLength={2} maxLength={80} required />
              </div>
              <div className="field">
                <label htmlFor="city">City</label>
                <input id="city" value={city} onChange={(event) => setCity(event.target.value)} minLength={2} maxLength={80} required />
              </div>
              <div className="field">
                <label htmlFor="genres">Genres</label>
                <input id="genres" value={genres} onChange={(event) => setGenres(event.target.value)} placeholder="Pop, Hip-hop, R&B" />
                <span className="muted" style={{ fontSize: 11 }}>Separate genres with commas. Up to 12 unique genres.</span>
              </div>
              <div className="field">
                <label htmlFor="bio">Artist bio</label>
                <textarea id="bio" value={bio} onChange={(event) => setBio(event.target.value)} maxLength={500} placeholder="Tell listeners about your sound and story." />
              </div>
              <div className="field">
                <label htmlFor="instagram">Instagram URL</label>
                <input id="instagram" type="url" value={instagramUrl} onChange={(event) => setInstagramUrl(event.target.value)} maxLength={2048} placeholder="https://instagram.com/yourname" />
              </div>
              <div className="field">
                <label htmlFor="spotify">Spotify artist URL</label>
                <input id="spotify" type="url" value={spotifyUrl} onChange={(event) => setSpotifyUrl(event.target.value)} maxLength={2048} placeholder="https://open.spotify.com/artist/…" />
              </div>
              <div className="field">
                <label htmlFor="youtube">YouTube channel URL</label>
                <input id="youtube" type="url" value={youtubeUrl} onChange={(event) => setYoutubeUrl(event.target.value)} maxLength={2048} placeholder="https://youtube.com/@yourname" />
              </div>
              {error && <p role="alert" style={{ color: "#b91c1c", fontSize: 13 }}>{error}</p>}
              {saved && <p role="status" style={{ color: "var(--green)", fontSize: 13 }}>Your artist profile has been saved.</p>}
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button className="primary" type="submit" disabled={saving}>{saving ? "Saving…" : "Save profile"}</button>
                <Link className="secondary" href="/studio" style={{ display: "inline-flex", alignItems: "center" }}>Cancel</Link>
              </div>
            </form>
          )}
        </section>
      </main>
    </div>
  );
}
