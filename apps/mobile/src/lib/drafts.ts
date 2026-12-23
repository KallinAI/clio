import { Platform } from "react-native";
import type { Draft } from "@/components/EntryEditor";
import { forgetWords } from "./keep";
import type { PageDraft } from "./shares";

/**
 * Entries that are being written, by account and page: the day they are on, or
 * the entry itself when it was opened alone (`entryPage`). They live outside the
 * screen, so leaving by accident (the back button, a link) does not throw away
 * what was typed: it is there again when the page is opened. They are gone when
 * the app or the browser tab is closed. What is typed to add to a day is kept
 * longer, in keep.ts.
 */
const drafts = new Map<string, Draft>();
/** Pages to share while you choose what goes on them, by account and what they are made of. */
const pages = new Map<string, PageDraft>();

const key = (userId: string, page: string) => `${userId} ${page}`;
/** The page of one entry, where a day would stand. */
export const entryPage = (entryId: string) => `entry ${entryId}`;
/** The page of a tag, for something added there. */
export const tagPage = (name: string) => `tag ${name.toLowerCase()}`;

export function draftFor(userId: string, page: string): Draft | null {
  return drafts.get(key(userId, page)) ?? null;
}

export function keepDraft(userId: string, page: string, draft: Draft | null): void {
  if (draft) drafts.set(key(userId, page), draft);
  else drafts.delete(key(userId, page));
}

export const pageDraftFor = (userId: string, page: string): PageDraft | null => pages.get(key(userId, page)) ?? null;

export function keepPageDraft(userId: string, page: string, draft: PageDraft | null): void {
  if (draft) pages.set(key(userId, page), draft);
  else pages.delete(key(userId, page));
}

/** For logging out. */
export function clearDrafts(): void {
  drafts.clear();
  pages.clear();
  forgetWords();
}

// A browser tab closed by accident would take a half-written entry with it. Ask first.
if (Platform.OS === "web" && typeof window !== "undefined") {
  window.addEventListener("beforeunload", (event) => {
    if (drafts.size > 0 || pages.size > 0) event.preventDefault();
  });
}
