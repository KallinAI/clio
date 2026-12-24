import type { EntryDTO, NoteDTO } from "@forget-me-not/schema";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { useEffect, useRef } from "react";
import { api } from "./api";
import { refreshLog } from "./refresh";

/** The assistant reads a note within seconds. One that waits longer is held up: the model is busy, or away. */
const SOON_MS = 5 * 60_000;

const isRecent = (note: NoteDTO) => Date.now() - new Date(note.capturedAt).getTime() < SOON_MS;

/** What is still to come for some notes: their files, the words of a recording, or what the assistant makes of them. */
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

/** How often to see whether notes are still held up, as long as some wait. */
const HELD_UP_MS = 5000;

/**
 * What keeps the assistant from filling in notes, and how many of yours wait
 * for that. Null while it reads them as they come. A page that knows of none
 * that wait need not ask (`mayWait`).
 */
export function useHeldUp(mayWait = true): { waiting: number; problem: string } | null {
  const showing = useIsFocused();
  const { data } = useQuery({
    queryKey: ["log", "reading"],
    queryFn: api.reading,
    enabled: mayWait,
    refetchInterval: ({ state }) => showing && (state.data?.waiting ?? 0) > 0 && HELD_UP_MS,
  });
  return mayWait && data?.problem && data.waiting > 0 ? { waiting: data.waiting, problem: data.problem } : null;
}

/** When the assistant is done with the notes on this page, everything else that shows them is out of date. */
export function useRefreshWhenRead(waiting: boolean): void {
  const client = useQueryClient();
  const before = useRef(waiting);
  useEffect(() => {
    if (before.current && !waiting) void refreshLog(client);
    before.current = waiting;
  }, [client, waiting]);
}
