import Storage from "expo-sqlite/kv-store";

/** The phone version of keep.ts: the system may close the app at any time while another one is in front. */
const PREFIX = "unsent ";

export function keptWords(key: string): string {
  try {
    return Storage.getItemSync(PREFIX + key) ?? "";
  } catch {
    return "";
  }
}

export function keepWords(key: string, words: string): void {
  const kept = words ? Storage.setItem(PREFIX + key, words) : Storage.removeItem(PREFIX + key);
  void Promise.resolve(kept).catch(() => undefined);
}

/** For logging out. */
export function forgetWords(): void {
  try {
    for (const key of Storage.getAllKeysSync()) if (key.startsWith(PREFIX)) Storage.removeItemSync(key);
  } catch {
    // Nothing was kept, or it cannot be read.
  }
}
