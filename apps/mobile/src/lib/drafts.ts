import { Platform } from "react-native";
import type { Draft } from "@/components/EntryEditor";

/**
 * Entries that are being written, by account and page: the day they are on, or
 * the entry itself when it was opened alone (`entryPage`). They live outside the
 * screen, so leaving by accident (the back button, a link) does not throw away
 * what was typed: it is there again when the page is opened. They are gone when
 * the app or the browser tab is closed.
 */
const drafts = new Map<string, Draft>();

const key = (userId: string, page: string) => `${userId} ${page}`;
/** The page of one entry, where a day would stand. */
export const entryPage = (entryId: string) => `entry ${entryId}`;

export function draftFor(userId: string, page: string): Draft | null {
  return drafts.get(key(userId, page)) ?? null;
}

export function keepDraft(userId: string, page: string, draft: Draft | null): void {
  if (draft) drafts.set(key(userId, page), draft);
  else drafts.delete(key(userId, page));
}

/** Days whose narration has words in it that have not reached the server yet. */
const unsent = new Set<string>();

/** Says whether what is typed about a day is still on its way to the server. */
export function narrationUnsent(userId: string, day: string, waiting: boolean): void {
  if (waiting) unsent.add(key(userId, day));
  else unsent.delete(key(userId, day));
}

/** For logging out. */
export function clearDrafts(): void {
  drafts.clear();
  unsent.clear();
}

// A browser tab closed by accident would take a half-written entry with it, or the last
// words typed about the day. Ask first.
if (Platform.OS === "web" && typeof window !== "undefined") {
  window.addEventListener("beforeunload", (event) => {
    if (drafts.size > 0 || unsent.size > 0) event.preventDefault();
  });
}
