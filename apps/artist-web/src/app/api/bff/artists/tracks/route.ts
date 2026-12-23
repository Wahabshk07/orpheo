import { NextRequest, NextResponse } from "next/server";

const API_URL = (process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/$/, "");

async function proxy(request: NextRequest, method: "GET" | "POST") {
  const origin = request.headers.get("origin");
  if ((origin && origin !== request.nextUrl.origin) || request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ code: "INVALID_ORIGIN", message: "Invalid request origin" }, { status: 403 });
  }
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return NextResponse.json({ code: "UNAUTHORIZED", message: "Authentication required" }, { status: 401 });
  }

  try {
    const headers = new Headers({ Accept: "application/json", Authorization: authorization });
    const requestId = request.headers.get("x-request-id");
    if (requestId) headers.set("x-request-id", requestId);
    let body: FormData | undefined;
    if (method === "POST") {
      try {
        body = await request.formData();
      } catch {
        return NextResponse.json({ code: "INVALID_FORM", message: "Choose an audio file and try again." }, { status: 400 });
      }
    }
    const upstream = await fetch(`${API_URL}/api/v1/artists/me/tracks`, {
      method, headers, ...(body ? { body } : {}), cache: "no-store", signal: AbortSignal.timeout(30_000),
    });
    const raw = await upstream.text();
    let data: unknown = null;
    if (raw) {
      try { data = JSON.parse(raw) as unknown; }
      catch { return NextResponse.json({ code: "UPSTREAM_INVALID_RESPONSE", message: "Music service returned an invalid response." }, { status: 502 }); }
    }
    return NextResponse.json(data, {
      status: upstream.status,
      headers: { "Cache-Control": "no-store, private", ...(upstream.headers.get("x-request-id") ? { "x-request-id": upstream.headers.get("x-request-id")! } : {}) },
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return NextResponse.json({
      code: timedOut ? "UPSTREAM_TIMEOUT" : "UPSTREAM_UNAVAILABLE",
      message: timedOut ? "Audio upload took too long. Try a smaller file or check your connection." : "Music service is temporarily unavailable.",
    }, { status: 503 });
  }
}

export function GET(request: NextRequest) { return proxy(request, "GET"); }
export function POST(request: NextRequest) { return proxy(request, "POST"); }
