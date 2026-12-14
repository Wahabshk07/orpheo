import { authenticatedFetch } from "@/lib/auth-session";
import { readApiResponse } from "@/lib/api-errors";

export type Room = {
  id: string;
  name: string;
  description: string | null;
  visibility: "PUBLIC" | "PRIVATE";
  capacity: number;
  memberCount: number;
  createdAt: string;
  host: { id: string; displayName: string | null; avatarUrl: string | null };
};

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ||
  (process.env.NODE_ENV === "development"
    ? "http://localhost:4000"
    : "https://api-production-7a4c9033.up.railway.app");

export async function roomsRequest<T>(
  path: string,
  accessToken?: string | null,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");

  const response = await authenticatedFetch(
    `${API_URL}/api/v1/rooms${path}`,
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
