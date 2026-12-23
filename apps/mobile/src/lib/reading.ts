import type { EntryDTO, NoteDTO } from "@clio/schema";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { refreshLog } from "./refresh";

/** Clio reads a note within seconds. One that waits longer is held up: the model is busy, or away. */
const SOON_MS = 5 * 60_000;

const isRecent = (note: NoteDTO) => Date.now() - new Date(note.capturedAt).getTime() < SOON_MS;

/** What is still to come for some notes: their files, the words of a recording, or what Clio makes of them. */
export function stillToCome(notes: readonly NoteDTO[], assistant: boolean): "soon" | "later" | null {
  const waiting = notes.filter(
    (note) =>
      note.status !== "dismissed" &&
      ((assistant && note.reading === "waiting") || note.media.some((file) => !file.stored || file.transcriptState === "waiting")),
  );
  if (waiting.length === 0) return null;
  return waiting.some(isRecent) ? "soon" : "later";
}

/** How soon to look again at a page with entries on it. */
export function lookAgainIn(notes: readonly NoteDTO[], assistant: boolean): number | false {
  const when = stillToCome(notes, assistant);
  return when === "soon" ? 2000 : when === "later" ? 15_000 : false;
}

export const notesOf = (entries: readonly EntryDTO[] | undefined): NoteDTO[] => (entries ?? []).flatMap((entry) => entry.sources.notes);

/** When Clio is done with the notes on this page, everything else that shows them is out of date. */
export function useRefreshWhenRead(waiting: boolean): void {
  const client = useQueryClient();
  const before = useRef(waiting);
  useEffect(() => {
    if (before.current && !waiting) void refreshLog(client);
    before.current = waiting;
  }, [client, waiting]);
}
