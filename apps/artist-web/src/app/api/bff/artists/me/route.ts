import { NextRequest, NextResponse } from "next/server";

const API_URL = (process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/$/, "");

async function proxy(request: NextRequest, method: "GET" | "PATCH") {
  const origin = request.headers.get("origin");
  if ((origin && origin !== request.nextUrl.origin) || request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ code: "INVALID_ORIGIN", message: "Invalid request origin" }, { status: 403 });
  }
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return NextResponse.json({ code: "UNAUTHORIZED", message: "Authentication required" }, { status: 401 });
  }

  let body: string | undefined;
  if (method === "PATCH") {
    try {
      body = JSON.stringify(await request.json());
    } catch {
      return NextResponse.json({ code: "INVALID_JSON", message: "Please check the submitted profile details." }, { status: 400 });
    }
  }

  try {
    const requestId = request.headers.get("x-request-id");
    const upstream = await fetch(`${API_URL}/api/v1/artists/me`, {
      method,
      headers: {
        Accept: "application/json",
        Authorization: authorization,
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(requestId ? { "x-request-id": requestId } : {}),
      },
      ...(body ? { body } : {}),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const raw = await upstream.text();
    let data: unknown = null;
    if (raw) {
      try {
        data = JSON.parse(raw) as unknown;
      } catch {
        return NextResponse.json({ code: "UPSTREAM_INVALID_RESPONSE", message: "Artist service returned an invalid response." }, { status: 502 });
      }
    }
    return NextResponse.json(data, {
      status: upstream.status,
      headers: {
        "Cache-Control": "no-store, private",
        ...(upstream.headers.get("x-request-id") ? { "x-request-id": upstream.headers.get("x-request-id")! } : {}),
      },
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return NextResponse.json({
      code: timedOut ? "UPSTREAM_TIMEOUT" : "UPSTREAM_UNAVAILABLE",
      message: timedOut ? "Artist service took too long to respond." : "Artist service is temporarily unavailable.",
    }, { status: 503 });
  }
}

export function GET(request: NextRequest) {
  return proxy(request, "GET");
}

export function PATCH(request: NextRequest) {
  return proxy(request, "PATCH");
}
