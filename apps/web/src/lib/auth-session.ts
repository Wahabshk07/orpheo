import { ApiRequestError, readApiResponse } from "@/lib/api-errors";

export type SessionUser = {
  id: string;
  email: string;
  profile: { displayName: string; avatarUrl: string | null } | null;
};
export type AuthSession = { accessToken: string; user: SessionUser };

let accessToken: string | null = null;
let user: SessionUser | null = null;
let sessionVersion = 0;
let refreshInFlight: Promise<AuthSession | null> | null = null;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}
function currentSession(): AuthSession | null {
  return accessToken && user ? { accessToken, user } : null;
}
export function getAccessToken() {
  return accessToken;
}
export function getSessionUser() {
  return user;
}
export function subscribeSession(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function setSession(session: AuthSession) {
  sessionVersion += 1;
  accessToken = session.accessToken;
  user = session.user;
  notify();
}
export function clearSession() {
  sessionVersion += 1;
  accessToken = null;
  user = null;
  notify();
}

export async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}, timeoutMs = 15_000) {
  const controller = new AbortController();
  let timedOut = false;
  const abortFromCaller = () => controller.abort(init.signal?.reason);
  if (init.signal?.aborted) abortFromCaller();
  else init.signal?.addEventListener("abort", abortFromCaller, { once: true });
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException("Request timed out", "TimeoutError"));
  }, timeoutMs);

  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (error) {
    if (timedOut) {
      throw new ApiRequestError("The service took too long to respond. Please try again.", {
        code: "REQUEST_TIMEOUT",
      });
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    init.signal?.removeEventListener("abort", abortFromCaller);
  }
}

export function refreshSession(): Promise<AuthSession | null> {
  if (!refreshInFlight) {
    const versionAtStart = sessionVersion;
    refreshInFlight = (async () => {
      try {
        const response = await fetchWithTimeout(
          "/api/bff/auth/refresh",
          { method: "POST", credentials: "same-origin", cache: "no-store" },
          10_000,
        );
        if (versionAtStart !== sessionVersion) return currentSession();
        if (response.status === 401) {
          clearSession();
          return null;
        }
        const session = await readApiResponse<AuthSession>(response);
        if (versionAtStart !== sessionVersion) return currentSession();
        if (!session?.accessToken || !session.user) {
          throw new ApiRequestError("We couldn't verify your session. Please sign in again.", {
            status: response.status,
            code: "INVALID_SESSION_RESPONSE",
          });
        }
        setSession(session);
        return session;
      } catch (error) {
        if (versionAtStart !== sessionVersion) return currentSession();
        throw error;
      }
    })().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

function canReplay(init: RequestInit) {
  const method = (init.method ?? "GET").toUpperCase();
  return ["GET", "HEAD", "OPTIONS", "PUT", "DELETE", "POST", "PATCH"].includes(method) &&
    (init.body === undefined || init.body === null || typeof init.body === "string" ||
      init.body instanceof URLSearchParams || init.body instanceof Blob ||
      init.body instanceof FormData || init.body instanceof ArrayBuffer);
}

export async function authenticatedFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
  token?: string | null,
): Promise<Response> {
  const current = token ?? accessToken;
  const send = (bearer: string | null) => {
    const headers = new Headers(init.headers);
    if (bearer) headers.set("Authorization", `Bearer ${bearer}`);
    return fetchWithTimeout(input, {
      ...init,
      headers,
      cache: init.cache ?? "no-store",
    }, 20_000);
  };

  const response = await send(current);
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  if (
    response.status !== 401 ||
    !canReplay(init) ||
    url.includes("/auth/refresh") ||
    init.signal?.aborted
  ) {
    return response;
  }

  const refreshed = await refreshSession();
  if (!refreshed) return response;

  const retried = await send(refreshed.accessToken);
  if (retried.status === 401) clearSession();
  return retried;
}
