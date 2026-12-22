import { api } from "@/lib/api";
import { thisTimezone } from "@/lib/format";
import type { CaptureQueue } from "./types";

/**
 * The browser version. It has no storage of its own, so a note goes straight
 * to the server and saving fails when the server cannot be reached.
 * The phone version is queue.native.ts.
 */
export const queue: CaptureQueue = {
  worksOffline: false,
  async save(input) {
    if (input.files?.length) throw new Error("Photos and voice notes are captured on the phone.");
    if (!input.text?.trim()) throw new Error("There is nothing to save yet.");
    const clientId = crypto.randomUUID();
    const capturedAt = new Date().toISOString();
    const timezone = thisTimezone();
    await api.putNote(clientId, { capturedAt, timezone, text: input.text, location: input.location ?? null });
    return {
      clientId,
      capturedAt,
      timezone,
      location: input.location ?? null,
      text: input.text,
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
  subscribe() {
    return () => undefined;
  },
};
