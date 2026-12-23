import { NextRequest, NextResponse } from "next/server";

const API_URL = (process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/$/, "");

function allowed(request: NextRequest) {
  const origin = request.headers.get("origin");
  return (!origin || origin === request.nextUrl.origin) && request.headers.get("sec-fetch-site") !== "cross-site";
}

function token(request: NextRequest) {
  const value = request.headers.get("authorization");
  return value?.startsWith("Bearer ") ? value : null;
}

async function proxy(request: NextRequest, path: string, init: RequestInit = {}) {
  try {
    const authorization = token(request);
    if (!authorization) return NextResponse.json({ code: "UNAUTHORIZED", message: "Authentication required." }, { status: 401 });
    const response = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        Accept: "application/json",
        Authorization: authorization,
        ...(request.headers.get("x-request-id") ? { "x-request-id": request.headers.get("x-request-id")! } : {}),
        ...init.headers,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const raw = await response.text();
    let data: unknown = null;
    if (raw) {
      try {
        data = JSON.parse(raw) as unknown;
      } catch {
        return NextResponse.json({ code: "UPSTREAM_INVALID_RESPONSE", message: "Operator service returned an invalid response." }, { status: 502 });
      }
    }
    return NextResponse.json(data, {
      status: response.status,
      headers: {
        "Cache-Control": "no-store, private",
        ...(response.headers.get("x-request-id") ? { "x-request-id": response.headers.get("x-request-id")! } : {}),
      },
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return NextResponse.json({
      code: timedOut ? "UPSTREAM_TIMEOUT" : "UPSTREAM_UNAVAILABLE",
      message: timedOut ? "Operator service took too long to respond." : "Operator service is temporarily unavailable.",
    }, { status: 503 });
  }
}

export async function GET(request: NextRequest) {
  if (!allowed(request)) return NextResponse.json({ code: "INVALID_ORIGIN", message: "Request blocked." }, { status: 403 });
  const query = new URLSearchParams();
  for (const key of ["status", "search", "page", "pageSize"]) {
    const value = request.nextUrl.searchParams.get(key);
    if (value !== null) query.set(key, value);
  }
  const queryString = query.toString();
  return proxy(request, `/api/v1/artists/operator/applications${queryString ? `?${queryString}` : ""}`);
}

export async function PATCH(request: NextRequest) {
  if (!allowed(request)) return NextResponse.json({ code: "INVALID_ORIGIN", message: "Request blocked." }, { status: 403 });
  const body = await request.json().catch(() => null) as { applicationId?: string; action?: string; note?: string } | null;
  if (!body?.applicationId || !/^[0-9a-f-]{36}$/i.test(body.applicationId) || !["APPROVE", "REJECT", "REQUEST_INFORMATION", "SUSPEND", "RESTORE"].includes(body.action ?? "")) {
    return NextResponse.json({ code: "VALIDATION_ERROR", message: "Invalid review request." }, { status: 400 });
  }
  return proxy(request, `/api/v1/artists/operator/applications/${body.applicationId}/review`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: body.action, note: body.note }),
  });
}
