import { randomUUID } from "node:crypto";
import type { EntryDTO, EntrySave, ImportReport, ImportUndoneDTO, ListItemAdd, ListItemChange, ListPageDTO, ListSave, TagPageDTO, TagSave } from "@forget-me-not/schema";
import { expect } from "vitest";
import { collectLog, linesOf } from "../src/export/log.ts";
import { createUser, findUserByEmail } from "../src/users.ts";
import { BASE_URL, type TestContext } from "./helpers.ts";

/** One person's log on one server, used the way the app does, and as a file. */
export async function person(ctx: TestContext, email: string) {
  await createUser(ctx.db, { email, name: "Someone" });
  const cookie = await ctx.login(email);
  const id = (await findUserByEmail(ctx.db, email))?.id ?? "";
  async function send<T>(method: string, path: string, body?: unknown, status?: number): Promise<T> {
    const isBytes = body instanceof Uint8Array;
    const res = await ctx.app.request(path, {
      method,
      headers: { "content-type": isBytes ? "application/octet-stream" : "application/json", origin: BASE_URL, cookie },
      body: body === undefined ? undefined : isBytes ? body : JSON.stringify(body),
    });
    const text = await res.text();
    if (status) expect(res.status, text).toBe(status);
    else expect(res.status, text).toBeLessThan(300);
    return JSON.parse(text) as T;
  }
  return {
    ctx,
    id,
    cookie,
    send,
    get: <T>(path: string) => send<T>("GET", path),
    entry: (save: EntrySave, entryId: string = randomUUID()) => send<EntryDTO>("PUT", `/api/entries/${entryId}`, save),
    tag: (name: string, save: TagSave) => send<TagPageDTO>("PUT", `/api/tags/${encodeURIComponent(name)}`, save),
    list: (save: ListSave) => send<ListPageDTO>("PUT", `/api/lists/${randomUUID()}`, save),
    put: (list: { id: string }, item: ListItemAdd) => send<ListPageDTO>("PUT", `/api/lists/${list.id}/items/${randomUUID()}`, item),
    change: (list: { id: string }, item: string, body: ListItemChange) => send<ListPageDTO>("PATCH", `/api/lists/${list.id}/items/${item}`, body),
    exported: async () => linesOf((await collectLog(ctx.db, id, ctx.env.UPLOADS_DIR)).records),
    look: (text: string) => send<ImportReport>("POST", "/api/imports/look", { format: "clio", text }),
    bring: (text: string, batch: string = randomUUID()) => send<ImportReport>("PUT", `/api/imports/${batch}`, { format: "clio", filename: "forget-me-not-2026-12-22.zip", text }),
    undo: (batch: string) => send<ImportUndoneDTO>("DELETE", `/api/imports/${batch}`),
  };
}
export type Person = Awaited<ReturnType<typeof person>>;

/** The records of a file, one by one. */
export const records = (text: string) => text.trim().split("\n").map((line) => JSON.parse(line) as Record<string, unknown> & { type: string; id: string });
