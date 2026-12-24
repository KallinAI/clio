import { createReadStream, type ReadStream } from "node:fs";
import type { Readable } from "node:stream";
import { EXPORT_FILE, type ImportRecord } from "@forget-me-not/schema";
import { ZipFile } from "yazl";
import { type CollectedLog, linesOf } from "./log.ts";

/**
 * An export as one zip file, written while it is sent. Nothing in it is
 * packed any smaller: photos and recordings are as small as they get, and this
 * way its size is known before it starts, so that a browser can tell when the
 * end is missing.
 */
export async function zipOf(log: CollectedLog, today: string): Promise<{ stream: Readable; size: number }> {
  const zip = new ZipFile();
  const stream = zip.outputStream as Readable;
  let open: ReadStream | null = null;
  // What went wrong with one file must not look like the end of all of them.
  const fail = (error: unknown) => stream.destroy(error instanceof Error ? error : new Error(String(error)));
  zip.on("error", fail);
  // Sending can also be cut short from the other side.
  stream.on("close", () => open?.destroy());

  const as = { compress: false, mtime: new Date() };
  zip.addBuffer(Buffer.from(readMe(log, today)), "READ ME.txt", as);
  zip.addBuffer(Buffer.from(linesOf(log.records)), EXPORT_FILE, as);
  for (const { path, name, size, at } of log.files) {
    zip.addReadStreamLazy(name, { compress: false, mtime: at, size }, (go) => {
      open = createReadStream(path);
      open.on("error", fail);
      go(null, open);
    });
  }
  const size = await new Promise<number>((known) => zip.end(undefined, known as () => void));
  return { stream, size };
}

const COUNTED: { type: ImportRecord["type"]; one: string; many: string }[] = [
  { type: "entry", one: "entry", many: "entries" },
  { type: "thing", one: "person, place, dish or title", many: "people, places, dishes and titles" },
  { type: "tag", one: "tag", many: "tags" },
  { type: "list", one: "list", many: "lists" },
  { type: "day", one: "day you told something about", many: "days you told something about" },
  { type: "note", one: "quick note", many: "quick notes" },
];

function readMe({ records, files, missing }: CollectedLog, today: string): string {
  const inIt = COUNTED.flatMap(({ type, one, many }) => {
    const count = records.filter((record) => record.type === type).length;
    return count > 0 ? [`  ${count} ${count === 1 ? one : many}`] : [];
  });
  return `${[
    `Your log from Forget Me Not, as it was on ${today}.`,
    "",
    ...inIt,
    ...(files.length > 0 ? [`  ${files.length} ${files.length === 1 ? "photo or recording" : "photos and recordings"} from your quick notes`] : []),
    "",
    EXPORT_FILE,
    "  Everything you recorded, as plain text. Each line is one record.",
    "  Any text editor opens it, and most programs can read it (JSON Lines).",
    "",
    ...(files.length > 0 ? ["files", "  The photos and recordings, named after when they were taken.", ""] : []),
    ...(missing > 0 ? [`${missing} ${missing === 1 ? "file is" : "files are"} not in here, because ${missing === 1 ? "it has" : "they have"} not reached the server yet.`, ""] : []),
    "What is not in here",
    "  Photos that are in Immich. The log says which ones belong to an entry, and they stay in Immich.",
    "  Your logins, and the keys that connect Forget Me Not to Immich and your calendar.",
    "  Suggestions you never accepted.",
    "",
    "To bring it back in, open the Import page of Forget Me Not and pick this zip file.",
    "Quick notes and their files are not brought back in, everything else is.",
  ].join("\r\n")}\r\n`;
}
