import "server-only";

import { cookies } from "next/headers";
import { cache } from "react";

import { SESSION_COOKIE } from "@/lib/auth/cookie";
import { getFund } from "@/lib/fondeks/queries";
import type { Fund } from "@/lib/fondeks/types";

/**
 * The watchlist lives on the external user service at `api.fondeks.com`, scoped
 * to the signed-in account through the Sanctum bearer token stored in the
 * session cookie. Reads go through GET /user/watchlist and are per-request
 * deduped with React's `cache`; a request without a token (or one the API
 * refuses) resolves to an empty list so public screens render rather than
 * error.
 */

function apiBase(): string {
  return (process.env.NEXT_PUBLIC_API_URL ?? "https://api.fondeks.com").replace(
    /\/$/,
    "",
  );
}

async function bearerHeaders(): Promise<HeadersInit | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
  };
}

/** The fund codes the signed-in user follows, newest first as the API returns them. */
export const getWatchedCodes = cache(async (): Promise<string[]> => {
  const headers = await bearerHeaders();
  if (!headers) return [];

  try {
    const response = await fetch(`${apiBase()}/user/watchlist`, {
      method: "GET",
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return [];
    const data = (await response.json()) as { codes?: string[] };
    return data.codes ?? [];
  } catch {
    return [];
  }
});

/** Whether a single fund is on the user's list — used to set the button state. */
export const isWatched = cache(async (code: string): Promise<boolean> => {
  const codes = await getWatchedCodes();
  return codes.includes(code);
});

/**
 * The full funds the user follows. Codes come from the user service; each one
 * is resolved through {@link getFund} against the fund service (itself cached).
 * Codes the fund service can no longer serve are dropped.
 */
export const getWatchlistFunds = cache(async (): Promise<Fund[]> => {
  const codes = await getWatchedCodes();
  const funds = await Promise.all(codes.map((code) => getFund(code)));
  return funds.filter((fund): fund is Fund => fund !== null);
});
