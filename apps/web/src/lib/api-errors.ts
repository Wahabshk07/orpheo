export type ApiErrorPayload = {
  statusCode?: number;
  code?: string;
  message?: unknown;
  details?: unknown;
  requestId?: string;
};

const STATUS_MESSAGES: Record<number, string> = {
  400: "Please check the information and try again.",
  401: "Your session has expired. Please sign in again.",
  403: "You do not have permission to do that.",
  404: "We couldn't find what you requested.",
  409: "This has changed since you last viewed it. Refresh and try again.",
  413: "This file or request is too large.",
  422: "Some information needs your attention.",
  429: "You're doing that a little too quickly. Please wait and try again.",
  500: "Something went wrong on our side. Please try again.",
  502: "The service is temporarily unavailable. Please try again shortly.",
  503: "The service is temporarily unavailable. Please try again shortly.",
  504: "The request took too long. Please try again.",
};

const CODE_MESSAGES: Record<string, string> = {
  ARTIST_APPLICATION_PENDING: "Your artist application is still under review.",
  ARTIST_ACCESS_SUSPENDED: "Artist Studio access is currently suspended.",
  NOT_AN_ARTIST_YET: "Your account does not have Artist Studio access yet.",
  VALIDATION_ERROR: STATUS_MESSAGES[400],
  RATE_LIMITED: STATUS_MESSAGES[429],
};

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly details?: unknown;

  constructor(message: string, options: { status?: number; code?: string; requestId?: string; details?: unknown } = {}) {
    super(message);
    this.name = "ApiRequestError";
    this.status = options.status ?? 0;
    this.code = options.code ?? "REQUEST_FAILED";
    this.requestId = options.requestId;
    this.details = options.details;
  }
}

export async function readApiResponse<T>(response: Response): Promise<T> {
  const raw = response.status === 204 ? "" : await response.text();
  let payload: ApiErrorPayload | null = null;

  if (raw) {
    try {
      payload = JSON.parse(raw) as ApiErrorPayload;
    } catch {
      if (response.ok) {
        throw new ApiRequestError("The service returned an invalid response.", {
          status: response.status,
          code: "INVALID_RESPONSE",
          requestId: response.headers.get("x-request-id") ?? undefined,
        });
      }
    }
  }

  if (!response.ok) {
    const nested = payload?.message && typeof payload.message === "object" && !Array.isArray(payload.message)
      ? payload.message as { code?: string; message?: unknown }
      : null;
    const code = typeof payload?.code === "string" ? payload.code : nested?.code ?? "REQUEST_FAILED";
    const rawMessage = nested?.message ?? payload?.message;
    const requestId = response.headers.get("x-request-id") ?? payload?.requestId;
    const status = response.status;
    const message =
      CODE_MESSAGES[code] ??
      (status >= 500 ? STATUS_MESSAGES[status] ?? STATUS_MESSAGES[500] :
        status === 400 && Array.isArray(rawMessage) ? STATUS_MESSAGES[400] :
        typeof rawMessage === "string" ? rawMessage :
        STATUS_MESSAGES[status] ?? "We couldn't complete that request. Please try again.");

    throw new ApiRequestError(message, {
      status,
      code,
      requestId: requestId ?? undefined,
      details: status === 400 || status === 422 ? payload?.details ?? rawMessage : undefined,
    });
  }

  if (response.status === 204 || !raw) return undefined as T;
  return payload as T;
}

export function getUserErrorMessage(error: unknown, fallback = "We couldn't complete that request. Please try again.") {
  if (error instanceof ApiRequestError) return error.message;
  if (error instanceof DOMException && error.name === "AbortError") return "The request was cancelled.";
  if (error instanceof Error && error.name === "TimeoutError") return "The request took too long. Check your connection and try again.";
  if (error instanceof TypeError) return "Couldn't connect. Check your internet connection and try again.";
  return fallback;
}
