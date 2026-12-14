import { authenticatedFetch } from "@/lib/auth-session";
import { readApiResponse } from "@/lib/api-errors";
import type { MusicTrack } from "../types";

const API =
  process.env.NEXT_PUBLIC_API_URL ||
  (process.env.NODE_ENV === "development"
    ? "http://localhost:4000"
    : "https://api-production-7a4c9033.up.railway.app");

const SEARCH_CACHE_TTL = 30_000;
const EMPTY_SEARCH_CACHE_TTL = 5_000;
const searchCache = new Map<string, { expiresAt: number; tracks: MusicTrack[] }>();
const pendingSearches = new Map<string, Promise<MusicTrack[]>>();

export function clearMusicSearchCache(): void {
  searchCache.clear();
}

export function createMusicApiClient(accessToken: string | null) {
  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    if (!accessToken) throw new Error("Please sign in to use the room music library.");

    const headers = new Headers(init.headers);
    const response = await authenticatedFetch(
      `${API}/api/v1/${path}`,
      {
        ...init,
        headers,
        credentials: "omit",
        cache: "no-store",
      },
      accessToken,
    );
    return readApiResponse<T>(response);
  }

  async function fetchTracks(search: string): Promise<MusicTrack[]> {
    if (!accessToken) return [];

    const query = search.trim();
    if (!query) return [];
    const key = `${accessToken}:${query.toLowerCase()}`;
    const cached = searchCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.tracks;

    const pending = pendingSearches.get(key);
    if (pending) return pending;

    const requestPromise = request<MusicTrack[]>(
      `music/tracks?q=${encodeURIComponent(query)}&limit=50`,
    )
      .then((tracks) => {
        searchCache.set(key, {
          tracks,
          expiresAt: Date.now() + (tracks.length ? SEARCH_CACHE_TTL : EMPTY_SEARCH_CACHE_TTL),
        });
        if (searchCache.size > 100) {
          const oldestKey = searchCache.keys().next().value;
          if (oldestKey) searchCache.delete(oldestKey);
        }
        return tracks;
      })
      .finally(() => pendingSearches.delete(key));

    pendingSearches.set(key, requestPromise);
    return requestPromise;
  }

  return { request, fetchTracks };
}
