"use client";

import Script from "next/script";
import { useCallback, useEffect, useRef, useState } from "react";
import { getExpectedPlaybackPositionMs, getServerClockOffset } from "@/lib/room-playback";

type Player = {
  loadVideoById(video: { videoId: string; startSeconds: number }): void;
  cueVideoById(video: { videoId: string; startSeconds: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  getCurrentTime(): number;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  destroy(): void;
};
type PlayerStateEvent = { data: number };
type Props = { videoId: string; status: "PLAYING" | "PAUSED" | "STOPPED"; positionMs: number; anchorAt: string; version: number; serverNow?: number; onEnded: () => void };
type YouTubeApi = { Player: new (element: HTMLElement, options: Record<string, unknown>) => Player };
declare global {
  interface Window {
    YT?: YouTubeApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

function isYouTubeApiReady() {
  return typeof window !== "undefined" && typeof window.YT?.Player === "function";
}

export function YouTubeRoomPlayer({ videoId, status, positionMs, anchorAt, version, serverNow, onEnded }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const player = useRef<Player | null>(null);
  const loadedVideo = useRef("");
  const [ready, setReady] = useState(false);
  const serverOffsetRef = useRef(0);

  const createPlayer = useCallback(() => {
    if (!isYouTubeApiReady() || !container.current || player.current) return;
    player.current = new window.YT!.Player(container.current, {
      width: "100%", height: "100%", videoId,
      playerVars: { controls: 0, playsinline: 1, origin: window.location.origin },
      events: { onReady: () => setReady(true), onStateChange: (event: PlayerStateEvent) => { if (event.data === 0) onEnded(); } },
    });
  }, [onEnded, videoId]);

  useEffect(() => {
    serverOffsetRef.current = serverNow === undefined ? 0 : getServerClockOffset(serverNow);
  }, [serverNow]);

  const targetTime = useCallback(
    () =>
      getExpectedPlaybackPositionMs(
        { positionMs, status, anchorAt, playbackRate: 1 },
        Date.now(),
        serverOffsetRef.current,
      ) / 1000,
    [anchorAt, positionMs, status],
  );

  useEffect(() => {
    if (isYouTubeApiReady()) {
      createPlayer();
      return;
    }

    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      createPlayer();
    };

    return () => {
      if (window.onYouTubeIframeAPIReady) {
        window.onYouTubeIframeAPIReady = previous;
      }
    };
  }, [createPlayer]);

  useEffect(() => {
    const instance = player.current;
    if (!ready || !instance) return;
    const seconds = targetTime();
    if (loadedVideo.current !== videoId) {
      loadedVideo.current = videoId;
      (status === "PLAYING" ? instance.loadVideoById : instance.cueVideoById).call(instance, { videoId, startSeconds: seconds });
    } else if (status === "PLAYING") {
      if (Math.abs(instance.getCurrentTime() - seconds) > 1.5) instance.seekTo(seconds, true);
      instance.playVideo();
    } else {
      instance.pauseVideo();
      if (Math.abs(instance.getCurrentTime() - seconds) > 1.5) instance.seekTo(seconds, true);
    }
  }, [ready, status, targetTime, videoId, version]);

  useEffect(() => {
    if (!ready || status !== "PLAYING") return;
    const interval = window.setInterval(() => {
      const instance = player.current;
      if (instance && Math.abs(instance.getCurrentTime() - targetTime()) > 1.5) instance.seekTo(targetTime(), true);
    }, 5000);
    return () => window.clearInterval(interval);
  }, [ready, status, targetTime]);

  useEffect(() => () => { player.current?.destroy(); player.current = null; }, []);

  return <section className="mt-6 min-w-0 overflow-hidden rounded-2xl border border-border bg-muted p-3 sm:p-4">
    <p className="mb-3 truncate text-xs font-semibold tracking-widest text-muted-foreground">YOUTUBE · OFFICIAL PLAYER</p>
    <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black [&>iframe]:!absolute [&>iframe]:!inset-0 [&>iframe]:!h-full [&>iframe]:!w-full" ref={container} />
    <Script src="https://www.youtube.com/iframe_api" strategy="afterInteractive" onReady={createPlayer} />
  </section>;
}
