import { api } from "@/lib/api";
import { dateOf, thisTimezone } from "@/lib/format";
import type { CaptureQueue } from "./types";

const listeners = new Set<() => void>();

/**
 * The browser version. It has no storage of its own, so a note goes straight
 * to the server and saving fails when the server cannot be reached.
 * The phone version is queue.native.ts.
 */
export const queue: CaptureQueue = {
  worksOffline: false,
  async save(input) {
    if (input.files?.length) throw new Error("Photos and voice notes are captured on the phone.");
    const text = input.text?.trim() ? input.text : null;
    if (!text && !input.photos) throw new Error("There is nothing to save yet.");
    const clientId = input.id ?? crypto.randomUUID();
    const capturedAt = new Date().toISOString();
    const timezone = thisTimezone();
    await api.putNote(clientId, {
      capturedAt,
      timezone,
      text,
      location: input.location ?? null,
      ...(input.day ? { day: input.day } : {}),
      ...(input.photos ? { photos: input.photos } : {}),
    });
    for (const listener of listeners) listener();
    return {
      clientId,
      capturedAt,
      timezone,
      day: input.day ?? dateOf(capturedAt),
      location: input.location ?? null,
      text,
      photos: input.photos ?? null,
      attachments: [],
      synced: true,
      problem: null,
    };
  },
  async setText() {
    throw new Error("Notes are edited on the phone for now.");
  },
  async list() {
    return [];
  },
  async sync() {
    return { sent: 0, waiting: 0, stoppedBecause: null };
  },
  subscribe(listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
