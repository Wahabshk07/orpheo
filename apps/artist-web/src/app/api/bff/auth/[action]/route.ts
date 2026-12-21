import { NextRequest, NextResponse } from "next/server";

const API_URL = (process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/$/, "");
const COOKIE = "orpheo_artist_refresh";
const ACTIONS = new Set(["register", "login", "refresh", "logout", "verify-email", "resend-verification"]);
const UPSTREAM_TIMEOUT_MS = 10_000;

function cookieOptions(maxAge?: number) {
  return {
    httpOnly: true as const,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/api/bff/auth",
    ...(typeof maxAge === "number" ? { maxAge } : {}),
  };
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

export async function POST(request: NextRequest, context: { params: Promise<{ action: string }> }) {
  const { action } = await context.params;
  if (!ACTIONS.has(action)) return NextResponse.json({ code: "NOT_FOUND", message: "Not found" }, { status: 404 });

  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) {
    return NextResponse.json({ code: "INVALID_ORIGIN", message: "Invalid request origin" }, { status: 403 });
  }

  const refreshToken = request.cookies.get(COOKIE)?.value;
  const headers: Record<string, string> = {
    Accept: "application/json",
    Origin: request.nextUrl.origin,
  };
  const requestId = request.headers.get("x-request-id");
  if (requestId) headers["x-request-id"] = requestId;
  let body: string | undefined;

  if (["register", "login", "verify-email", "resend-verification"].includes(action)) {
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
    const upstream = await fetch(`${API_URL}/api/v1/artists/portal/${action}`, {
      method: "POST",
      headers,
      body,
      cache: "no-store",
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

    const cookieHeader = upstream.headers.get("set-cookie");
    const token = cookieHeader?.match(new RegExp(`${COOKIE}=([^;]+)`))?.[1];
    if (upstream.ok && result.status === upstream.status && token) {
      response.cookies.set(COOKIE, token, cookieOptions(60 * 60 * 24 * 30));
    }

    // A failed refresh can be a concurrent rotation loser; never erase a winner's new cookie.
    // Explicit logout clears the cookie. A 401 clears in-memory access state in the browser.
    if (action === "logout" || (action === "login" && !upstream.ok)) {
      response.cookies.set(COOKIE, "", cookieOptions(0));
    }
    return response;
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    const response = NextResponse.json({
      code: timedOut ? "UPSTREAM_TIMEOUT" : "UPSTREAM_UNAVAILABLE",
      message: timedOut
        ? "Authentication is taking too long. Please try again."
        : "Authentication service is temporarily unavailable. Please try again.",
    }, { status: 503 });
    if (action === "logout") response.cookies.set(COOKIE, "", cookieOptions(0));
    return response;
  }
}
