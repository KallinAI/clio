/**
 * Remembers that a login code was just asked for, so the code screen is still
 * there when the page is reloaded or reopened while you fetch the code from
 * your email. Browser version: kept in the browser's own storage.
 */
const KEY = "lml.pendingLogin";

/** A code works for this long, so there is no point showing the code screen after it. */
export const CODE_LIFETIME_MS = 10 * 60 * 1000;

/** What is stored: the address and when the code was asked for. Returns the address while the code can still work. */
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

// Storage can be missing or refuse (private windows), and then the screen simply starts at the email step.
export function readPendingLogin(now = Date.now()): string | null {
  try {
    const email = parsePendingLogin(localStorage.getItem(KEY), now);
    if (!email) localStorage.removeItem(KEY);
    return email;
  } catch {
    return null;
  }
}

export function rememberPendingLogin(email: string, now = Date.now()): void {
  try {
    localStorage.setItem(KEY, formatPendingLogin(email, now));
  } catch {}
}

export function forgetPendingLogin(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}
