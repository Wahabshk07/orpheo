import { NextRequest, NextResponse } from "next/server";

const COOKIE = "orpheo_refresh";
const API_URL = process.env.API_INTERNAL_URL
  ?? process.env.NEXT_PUBLIC_API_URL
  ?? (process.env.NODE_ENV === "development"
    ? "http://localhost:4000"
    : "https://api-production-7a4c9033.up.railway.app");
const UPSTREAM_TIMEOUT_MS = 10_000;

function clearCookie(response: NextResponse) {
  response.cookies.set(COOKIE, "", {
    httpOnly: true, secure: process.env.NODE_ENV === "production",
    sameSite: "lax", path: "/api/bff/auth", maxAge: 0,
  });
}

function rotateCookie(response: NextResponse, upstream: Response) {
  const header = upstream.headers.get("set-cookie");
  const pair = header?.split(";")[0];
  const separator = pair?.indexOf("=") ?? -1;
  if (!pair || separator < 1) return;
  const value = pair.slice(separator + 1);
  const expires = header?.match(/expires=([^;]+)/i)?.[1];
  response.cookies.set(COOKIE, value, {
    httpOnly: true, secure: process.env.NODE_ENV === "production",
    sameSite: "lax", path: "/api/bff/auth",
    ...(expires ? { expires: new Date(expires) } : {}),
  });
}

function normalizeOrigin(value: string | null | undefined) {
  return value?.trim().replace(/\/$/, "") ?? "";
}

function trustedOrigins(request: NextRequest) {
  return new Set([
    request.nextUrl.origin,
    process.env.WEB_URL,
    ...(process.env.CORS_ORIGINS ?? "").split(","),
  ].map(normalizeOrigin).filter(Boolean));
}

async function readUpstream(upstream: Response): Promise<{ data: unknown; status: number }> {
  const raw = await upstream.text();
  if (!raw) return { data: null, status: upstream.status };
  try {
    return { data: JSON.parse(raw) as unknown, status: upstream.status };
  } catch {
    return {
      data: {
        code: "UPSTREAM_INVALID_RESPONSE",
        message: "Authentication service returned an invalid response. Please try again.",
      },
      status: upstream.ok ? 502 : upstream.status,
    };
  }
}

function requestHeaders(request: NextRequest): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const requestId = request.headers.get("x-request-id");
  if (requestId) headers["x-request-id"] = requestId;
  return headers;
}

function unavailable(error: unknown) {
  const timedOut = error instanceof Error && error.name === "TimeoutError";
  return NextResponse.json({
    code: timedOut ? "UPSTREAM_TIMEOUT" : "UPSTREAM_UNAVAILABLE",
    message: timedOut
      ? "Authentication is taking too long. Please try again."
      : "Authentication service is temporarily unavailable. Please try again.",
  }, { status: 503 });
}

export async function authProxy(request: NextRequest, action: "login" | "register" | "refresh" | "logout") {
  const origin = normalizeOrigin(request.headers.get("origin"));
  if (origin && !trustedOrigins(request).has(origin)) {
    return NextResponse.json({ code: "INVALID_ORIGIN", message: "Invalid request origin" }, { status: 403 });
  }

  const refreshToken = request.cookies.get(COOKIE)?.value;
  const headers = requestHeaders(request);
  let body: string | undefined;

  if (action === "login" || action === "register") {
    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return NextResponse.json({ code: "INVALID_JSON", message: "Please check the submitted information." }, { status: 400 });
    }
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(payload);
  } else if (refreshToken) {
    headers.Cookie = `${COOKIE}=${refreshToken}`;
  }

  try {
    const upstream = await fetch(`${API_URL}/api/v1/auth/${action}`, {
      method: "POST", headers, body, cache: "no-store",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    const result = await readUpstream(upstream);
    const response = NextResponse.json(result.data, {
      status: result.status,
      headers: {
        "Cache-Control": "no-store, private",
        ...(upstream.headers.get("x-request-id") ? { "x-request-id": upstream.headers.get("x-request-id")! } : {}),
      },
    });

    if (upstream.ok && result.status === upstream.status && action !== "logout") rotateCookie(response, upstream);
    // Do not clear on a failed refresh: a concurrent request may already have rotated this cookie.
    // The browser session is cleared on 401; logout and password reset explicitly clear the cookie.
    if (action === "logout") clearCookie(response);
    return response;
  } catch (error) {
    const response = unavailable(error);
    if (action === "logout") clearCookie(response);
    return response;
  }
}

export async function authActionProxy(request: NextRequest, action: "forgot-password" | "reset-password") {
  const origin = normalizeOrigin(request.headers.get("origin"));
  if (origin && !trustedOrigins(request).has(origin)) {
    return NextResponse.json({ code: "INVALID_ORIGIN", message: "Invalid request origin" }, { status: 403 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ code: "INVALID_JSON", message: "Please check the submitted information." }, { status: 400 });
  }

  try {
    const headers = requestHeaders(request);
    headers["Content-Type"] = "application/json";
    const upstream = await fetch(`${API_URL}/api/v1/auth/${action}`, {
      method: "POST", headers, body: JSON.stringify(payload), cache: "no-store",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    const result = await readUpstream(upstream);
    const response = NextResponse.json(result.data, {
      status: result.status,
      headers: {
        "Cache-Control": "no-store, private",
        ...(upstream.headers.get("x-request-id") ? { "x-request-id": upstream.headers.get("x-request-id")! } : {}),
      },
    });
    if (action === "reset-password" && upstream.ok && result.status === upstream.status) clearCookie(response);
    return response;
  } catch (error) {
    return unavailable(error);
  }
}
