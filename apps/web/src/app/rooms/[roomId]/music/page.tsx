"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Disc3 } from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { useAuth } from "@/components/auth-provider";
import { YouTubeRoomPlayer } from "@/components/youtube-room-player";
import { useRoomMusicPage } from "@/features/room-music/hooks/use-room-music-page";
import { MusicLibraryPanel } from "@/features/room-music/components/music-library-panel";
import { SharedQueuePanel } from "@/features/room-music/components/shared-queue-panel";
import { RoomChatPanel } from "@/features/room-music/components/room-chat-panel";
import { MusicUploadForm } from "@/features/room-music/components/music-upload-form";

export default function RoomMusicPage() {
  const { roomId } = useParams<{ roomId: string }>();
  const { accessToken, loading } = useAuth();
  const music = useRoomMusicPage(roomId, accessToken, loading);
  const {
    tracks,
    queue,
    query,
    setQuery,
    busy,
    error,
    liveError,
    connected,
    onlineCount,
    playing,
    playbackState,
    messages,
    currentTrack,
    notifyTrackEnded,
    uploadTrack,
    addTrack,
    removeTrack,
    voteForTrack,
    controlPlayback,
    sendRoomMessage,
  } = music;

  return (
    <main className="mx-auto min-h-screen max-w-[1400px] px-5 pb-16 sm:px-8 lg:px-12">
      <SiteHeader />
      <section className="mx-auto min-w-0 max-w-5xl py-6 sm:py-10">
        <Link
          href={`/rooms/${roomId}`}
          className="inline-flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft size={14} /> Back to room
        </Link>

        <div className="mt-6 flex min-w-0 flex-wrap items-end justify-between gap-4 sm:mt-8">
          <div>
            <p className="text-xs font-semibold tracking-[.18em] text-primary">
              THE SOUNDTRACK
            </p>
            <h1 className="mt-2 max-w-full break-words text-3xl font-semibold tracking-tight sm:text-4xl">
              Room music
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Find a track, add it to the queue, and listen together.
            </p>
          </div>
          <span className="rounded-full border border-border px-3 py-2 text-xs text-muted-foreground">
            <Disc3 className="mr-2 inline" size={14} />
            {queue.length} queued
          </span>
        </div>

        {(error || liveError) && (
          <div
            role="alert"
            className="mt-6 rounded-xl border border-destructive/20 bg-destructive/10 p-4 text-sm text-destructive"
          >
            <p>{error || liveError}</p>
            <button
              type="button"
              className="mt-3 text-xs font-semibold underline underline-offset-4"
              onClick={() => window.location.reload()}
            >
              Retry connection
            </button>
          </div>
        )}
        <p className="mt-3 text-xs text-muted-foreground" aria-live="polite">
          {accessToken && !connected ? "Connecting to the live room…" : `${onlineCount} listening now`}
        </p>

        {currentTrack?.provider === "YOUTUBE" &&
          playbackState &&
          playbackState.status !== "STOPPED" &&
          currentTrack.providerTrackId && (
            <YouTubeRoomPlayer
              videoId={currentTrack.providerTrackId}
              status={playbackState.status}
              positionMs={playbackState.positionMs}
              anchorAt={playbackState.anchorAt}
              version={playbackState.version}
              serverNow={playbackState.serverNow}
              onEnded={notifyTrackEnded}
            />
          )}

        <div className="mt-6 grid min-w-0 gap-6 lg:mt-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,.9fr)]">
          <MusicLibraryPanel
            tracks={tracks}
            query={query}
            busy={busy}
            onQueryChange={setQuery}
            onAdd={(trackId) => void addTrack(trackId)}
          />

          <div className="min-w-0 space-y-6">
            <SharedQueuePanel
              queue={queue}
              playing={playing}
              busy={busy}
              playbackState={playbackState}
              onPlayback={(action, trackId) => void controlPlayback(action, trackId)}
              onVote={(itemId, value) => void voteForTrack(itemId, value)}
              onRemove={(itemId) => void removeTrack(itemId)}
            />
            <RoomChatPanel messages={messages} onSendMessage={sendRoomMessage} />
            <MusicUploadForm busy={busy} onUpload={uploadTrack} />
          </div>
        </div>

        <p className="mt-6 text-xs leading-5 text-muted-foreground">
          YouTube plays in its official visible player. Spotify opens in Spotify
          and is not synchronized.
        </p>
      </section>
    </main>
  );
}
