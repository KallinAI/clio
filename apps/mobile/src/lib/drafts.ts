import { Platform } from "react-native";
import type { Draft } from "@/components/EntryEditor";

/**
 * Entries that are being written, by account and day. They live outside the
 * screen, so leaving a day by accident (the back button, a link) does not throw
 * away what was typed: it is there again when the day is opened. They are gone
 * when the app or the page is closed.
 */
const drafts = new Map<string, Draft>();

const key = (userId: string, day: string) => `${userId} ${day}`;

export function draftFor(userId: string, day: string): Draft | null {
  return drafts.get(key(userId, day)) ?? null;
}

export function keepDraft(userId: string, day: string, draft: Draft | null): void {
  if (draft) drafts.set(key(userId, day), draft);
  else drafts.delete(key(userId, day));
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
