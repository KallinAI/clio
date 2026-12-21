/**
 * What is remembered about a login code that was just asked for: the address
 * and when. Shared by the browser and phone versions of pendingLogin. It lives
 * in its own file because on the phone "./pendingLogin" means the phone version,
 * so that file cannot import the browser one.
 */
export const PENDING_LOGIN_KEY = "clio.pendingLogin";

/** A code works for this long, so there is no point showing the code screen after it. */
export const CODE_LIFETIME_MS = 10 * 60 * 1000;

/** Returns the address while the code can still work. */
export function parsePendingLogin(stored: string | null, now: number): string | null {
  if (!stored) return null;
  try {
    const { email, at } = JSON.parse(stored) as { email?: unknown; at?: unknown };
    if (typeof email !== "string" || typeof at !== "number") return null;
    return now - at >= 0 && now - at < CODE_LIFETIME_MS ? email : null;
  } catch {
    return null;
  }
}

export const formatPendingLogin = (email: string, now: number) => JSON.stringify({ email, at: now });
