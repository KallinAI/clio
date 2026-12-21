import Storage from "expo-sqlite/kv-store";
import { formatPendingLogin, PENDING_LOGIN_KEY as KEY, parsePendingLogin } from "./pendingLoginFormat";

/**
 * Phone version of pendingLogin: kept in the app's own storage, so the code
 * screen survives Android closing the app while you read your email.
 */

export function readPendingLogin(now = Date.now()): string | null {
  try {
    const email = parsePendingLogin(Storage.getItemSync(KEY), now);
    if (!email) Storage.removeItemSync(KEY);
    return email;
  } catch {
    return null;
  }
}

export function rememberPendingLogin(email: string, now = Date.now()): void {
  try {
    Storage.setItemSync(KEY, formatPendingLogin(email, now));
  } catch {}
}

export function forgetPendingLogin(): void {
  try {
    Storage.removeItemSync(KEY);
  } catch {}
}
