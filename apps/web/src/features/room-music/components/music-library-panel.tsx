"use client";

import { Disc3, Music2, Plus, Search } from "lucide-react";
import type { MusicTrack } from "../types";

type MusicLibraryPanelProps = {
  tracks: MusicTrack[];
  query: string;
  busy: boolean;
  onQueryChange: (query: string) => void;
  onAdd: (trackId: string) => void;
};

export function MusicLibraryPanel({
  tracks,
  query,
  busy,
  onQueryChange,
  onAdd,
}: MusicLibraryPanelProps) {
  return (
    <section className="min-w-0 overflow-hidden rounded-2xl border border-border bg-muted p-4 sm:p-5">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold">
          <Search size={16} className="text-orange-300" /> Music library
        </h2>
        <span className="max-w-full truncate text-[10px] tracking-widest text-muted-foreground">
          AUDIUS · YOUTUBE · UPLOADS
        </span>
      </div>

      <div className="relative mt-5">
        <Search size={15} className="absolute left-3 top-3.5 text-muted-foreground" />
        <input
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="Search tracks or artists"
          aria-label="Search tracks or artists"
          className="w-full rounded-xl border border-border bg-black/20 py-3 pl-10 pr-4 text-sm outline-none focus:border-orange-400/50"
        />
      </div>

      <div className="mt-4 divide-y divide-white/[.07]">
        {tracks.map((track) => (
          <div key={track.id} className="flex min-w-0 flex-wrap items-center gap-3 py-3 sm:flex-nowrap">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-orange-400/30 to-rose-950/70">
              <Music2 size={17} />
            </div>
            <div className="min-w-0 flex-1 basis-[calc(100%-3.25rem)] sm:basis-auto">
              <p className="truncate text-sm font-medium">{track.title}</p>
              <p className="mt-1 truncate text-xs text-muted-foreground">
                {track.artist || (track.provider === "UPLOAD" ? "Your upload" : "Royalty-free catalog")}
                {" · "}
                {track.provider.replace("_", " ")}
              </p>
            </div>
            {track.provider === "SPOTIFY" ? (
              <a
                href={`https://open.spotify.com/track/${track.providerTrackId}`}
                target="_blank"
                rel="noreferrer"
                className="rounded-full border border-border px-3 py-2 text-xs text-emerald-300 hover:bg-white/5"
              >
                Open Spotify
              </a>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => onAdd(track.id)}
                aria-label={`Add ${track.title} to queue`}
                className="rounded-full border border-border p-2 text-orange-300 hover:bg-white/5 disabled:opacity-40"
              >
                <Plus size={16} />
              </button>
            )}
          </div>
        ))}
        {!tracks.length && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            <Disc3 className="mb-2 inline" size={16} />
            <br />
            No tracks found yet. Upload music you have rights to use.
          </p>
        )}
      </div>
    </section>
  );
}
