import type { EntryDTO, NoteChange, NoteDTO, NoteUpload, NoteUploadResult, ThingDTO } from "@lml/schema";
import { Platform } from "react-native";
import { sessionHeaders } from "./auth";
import { API_URL } from "./config";

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// The phone app reaches the server over Tailscale. The browser page does not need it.
export const UNREACHABLE =
  Platform.OS === "web"
    ? "Could not reach the server. Check your connection and try again."
    : "Could not reach the server. Check that Tailscale is on.";

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(await sessionHeaders()),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      // The browser sends its cookie itself; the phone sends the stored one as a header.
      credentials: Platform.OS === "web" ? "include" : "omit",
    });
  } catch {
    throw new ApiError(0, UNREACHABLE);
  }
  if (!response.ok) {
    const problem = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(response.status, problem?.error ?? `The server answered ${response.status}`);
  }
  return (await response.json()) as T;
}

export const api = {
  things: () => request<ThingDTO[]>("GET", "/api/things"),
  entries: () => request<EntryDTO[]>("GET", "/api/entries?limit=50"),
  inbox: () => request<NoteDTO[]>("GET", "/api/notes?status=inbox&limit=100"),
  /** Safe to repeat: the server stores a note with the same id once. */
  putNote: (clientId: string, note: NoteUpload) => request<NoteUploadResult>("PUT", `/api/notes/${clientId}`, note),
  changeNote: (id: string, change: NoteChange) => request<NoteDTO>("PATCH", `/api/notes/${id}`, change),
  mediaUploadUrl: (clientId: string) => `${API_URL}/api/media/${clientId}`,
  mediaFileUrl: (id: string) => `${API_URL}/api/media/${id}/file`,
  /** Asks the server to have another go at turning a recording into words. */
  retryTranscript: (mediaId: string) => request<{ ok: true }>("POST", `/api/media/${mediaId}/transcript/retry`),
};
