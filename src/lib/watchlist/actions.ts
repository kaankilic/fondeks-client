"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { SESSION_COOKIE } from "@/lib/auth/cookie";
import { getCurrentUser } from "@/lib/auth/session";
import { getWatchedCodes } from "./queries";

function apiBase(): string {
  return (process.env.NEXT_PUBLIC_API_URL ?? "https://api.fondeks.com").replace(
    /\/$/,
    "",
  );
}

/**
 * Add the fund to the current user's watch list, or remove it if already
 * there. A logged-out caller is sent to the login screen (the UI normally
 * routes them there first, so this is a guard, not the usual path).
 *
 * The watchlist is owned by `api.fondeks.com` — the token in the session
 * cookie is replayed as `Authorization: Bearer` on every call.
 */
export async function toggleWatch(code: string): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/giris");

  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) redirect("/giris");

  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
    "Content-Type": "application/json",
  };

  const codes = await getWatchedCodes();
  const already = codes.includes(code);

  if (already) {
    await fetch(
      `${apiBase()}/user/watchlist/${encodeURIComponent(code)}`,
      {
        method: "DELETE",
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(8_000),
      },
    );
  } else {
    await fetch(`${apiBase()}/user/watchlist`, {
      method: "POST",
      headers,
      body: JSON.stringify({ code }),
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
  }

  // The fund page re-renders on its own after the action; refresh the list
  // page so the change is there the next time it is opened.
  revalidatePath("/izleme");
}
