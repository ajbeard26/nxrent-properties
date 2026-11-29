import { squareConnectBaseUrl } from "@/lib/square-connect-base-url";

const SQUARE_VERSION = "2025-01-15";

export async function squareApiFetch(
  squareApplicationId: string | null | undefined,
  accessToken: string,
  path: string,
  init: RequestInit = {},
) {
  const base = squareConnectBaseUrl(squareApplicationId);
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
      "Square-Version": SQUARE_VERSION,
      ...(init.headers || {}),
    },
  });
  const data = await res.json().catch(() => null);
  return { res, data };
}

export function squareWebPaymentsScriptUrl(squareApplicationId: string | null | undefined): string {
  const id = (squareApplicationId ?? "").trim().toLowerCase();
  const sandbox =
    id.startsWith("sandbox-") ||
    id.startsWith("sq0idb-") ||
    (!id && process.env.SQUARE_ENV !== "production");
  return sandbox
    ? "https://sandbox.web.squarecdn.com/v1/square.js"
    : "https://web.squarecdn.com/v1/square.js";
}
