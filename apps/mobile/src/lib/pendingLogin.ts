import { formatPendingLogin, PENDING_LOGIN_KEY as KEY, parsePendingLogin } from "./pendingLoginFormat";

/**
 * Remembers that a login code was just asked for, so the code screen is still
 * there when the page is reloaded or reopened while you fetch the code from
 * your email. Browser version: kept in the browser's own storage.
 */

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
