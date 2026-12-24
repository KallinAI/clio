import type { MediaDTO } from "@forget-me-not/schema";
import type { NoteFile } from "@/components/NoteFiles";
import { api } from "./api";
import { fromServer } from "./useSessionHeaders";

/** What the file viewer needs to show files that are on the server. */
export function serverFiles(media: MediaDTO[], headers: Record<string, string> | null): NoteFile[] {
  return media.map((file) => ({
    key: file.clientId,
    kind: file.kind,
    durationMs: file.durationMs,
    // Until the login is loaded there is nothing to fetch the file with.
    source: file.stored && headers ? fromServer(api.mediaFileUrl(file.id), headers) : null,
  }));
}
