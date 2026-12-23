/**
 * Words typed about a day and not added yet, kept on this device so that
 * closing the page does not lose them. The phone version is keep.native.ts.
 */
const PREFIX = "unsent ";

export function keptWords(key: string): string {
  try {
    return window.localStorage.getItem(PREFIX + key) ?? "";
  } catch {
    // A browser can be told to keep nothing. Then the words last as long as the page.
    return "";
  }
}

export function keepWords(key: string, words: string): void {
  try {
    if (words) window.localStorage.setItem(PREFIX + key, words);
    else window.localStorage.removeItem(PREFIX + key);
  } catch {
    // As above.
  }
}

/** For logging out. */
export function forgetWords(): void {
  try {
    for (const key of Object.keys(window.localStorage)) if (key.startsWith(PREFIX)) window.localStorage.removeItem(key);
  } catch {
    // As above.
  }
}
