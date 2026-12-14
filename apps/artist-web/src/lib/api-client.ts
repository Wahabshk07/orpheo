export class ArtistApiError extends Error {
  constructor(
    message: string,
    readonly status = 0,
    readonly code = "REQUEST_FAILED",
    readonly requestId?: string,
  ) {
    super(message);
    this.name = "ArtistApiError";
  }
}

type ArtistSession = { accessToken: string; portalRole?: string };

let accessToken: string | null = null;
let sessionVersion = 0;
let refreshInFlight: Promise<ArtistSession | null> | null = null;

function safeMessage(status: number, payload: unknown) {
  const body = payload && typeof payload === "object"
    ? payload as { message?: unknown; code?: string }
    : null;
  const nested = body?.message && typeof body.message === "object"
    ? body.message as { message?: unknown; code?: string }
    : null;
  const code = nested?.code ?? body?.code;
  if (code === "ARTIST_APPLICATION_PENDING") return "Your artist application is still under review.";
  if (code === "ARTIST_ACCESS_SUSPENDED") return "Artist Studio access is currently suspended.";
  if (code === "NOT_AN_ARTIST_YET") return "Your account does not have Artist Studio access yet.";
  if (status >= 500) return "The service is temporarily unavailable. Please try again shortly.";
  const message = nested?.message ?? body?.message;
  if (Array.isArray(message)) return "Please check the submitted information and try again.";
  if (typeof message === "string") return message;
  if (status === 401) return "Your session has expired. Please sign in again.";
  if (status === 403) return "You do not have permission to perform this action.";
  if (status === 429) return "Too many requests. Please wait and try again.";
  return "We couldn't complete that request. Please try again.";
}

async function readResponse<T>(response: Response): Promise<T> {
  const raw = response.status === 204 ? "" : await response.text();
  let payload: unknown = null;
  if (raw) {
    try {
      payload = JSON.parse(raw) as unknown;
    } catch {
      if (response.ok) throw new ArtistApiError("The service returned an invalid response.", response.status, "INVALID_RESPONSE");
    }
  }
  if (!response.ok) {
    const body = payload && typeof payload === "object" ? payload as { code?: string; requestId?: string; message?: unknown } : null;
    const nested = body?.message && typeof body.message === "object" ? body.message as { code?: string } : null;
    throw new ArtistApiError(
      safeMessage(response.status, payload),
      response.status,
      body?.code ?? nested?.code ?? "REQUEST_FAILED",
      response.headers.get("x-request-id") ?? body?.requestId,
    );
  }
  return payload as T;
}

async function fetchTimed(input: RequestInfo | URL, init: RequestInit = {}, timeoutMs = 15_000) {
  const controller = new AbortController();
  let timedOut = false;
  const abort = () => controller.abort(init.signal?.reason);
  if (init.signal?.aborted) abort();
  else init.signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (error) {
    if (timedOut) throw new ArtistApiError("The request took too long. Check your connection and try again.", 0, "REQUEST_TIMEOUT");
    if (error instanceof TypeError) throw new ArtistApiError("Couldn't connect. Check your internet connection and try again.", 0, "NETWORK_ERROR");
    throw error;
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener("abort", abort);
  }
}

export async function refreshArtistSession(): Promise<ArtistSession | null> {
  if (!refreshInFlight) {
    const versionAtStart = sessionVersion;
    refreshInFlight = (async () => {
      try {
        const response = await fetchTimed("/api/bff/auth/refresh", {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
        }, 10_000);
        if (versionAtStart !== sessionVersion) return accessToken ? { accessToken } : null;
        if (response.status === 401) {
          accessToken = null;
          sessionVersion += 1;
          return null;
        }
        const session = await readResponse<ArtistSession>(response);
        if (versionAtStart !== sessionVersion) return accessToken ? { accessToken } : null;
        if (!session?.accessToken) throw new ArtistApiError("We couldn't verify your session. Please sign in again.", response.status, "INVALID_SESSION");
        accessToken = session.accessToken;
        return session;
      } catch (error) {
        if (versionAtStart !== sessionVersion) return accessToken ? { accessToken } : null;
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
    (init.body == null || typeof init.body === "string" || init.body instanceof URLSearchParams ||
      init.body instanceof Blob || init.body instanceof FormData || init.body instanceof ArrayBuffer);
}

export async function artistApiFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
  refreshOn401 = true,
): Promise<Response> {
  const send = (token: string | null) => {
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return fetchTimed(input, { ...init, headers, cache: init.cache ?? "no-store" });
  };
  const response = await send(accessToken);
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  if (!refreshOn401 || response.status !== 401 || !canReplay(init) || url.includes("/auth/refresh") || init.signal?.aborted) return response;

  const session = await refreshArtistSession();
  if (!session) return response;
  const retried = await send(session.accessToken);
  if (retried.status === 401) clearArtistSession();
  return retried;
}

export async function artistApiJson<T>(
  input: RequestInfo | URL,
  init: RequestInit = {},
  refreshOn401 = true,
): Promise<T> {
  return readResponse<T>(await artistApiFetch(input, init, refreshOn401));
}

export function clearArtistSession() {
  sessionVersion += 1;
  accessToken = null;
}
