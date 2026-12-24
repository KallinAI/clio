import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Readable } from "node:stream";
import { serveStatic } from "@hono/node-server/serve-static";
import {
  askedAnswer,
  askRequest,
  calendarConnect,
  coverRef,
  dayChange,
  entrySave,
  foundWork,
  immichConnect,
  importRequest,
  isDay,
  journalSave,
  knownNotesRequest,
  listItemAdd,
  listItemChange,
  listLeaveOut,
  listSave,
  logQuery,
  lookupQuery,
  MAX_UPLOAD_BYTES,
  type MeDTO,
  morePhotosAsked,
  MOST_PICKED,
  noteChange,
  noteStatus,
  noteUpload,
  olderAnswer,
  oldNote,
  photoGroupChange,
  photoHistoryStart,
  photoPersonChange,
  type QuestionQueueDTO,
  shareOf,
  shareSave,
  suggestStart,
  tagMany,
  tagOff,
  tagSave,
  thingChange,
  thingKind,
  timelineLook,
  tripAnswers,
  tripsAsked,
} from "@forget-me-not/schema";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { createMiddleware } from "hono/factory";
import { secureHeaders } from "hono/secure-headers";
import { z } from "zod";
import { answerAsked as answerFromLog } from "./answer.ts";
import { answerAsked, confirmGuesses, openQuestions } from "./assist/clarify.ts";
import { heldUp, type ModelTrouble } from "./assist/fill.ts";
import { namesInLog, tagsInUse } from "./assist/known.ts";
import { readOldNote } from "./assist/oldNote.ts";
import { type Assistant, AssistantProblem } from "./assist/provider.ts";
import { takeOffBirthday } from "./assist/seeToBirthdays.ts";
import { areSame } from "./assist/verify.ts";
import type { Auth } from "./auth.ts";
import {
  answerFace,
  type Connect,
  ConnectionProblem,
  connectImmich,
  disconnectImmich,
  readConnections,
} from "./connect/connections.ts";
import { connectCalendar, dayEvents, disconnectCalendar } from "./connect/events.ts";
import { FeedProblem } from "./connect/feed.ts";
import { ImmichProblem } from "./connect/immich.ts";
import { dayPhotos, photoImage, photosOfDays } from "./connect/photos.ts";
import { changeGroup, photoQueue } from "./connect/queue.ts";
import { getDay, listDays, setDayStatus } from "./days.ts";
import type { Db } from "./db/client.ts";
import { confirmEntry, deleteEntry, saveEntry } from "./entries.ts";
import { type Env, trustedOrigins } from "./env.ts";
import { collectLog } from "./export/log.ts";
import { zipOf } from "./export/zip.ts";
import { HOLIDAYS_AHEAD, lastHolidays } from "./holidays.ts";
import { knownNotes, listImports, undoImport } from "./import/batches.ts";
import { importRecordsOf, readImport } from "./import/load.ts";
import { photoHistory, photoRecords, readForGroups, readPhotoHistory } from "./import/photos.ts";
import { timelineFound, timelineRecords } from "./import/timeline.ts";
import { addItem, changeItem, deleteList, getList, leaveOut, listLists, removeItem, saveList } from "./lists.ts";
import { LookupProblem } from "./lookup/catalogs.ts";
import type { Lookup } from "./lookup/lookup.ts";
import { hasCover, identifyWork, lookUp } from "./lookup/works.ts";
import { changeNote, listNotes, openMedia, saveJournal, saveNote, storeMedia, tellDay, UploadProblem } from "./notes.ts";
import { answerOlder, lookAgain, lookFor, olderOffers } from "./older.ts";
import { justOwnWords, readAgain, takeApart } from "./placing.ts";
import { entriesById, getEntry, getThingPage, listBirthdays, listEntries, listThings } from "./queries.ts";
import { allThatFit, logFilters, onThisDay, searchLog } from "./search.ts";
import type { Shares } from "./share/shares.ts";
import { changeTag, deleteTag, getTag, listTags, tagEntries } from "./tags.ts";
import { changeThing, deleteThing, SaveProblem } from "./things.ts";
import { retryTranscript } from "./transcribe.ts";
import { answerTrips, findTrips } from "./trips/trips.ts";

interface AppDeps {
  db: Db;
  auth: Auth;
  env: Env;
  /** Where photos come from, and the lock on the keys. */
  connect: Connect;
  /** The public catalogs titles are looked up in. */
  lookup: Lookup;
  /** Makes pages to share, and takes them down. */
  shares: Shares;
  /** Called when a voice note has just been stored, so transcription can start straight away. */
  onRecordingStored?: () => void;
  /** Reads notes and questions about the log. Without one notes stay the way they were written, and there is only the search. */
  assistant?: Assistant | null;
  /** Called when a note is waiting to be filled in, so that starts straight away. */
  onNoteWaiting?: () => void;
  /** Why the model cannot be asked just now. */
  modelTrouble?: () => ModelTrouble | null;
}

type Vars = { Variables: { user: MeDTO } };

const anId = z.uuid().toLowerCase();

/** Passes a refusal on to the app in its own words. Anything else is a fault, and is not dealt with here. */
function refused(c: Context, error: unknown) {
  if (!(error instanceof SaveProblem)) throw error;
  return c.json({ error: error.message, ...(error.sameName ? { sameName: error.sameName } : {}) }, error.status);
}

/** An app from before notes were entries. It gets by, except for what it can no longer do. */
const UPDATE_APP = "This works differently now: notes are in your log right away. Update the app to go on here.";

export function createApp({ db, auth, env, connect, lookup, shares, onRecordingStored, assistant, onNoteWaiting, modelTrouble }: AppDeps) {
  const app = new Hono();
  const assisted = Boolean(assistant);

  /** What was sent to be imported, read into records: a file, or what you want from your photos. */
  async function readImportRequest(c: Context<Vars>) {
    const sent: unknown = await c.req.json().catch(() => null);
    const body = importRequest.safeParse(sent);
    if (!body.success) return { problem: "That file cannot be read. Pick the one you exported, as it is.", status: 400 as const };
    if (hasNul(sent)) return { problem: "That does not look like a text file. Pick the one you exported, as it is.", status: 400 as const };
    const { decisions } = body.data;
    if (body.data.format === "google-timeline") return { parsed: await timelineRecords(db, c.get("user").id, body.data.timeline, body.data.choices, decisions), decisions, filename: body.data.filename };
    if (body.data.format !== "immich") return { parsed: readImport(body.data.format, body.data.text), decisions, filename: body.data.filename };
    const parsed = await photoRecords(db, connect, c.get("user").id, body.data.choices, decisions);
    return parsed ? { parsed, decisions, filename: undefined } : { problem: "Your photos are not at hand any more. Look through them again.", status: 409 as const };
  }

  // Browser protections for a page that is on the internet: no framing by other sites,
  // no guessing of file types, HTTPS only once seen over HTTPS.
  app.use(
    secureHeaders({
      xFrameOptions: "DENY",
      referrerPolicy: "same-origin",
      // "same-site" rather than "same-origin" so the browser app on its dev port can still load photos.
      crossOriginResourcePolicy: "same-site",
    }),
  );

  app.get("/health", (c) => c.json({ ok: true }));

  // The browser build is served from this same address, so cross-origin access
  // is only needed for the listed extra origins (the dev server, mainly).
  const origins = trustedOrigins(env);
  app.use(
    "/api/*",
    cors({
      origin: (origin) => (origins.includes(origin) ? origin : null),
      credentials: true,
      allowHeaders: ["Content-Type", "Authorization"],
      maxAge: 600,
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    }),
  );

  // Open to everyone, so nothing that is far too long for a login is read into memory.
  app.use("/api/auth/*", bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ error: "That is too long for a login." }, 413) }));
  app.all("/api/auth/*", (c) => auth.handler(c.req.raw));

  const requireUser = createMiddleware<Vars>(async (c, next) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) return c.json({ error: "Not logged in" }, 401);
    c.set("user", { id: session.user.id, email: session.user.email, name: session.user.name });
    await next();
  });

  const api = new Hono<Vars>()
    .use(requireUser)
    .get("/me", (c) => c.json(c.get("user")))
    .get("/things", async (c) => {
      const query = z.object({ kind: thingKind.optional() }).safeParse(c.req.query());
      if (!query.success) return c.json({ error: "Unknown kind" }, 400);
      return c.json(await listThings(db, c.get("user").id, query.data));
    })
    .get("/birthdays", async (c) => c.json(await listBirthdays(db, c.get("user").id)))
    // The holidays that are coming, with what the log has of the last one.
    .get("/holidays", async (c) => {
      const today = c.req.query("today") ?? "";
      if (!isDay(today)) return c.json({ error: "Expected a date like 2026-12-21" }, 400);
      return c.json(await lastHolidays(db, c.get("user").id, today, HOLIDAYS_AHEAD));
    })
    // Takes a birthday that a note brought off that person's page again.
    .delete("/birthdays/:id", async (c) => {
      const id = anId.safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "Bad id" }, 400);
      const gone = await db.transaction((tx) => takeOffBirthday(tx, c.get("user").id, id.data));
      return gone ? c.json({ ok: true }) : c.json({ error: "That is not there any more." }, 404);
    })
    // One person, place, dish or work, with its history.
    .get("/things/:id", async (c) => {
      const id = z.uuid().safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "Bad id" }, 400);
      const page = await getThingPage(db, c.get("user").id, id.data);
      return page ? c.json(page) : c.json({ error: "Nothing here." }, 404);
    })
    // Its name, what else it goes by, its facts and its tags, corrected by hand.
    .put("/things/:id", async (c) => {
      const id = anId.safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "Bad id" }, 400);
      const sent: unknown = await c.req.json().catch(() => null);
      if (hasNul(sent)) return c.json({ error: "That text has a character that cannot be saved." }, 400);
      const body = thingChange.safeParse(sent);
      if (!body.success) return c.json({ error: describeProblem(body.error) }, 400);
      try {
        await changeThing(db, c.get("user").id, id.data, body.data);
      } catch (error) {
        return refused(c, error);
      }
      return c.json(await getThingPage(db, c.get("user").id, id.data));
    })
    // Two people who are one: whatever is about the first is about the second from then on.
    .post("/things/:id/same-as", async (c) => {
      const id = anId.safeParse(c.req.param("id"));
      const body = z.object({ id: anId }).safeParse(await c.req.json().catch(() => null));
      if (!id.success || !body.success) return c.json({ error: "Bad id" }, 400);
      try {
        await db.transaction((tx) => areSame(tx, c.get("user").id, id.data, body.data.id));
      } catch (error) {
        return refused(c, error);
      }
      return c.json(await getThingPage(db, c.get("user").id, body.data.id));
    })
    .delete("/things/:id", async (c) => {
      const id = anId.safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "Bad id" }, 400);
      try {
        await deleteThing(db, c.get("user").id, id.data);
      } catch (error) {
        return refused(c, error);
      }
      return c.json({ ok: true });
    })
    // Which one a work is in its catalog, with its cover and who made it. DELETE takes that back.
    .on(["PUT", "DELETE"], "/things/:id/catalog", async (c) => {
      const id = z.uuid().toLowerCase().safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "Bad id" }, 400);
      const sent: unknown = c.req.method === "DELETE" ? null : await c.req.json().catch(() => undefined);
      const body = foundWork.nullable().safeParse(sent);
      if (!body.success || hasNul(sent) || (c.req.method === "PUT" && body.data === null)) return c.json({ error: "Pick one of the titles that were found." }, 400);
      try {
        await identifyWork(db, c.get("user").id, id.data, body.data);
      } catch (error) {
        if (error instanceof LookupProblem) return c.json({ error: error.message }, error.status);
        throw error;
      }
      return c.json(await getThingPage(db, c.get("user").id, id.data));
    })
    // Looking a title up in a public catalog. Only when asked to, and only the words asked for are sent there.
    .get("/lookup", async (c) => {
      const sent = c.req.query();
      const query = lookupQuery.safeParse(sent);
      if (!query.success || hasNul(sent)) return c.json({ error: "Type a title to look up." }, 400);
      try {
        return c.json(await lookUp(db, lookup, c.get("user").id, query.data));
      } catch (error) {
        if (error instanceof LookupProblem) return c.json({ error: error.message }, error.status);
        throw error;
      }
    })
    // What there is a catalog for.
    .get("/lookup/media", (c) => c.json(lookup.media))
    // The picture of a cover. One that belongs to something in your log is kept from then on.
    .get("/covers/:ref", async (c) => {
      const ref = coverRef.safeParse(c.req.param("ref"));
      if (!ref.success) return c.json({ error: "Bad cover" }, 400);
      try {
        const keep = await hasCover(db, c.get("user").id, ref.data);
        const picture = await lookup.cover(ref.data, { size: c.req.query("size") === "small" ? "small" : "large", keep });
        if (!picture) return c.json({ error: "No such cover" }, 404);
        return new Response(new Uint8Array(picture), {
          headers: {
            "content-type": "image/jpeg",
            "content-security-policy": "default-src 'none'; sandbox",
            "x-content-type-options": "nosniff",
            // Another picture has another number.
            "cache-control": "private, max-age=31536000, immutable",
          },
        });
      } catch (error) {
        if (error instanceof LookupProblem) return c.json({ error: error.message }, error.status);
        throw error;
      }
    })
    .get("/entries", async (c) => {
      const query = z
        .object({ thing: z.uuid().optional(), limit: z.coerce.number().int().min(1).max(500).optional() })
        .safeParse(c.req.query());
      if (!query.success) return c.json({ error: "Bad query" }, 400);
      return c.json(await listEntries(db, c.get("user").id, { thingId: query.data.thing, limit: query.data.limit }));
    })
    // Looking through the log: by words, by kind, by tag and by year, a page at a time.
    .get("/log", async (c) => {
      const sent = c.req.query();
      const query = logQuery.safeParse(sent);
      if (!query.success || hasNul(sent)) return c.json({ error: "That cannot be looked for." }, 400);
      return c.json(await searchLog(db, c.get("user").id, query.data));
    })
    .get("/log/all", async (c) => {
      const sent = c.req.query();
      const query = logQuery.safeParse(sent);
      if (!query.success || hasNul(sent)) return c.json({ error: "That cannot be looked for." }, 400);
      return c.json(await allThatFit(db, c.get("user").id, query.data));
    })
    .get("/log/filters", async (c) => c.json(await logFilters(db, c.get("user").id, Boolean(assistant))))
    // A question in plain language. A model says what to look for and the database answers. Nothing about it is kept.
    .post("/log/ask", async (c) => {
      const sent: unknown = await c.req.json().catch(() => null);
      const body = askRequest.safeParse(sent);
      if (!body.success || hasNul(sent)) return c.json({ error: "Ask a question of up to 300 characters." }, 400);
      if (!assistant) return c.json({ error: "No assistant is set up on this server yet. You can still search for a name or a word." }, 409);
      try {
        return c.json(await answerFromLog(db, assistant, c.get("user").id, body.data));
      } catch (error) {
        if (!(error instanceof AssistantProblem)) throw error;
        console.error(`assistant: a question could not be read: ${error.detail ?? error.message}`);
        return c.json({ error: error.message }, 502);
      }
    })
    // What happened on this date in earlier years.
    .get("/log/on-this-day", async (c) => {
      const date = c.req.query("date") ?? "";
      if (!isDay(date)) return c.json({ error: "Expected a date like 2026-12-21" }, 400);
      return c.json(await onThisDay(db, c.get("user").id, date));
    })
    // Trips that were found, and what you say about them.
    .get("/trips", async (c) => {
      const asked = tripsAsked.safeParse(c.req.query());
      if (!asked.success) return c.json({ error: "Expected dates like 2026-12-21" }, 400);
      return c.json(await findTrips(db, c.get("user").id, asked.data));
    })
    .post("/trips", async (c) => {
      const body = tripAnswers.safeParse(await c.req.json().catch(() => null));
      if (!body.success || body.data.answers.some(({ tag }) => tag !== undefined && hasNul(tag))) return c.json({ error: "Expected a trip, with a tag for its entries or without. A tag has no comma in it, and no # in front." }, 400);
      try {
        return c.json(await answerTrips(db, c.get("user").id, body.data.answers));
      } catch (error) {
        return refused(c, error);
      }
    })
    // Tags, with what each is for and says more about.
    .get("/tags", async (c) => c.json(await listTags(db, c.get("user").id)))
    // One tag with everything that has it. PUT says what it is called, what it is for and what its details are, and makes a tag there is none of yet. DELETE takes it off everything.
    .on(["GET", "PUT", "DELETE"], "/tags/:name", async (c) => {
      const name = z.string().trim().min(1).max(60).safeParse(c.req.param("name"));
      if (!name.success || hasNul(name.data)) return c.json({ error: "Bad tag" }, 400);
      const owner = c.get("user").id;
      let called = name.data;
      if (c.req.method === "DELETE") return (await deleteTag(db, owner, called)) ? c.json({ ok: true }) : c.json({ error: "There is no such tag." }, 404);
      if (c.req.method === "PUT") {
        const sent: unknown = await c.req.json().catch(() => null);
        if (hasNul(sent)) return c.json({ error: "That text has a character that cannot be saved." }, 400);
        const body = tagSave.safeParse(sent);
        if (!body.success) return c.json({ error: describeProblem(body.error) }, 400);
        try {
          called = await changeTag(db, owner, called, body.data, { isRead: Boolean(assistant) });
          // What was logged before may fit it as well.
          onNoteWaiting?.();
        } catch (error) {
          return refused(c, error);
        }
      }
      const page = await getTag(db, owner, called);
      return page ? c.json(page) : c.json({ error: "Nothing has this tag." }, 404);
    })
    // Lists of things. The app picks the ids of a list and of what goes on it, so everything here can be repeated safely.
    .get("/lists", async (c) => c.json(await listLists(db, c.get("user").id)))
    .get("/lists/:id", async (c) => {
      const id = anId.safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "Bad list id" }, 400);
      const page = await getList(db, c.get("user").id, id.data);
      return page ? c.json(page) : c.json({ error: "No such list." }, 404);
    })
    .put("/lists/:id", async (c) => {
      const id = anId.safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "Bad list id" }, 400);
      const sent: unknown = await c.req.json().catch(() => null);
      if (hasNul(sent)) return c.json({ error: "That text has a character that cannot be saved." }, 400);
      const body = listSave.safeParse(sent);
      if (!body.success) return c.json({ error: describeProblem(body.error) }, 400);
      try {
        await saveList(db, c.get("user").id, id.data, body.data);
      } catch (error) {
        return refused(c, error);
      }
      return c.json(await getList(db, c.get("user").id, id.data));
    })
    // Something from the log that does not go on this list, so that it is not offered again.
    .post("/lists/:id/leave-out", async (c) => {
      const id = anId.safeParse(c.req.param("id"));
      const body = listLeaveOut.safeParse(await c.req.json().catch(() => null));
      if (!id.success || !body.success) return c.json({ error: "Bad id" }, 400);
      try {
        await leaveOut(db, c.get("user").id, id.data, body.data.thingId);
      } catch (error) {
        return refused(c, error);
      }
      return c.json({ ok: true });
    })
    .delete("/lists/:id", async (c) => {
      const id = anId.safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "Bad list id" }, 400);
      const gone = await deleteList(db, c.get("user").id, id.data);
      return gone ? c.json({ ok: true }) : c.json({ error: "No such list." }, 404);
    })
    // PUT puts something on a list, PATCH changes what is said about it there, DELETE takes it off.
    .on(["PUT", "PATCH", "DELETE"], "/lists/:id/items/:item", async (c) => {
      const id = anId.safeParse(c.req.param("id"));
      const item = anId.safeParse(c.req.param("item"));
      if (!id.success || !item.success) return c.json({ error: "Bad id" }, 400);
      const owner = c.get("user").id;
      try {
        if (c.req.method === "DELETE") await removeItem(db, owner, id.data, item.data);
        else {
          const sent: unknown = await c.req.json().catch(() => null);
          if (hasNul(sent)) return c.json({ error: "That text has a character that cannot be saved." }, 400);
          if (c.req.method === "PUT") {
            const body = listItemAdd.safeParse(sent);
            if (!body.success) return c.json({ error: describeProblem(body.error) }, 400);
            await addItem(db, owner, id.data, item.data, body.data);
          } else {
            const body = listItemChange.safeParse(sent);
            if (!body.success) return c.json({ error: describeProblem(body.error) }, 400);
            await changeItem(db, owner, id.data, item.data, body.data);
          }
        }
      } catch (error) {
        return refused(c, error);
      }
      return c.json(await getList(db, owner, id.data));
    })
    .get("/entries/:id", async (c) => {
      const id = z.uuid().toLowerCase().safeParse(c.req.param("id"));
      const entry = id.success ? await getEntry(db, c.get("user").id, id.data) : null;
      return entry ? c.json(entry) : c.json({ error: "No such entry." }, 404);
    })
    // Entries made and edited by hand. The app picks the id, so a save can be repeated safely.
    .put("/entries/:id", async (c) => {
      const id = z.uuid().toLowerCase().safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "Bad entry id" }, 400);
      const sent: unknown = await c.req.json().catch(() => null);
      // The database cannot store this character anywhere, so say so here instead of failing later.
      if (hasNul(sent)) return c.json({ error: "That text has a character that cannot be saved." }, 400);
      const body = entrySave.safeParse(sent);
      if (!body.success) return c.json({ error: describeProblem(body.error) }, 400);
      try {
        const result = await saveEntry(db, c.get("user").id, id.data, body.data);
        // A note you took out of an entry is one of its own again.
        onNoteWaiting?.();
        return c.json(result.entry, result.created ? 201 : 200);
      } catch (error) {
        return refused(c, error);
      }
    })
    .delete("/entries/:id", async (c) => {
      const id = z.uuid().toLowerCase().safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "Bad entry id" }, 400);
      const gone = await deleteEntry(db, c.get("user").id, id.data);
      return gone ? c.json({ ok: true }) : c.json({ error: "No such entry." }, 404);
    })
    // "That's right": what the assistant filled in is yours from here on.
    .post("/entries/:id/right", async (c) => {
      const id = anId.safeParse(c.req.param("id"));
      const ownerId = c.get("user").id;
      const there =
        id.success &&
        (await db.transaction(async (tx) => {
          if (!(await confirmEntry(tx, ownerId, id.data))) return false;
          await confirmGuesses(tx, ownerId, id.data);
          return true;
        }));
      return there ? c.json({ ok: true }) : c.json({ error: "No such entry." }, 404);
    })
    // What the assistant put together from several notes is one entry each again, and stays that way.
    .post("/entries/:id/apart", async (c) => {
      const id = anId.safeParse(c.req.param("id"));
      const done = id.success && (await db.transaction((tx) => takeApart(tx, c.get("user").id, id.data, { alone: true })));
      if (!done) return c.json({ error: "There is nothing to take apart here." }, 404);
      onNoteWaiting?.();
      return c.json({ ok: true });
    })
    // One tag on many entries at once, or off them again.
    .post("/tags/:name/entries", async (c) => {
      const name = z.string().trim().min(1).max(60).safeParse(c.req.param("name"));
      const body = tagMany.safeParse(await c.req.json().catch(() => null));
      if (!name.success || hasNul(name.data) || !body.success) return c.json({ error: `Pick between 1 and ${MOST_PICKED} entries, and a tag for them.` }, 400);
      try {
        const done = await tagEntries(db, c.get("user").id, name.data, body.data);
        return done ? c.json(done) : c.json({ error: "None of these entries are in your log any more." }, 404);
      } catch (error) {
        return refused(c, error);
      }
    })
    // Older entries that a tag may fit: how far the assistant is with looking, and what it found. POST says which of them get the tag and which do not, or takes that back.
    .on(["GET", "POST"], "/tags/:name/older", async (c) => {
      const name = z.string().trim().min(1).max(60).safeParse(c.req.param("name"));
      if (!name.success || hasNul(name.data)) return c.json({ error: "Bad tag" }, 400);
      const none = () => c.json({ error: "There is no such tag." }, 404);
      if (c.req.method === "GET") {
        const look = await lookFor(db, c.get("user").id, name.data);
        return look ? c.json(look) : none();
      }
      const body = olderAnswer.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json({ error: "Say which entries get the tag and which do not." }, 400);
      const done = await answerOlder(db, c.get("user").id, name.data, body.data);
      return done ? c.json(done) : none();
    })
    // Has the assistant look through what was logged before, now.
    .post("/tags/:name/older/look", async (c) => {
      const name = z.string().trim().min(1).max(60).safeParse(c.req.param("name"));
      if (!name.success || hasNul(name.data)) return c.json({ error: "Bad tag" }, 400);
      if (!assistant) return c.json({ error: "This server has no model to read with, so your entries cannot be looked through." }, 409);
      try {
        if (!(await lookAgain(db, c.get("user").id, name.data))) return c.json({ error: "There is no such tag." }, 404);
      } catch (error) {
        return refused(c, error);
      }
      onNoteWaiting?.();
      return c.json(await lookFor(db, c.get("user").id, name.data));
    })
    // A tag that does not belong there. The assistant leaves it off from then on.
    .post("/entries/:id/tags/off", async (c) => {
      const id = anId.safeParse(c.req.param("id"));
      const body = tagOff.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json({ error: "Say which tag." }, 400);
      const done = id.success && (await tagEntries(db, c.get("user").id, body.data.tag, { entries: [id.data], on: false }));
      return done ? c.json({ ok: true }) : c.json({ error: "No such entry." }, 404);
    })
    // How many notes wait to be filled in, and what is in the way.
    .get("/reading", async (c) => c.json(await heldUp(db, c.get("user").id, modelTrouble?.() ?? null)))
    // What the assistant was not sure about: everything still open from days that are over, with the entries it is about.
    .get("/questions", async (c) => {
      const questions = await openQuestions(db, c.get("user").id);
      const about = [...new Set(questions.flatMap(({ entryId }) => entryId ?? []))];
      return c.json({ questions, entries: await entriesById(db, c.get("user").id, about), older: await olderOffers(db, c.get("user").id) } satisfies QuestionQueueDTO);
    })
    // An answer, or a skip. The entry it is about is changed with it.
    .post("/questions/:id", async (c) => {
      const id = anId.safeParse(c.req.param("id"));
      const sent: unknown = await c.req.json().catch(() => null);
      const body = askedAnswer.safeParse(sent);
      if (!id.success || !body.success || hasNul(sent)) return c.json({ error: "Pick one of the answers, or skip the question." }, 400);
      try {
        await answerAsked(db, c.get("user").id, id.data, body.data);
      } catch (error) {
        return refused(c, error);
      }
      return c.json({ ok: true });
    })
    // A day: its entries, the questions about them, and the notes they came from.
    .get("/days", async (c) => {
      const query = z.object({ limit: z.coerce.number().int().min(1).max(366).optional() }).safeParse(c.req.query());
      if (!query.success) return c.json({ error: "Bad query" }, 400);
      return c.json(await listDays(db, c.get("user").id, query.data));
    })
    // An app from before asks which days still need looking at. None do: days end by themselves.
    .get("/days/open", (c) => c.json({ since: null, days: [], count: 0 }))
    .get("/days/:date", async (c) => {
      const date = c.req.param("date");
      if (!isDay(date)) return c.json({ error: "Expected a date like 2026-12-21" }, 400);
      return c.json(await getDay(db, c.get("user").id, date, assisted));
    })
    .put("/days/:date", async (c) => {
      const date = c.req.param("date");
      if (!isDay(date)) return c.json({ error: "Expected a date like 2026-12-21" }, 400);
      const body = dayChange.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json({ error: describeProblem(body.error) }, 400);
      await setDayStatus(db, c.get("user").id, date, body.data);
      return c.json(await getDay(db, c.get("user").id, date, assisted));
    })
    // The day's photos, read from Immich when asked for. Its own request, so a slow or absent Immich
    // never holds up the day itself.
    .get("/days/:date/photos", async (c) => {
      const date = c.req.param("date");
      if (!isDay(date)) return c.json({ error: "Expected a date like 2026-12-21" }, 400);
      return c.json(await dayPhotos(db, connect, c.get("user").id, date));
    })
    // What was in your calendars that day. Its own request for the same reason.
    .get("/days/:date/events", async (c) => {
      const date = c.req.param("date");
      if (!isDay(date)) return c.json({ error: "Expected a date like 2026-12-21" }, 400);
      return c.json(await dayEvents(db, connect, c.get("user").id, date));
    })
    // An app from before keeps what is typed about a day here while it is being typed.
    .put("/days/:date/journal", async (c) => {
      const date = c.req.param("date");
      if (!isDay(date)) return c.json({ error: "Expected a date like 2026-12-21" }, 400);
      const sent: unknown = await c.req.json().catch(() => null);
      if (hasNul(sent)) return c.json({ error: "That text has a character that cannot be saved." }, 400);
      const body = journalSave.safeParse(sent);
      if (!body.success) return c.json({ error: describeProblem(body.error) }, 400);
      await saveJournal(db, c.get("user").id, date, body.data.text);
      return c.json({ ok: true });
    })
    // The same app sends the whole day off to be read. That is a note for the day like any other.
    .post("/days/:date/suggest", async (c) => {
      const date = c.req.param("date");
      if (!isDay(date)) return c.json({ error: "Expected a date like 2026-12-21" }, 400);
      const sent: unknown = await c.req.json().catch(() => ({}));
      if (hasNul(sent)) return c.json({ error: "That text has a character that cannot be saved." }, 400);
      const body = suggestStart.safeParse(sent);
      if (!body.success) return c.json({ error: describeProblem(body.error) }, 400);
      const told = body.data.journal ?? (await getDay(db, c.get("user").id, date)).journal ?? "";
      if (told.trim()) await tellDay(db, c.get("user").id, date, told);
      onNoteWaiting?.();
      return c.json(await getDay(db, c.get("user").id, date, assisted), 202);
    })
    .post("/sessions/:id/answers", (c) => c.json({ error: UPDATE_APP }, 409))
    .put("/proposals/:id", (c) => c.json({ error: UPDATE_APP }, 409))
    // Notes. The phone picks the ids, so every upload here can be repeated safely. Each is an entry once it is here.
    .put("/notes/:clientId", async (c) => {
      const clientId = z.uuid().safeParse(c.req.param("clientId"));
      if (!clientId.success) return c.json({ error: "Bad note id" }, 400);
      if (isOfAnother(c.req.header("log-account"), c.get("user").id)) return c.json({ error: OF_ANOTHER }, 403);
      const body = noteUpload.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json({ error: describeProblem(body.error) }, 400);
      const result = await saveNote(db, c.get("user").id, clientId.data, body.data);
      onNoteWaiting?.();
      return c.json(result, result.created ? 201 : 200);
    })
    .get("/notes", async (c) => {
      const query = z
        .object({ status: noteStatus.optional(), limit: z.coerce.number().int().min(1).max(500).optional() })
        .safeParse(c.req.query());
      if (!query.success) return c.json({ error: "Bad query" }, 400);
      return c.json(await listNotes(db, c.get("user").id, query.data));
    })
    .patch("/notes/:id", async (c) => {
      const id = z.uuid().safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "Bad note id" }, 400);
      const body = noteChange.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json({ error: describeProblem(body.error) }, 400);
      const note = await changeNote(db, c.get("user").id, id.data, body.data);
      onNoteWaiting?.();
      // One that is put back may have a recording that was never turned into words.
      if (note?.media.some(({ transcriptState }) => transcriptState === "waiting")) onRecordingStored?.();
      return note ? c.json(note) : c.json({ error: "No such note" }, 404);
    })
    // "Just my words": what the assistant made of a note is undone, and it stays that way.
    .post("/notes/:id/own-words", async (c) => {
      const id = anId.safeParse(c.req.param("id"));
      const there = id.success && (await db.transaction((tx) => justOwnWords(tx, c.get("user").id, id.data)));
      return there ? c.json({ ok: true }) : c.json({ error: "No such note" }, 404);
    })
    // Has the assistant go over a note again.
    .post("/notes/:id/read", async (c) => {
      const id = anId.safeParse(c.req.param("id"));
      if (!assistant) return c.json({ error: "No model is set up on this server, so notes stay the way you write them." }, 409);
      const why = id.success ? await db.transaction((tx) => readAgain(tx, c.get("user").id, id.data)) : "gone";
      if (why) return c.json({ error: NOT_READ_AGAIN[why] }, why === "gone" ? 404 : 409);
      onNoteWaiting?.();
      return c.json({ ok: true });
    })
    .put("/media/:clientId", async (c) => {
      const clientId = z.uuid().safeParse(c.req.param("clientId"));
      if (!clientId.success) return c.json({ error: "Bad file id" }, 400);
      if (isOfAnother(c.req.header("log-account"), c.get("user").id)) return c.json({ error: OF_ANOTHER }, 403);
      const declared = Number(c.req.header("content-length") ?? 0);
      if (declared > MAX_UPLOAD_BYTES) return c.json({ error: "The file is too large." }, 413);
      try {
        return c.json(
          await storeMedia(db, env.UPLOADS_DIR, c.get("user").id, clientId.data, c.req.raw.body, onRecordingStored),
        );
      } catch (error) {
        if (error instanceof UploadProblem) return c.json({ error: error.message }, error.status);
        throw error;
      }
    })
    .get("/media/:id/file", async (c) => {
      const id = z.uuid().safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "Bad file id" }, 400);
      const file = await openMedia(db, env.UPLOADS_DIR, c.get("user").id, id.data, c.req.header("range"));
      if (!file) return c.json({ error: "No such file" }, 404);
      if (file === "unsatisfiable") return c.body(null, 416);
      const { range } = file;
      // Uploads are shown as pictures, sound or video and nothing else. Anything that could run
      // as a page (HTML, or a picture format with scripts in it) is locked down or sent as a download.
      const showable = /^(image|audio|video)\//.test(file.mimeType);
      return new Response(file.stream, {
        status: range ? 206 : 200,
        headers: {
          "content-type": showable ? file.mimeType : "application/octet-stream",
          ...(showable ? {} : { "content-disposition": "attachment" }),
          "content-security-policy": "default-src 'none'; sandbox",
          "x-content-type-options": "nosniff",
          "content-length": String(range ? range.end - range.start + 1 : file.byteSize),
          ...(range ? { "content-range": `bytes ${range.start}-${range.end}/${file.byteSize}` } : {}),
          "accept-ranges": "bytes",
          "cache-control": "private, max-age=31536000, immutable",
        },
      });
    })
    // A photo in Immich, fetched with your key. What is not yours to see there is not found here.
    .get("/photos/:id/image", async (c) => {
      const id = z.uuid().toLowerCase().safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "Bad photo id" }, 400);
      try {
        const image = await photoImage(db, connect, c.get("user").id, id.data, c.req.query("size") === "large" ? "large" : "small");
        if (!image) return c.json({ error: "No such photo" }, 404);
        return new Response(image.body, {
          headers: {
            "content-type": image.mimeType,
            "content-security-policy": "default-src 'none'; sandbox",
            "x-content-type-options": "nosniff",
            "cache-control": "private, max-age=604800",
          },
        });
      } catch (error) {
        if (error instanceof ImmichProblem) return c.json({ error: error.message }, 502);
        throw error;
      }
    })
    // Pages for people who have no login. What is on them is served by something else, which knows only their files.
    .get("/shares", async (c) => c.json(await shares.list(c.get("user").id)))
    // What there is to put on one, before anything is chosen.
    .post("/shares/look", async (c) => {
      const of = shareOf.safeParse(await c.req.json().catch(() => null));
      if (!of.success) return c.json({ error: "Say what the page is made of." }, 400);
      return c.json(await shares.look(c.get("user").id, of.data));
    })
    // Your other photos of those days. A request of its own, so that a slow Immich holds nothing up.
    .post("/shares/photos", async (c) => {
      const asked = morePhotosAsked.safeParse(await c.req.json().catch(() => null));
      if (!asked.success) return c.json({ error: "Say which days the photos are from." }, 400);
      return c.json(await photosOfDays(db, connect, c.get("user").id, asked.data.days));
    })
    .get("/shares/:id", async (c) => {
      const id = anId.safeParse(c.req.param("id"));
      const page = id.success ? await shares.open(c.get("user").id, id.data) : null;
      return page ? c.json(page) : c.json({ error: "There is no such page." }, 404);
    })
    // Makes it, or makes it anew. The app makes up the id, so a request can be repeated.
    .put("/shares/:id", async (c) => {
      const id = anId.safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "Bad id" }, 400);
      const sent: unknown = await c.req.json().catch(() => null);
      if (hasNul(sent)) return c.json({ error: "That text has a character that cannot be saved." }, 400);
      const body = shareSave.safeParse(sent);
      if (!body.success) return c.json({ error: body.error.issues[0]?.message ?? "Bad request" }, 400);
      try {
        return c.json(await shares.share(c.get("user").id, id.data, body.data));
      } catch (error) {
        return refused(c, error);
      }
    })
    .post("/shares/:id/stop", async (c) => {
      const id = anId.safeParse(c.req.param("id"));
      const share = id.success ? await shares.stop(c.get("user").id, id.data) : null;
      return share ? c.json(share) : c.json({ error: "There is no such page." }, 404);
    })
    .delete("/shares/:id", async (c) => {
      const id = anId.safeParse(c.req.param("id"));
      if (id.success) await shares.forget(c.get("user").id, id.data);
      return c.json({ ok: true });
    })
    // Everything in your log as one file to keep, which can also be imported again.
    .get("/export", async (c) => {
      const today = c.req.query("today") ?? "";
      const day = isDay(today) ? today : new Date().toISOString().slice(0, 10);
      const { stream, size } = await zipOf(await collectLog(db, c.get("user").id, env.UPLOADS_DIR), day);
      return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, {
        headers: {
          "content-type": "application/zip",
          "content-length": String(size),
          "content-disposition": `attachment; filename="forget-me-not-${day}.zip"`,
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
      });
    })
    // Old records from a file. A look says what would come in and changes nothing.
    .get("/imports", async (c) => c.json(await listImports(db, c.get("user").id)))
    .post("/imports/look", async (c) => {
      const body = await readImportRequest(c);
      if ("problem" in body) return c.json({ error: body.problem }, body.status);
      return c.json(await importRecordsOf(db, c.get("user").id, body.parsed, { dryRun: true, decisions: body.decisions }));
    })
    // The years of photos in Immich. They are read in the background, and the app looks now and then how far that is.
    .get("/imports/photos", async (c) => {
      const from = c.req.query("from") ?? "";
      return c.json(await photoHistory(db, connect, c.get("user").id, /^\d{4}$/.test(from) ? Number(from) : null));
    })
    .post("/imports/photos", async (c) => {
      const body = photoHistoryStart.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json({ error: "Your photos could not be read. Try again." }, 400);
      await readPhotoHistory(db, connect, c.get("user").id, body.data.again);
      return c.json(await photoHistory(db, connect, c.get("user").id, null));
    })
    // Where Google's Timeline says you were. The app has read the file, and nothing of it is kept here.
    .post("/imports/timeline", async (c) => {
      const body = timelineLook.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json({ error: "That file could not be read. Pick it again." }, 400);
      return c.json(await timelineFound(db, c.get("user").id, body.data.timeline, body.data.from));
    })
    // Old photos to write a few words about, a group at a time. What you write is a note like any other, sent with the group it is about.
    .get("/photo-groups", async (c) => c.json(await photoQueue(db, connect, c.get("user").id)))
    .post("/photo-groups", async (c) => {
      const body = photoHistoryStart.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json({ error: "Your photos could not be read. Try again." }, 400);
      await readForGroups(db, connect, c.get("user").id, body.data.again);
      return c.json(await photoQueue(db, connect, c.get("user").id));
    })
    .put("/photo-groups/:id", async (c) => {
      const id = anId.safeParse(c.req.param("id"));
      const body = photoGroupChange.safeParse(await c.req.json().catch(() => null));
      if (!id.success || !body.success) return c.json({ error: "That could not be changed. Try again." }, 400);
      await changeGroup(db, c.get("user").id, id.data, body.data);
      return c.json(await photoQueue(db, connect, c.get("user").id));
    })
    // The dated parts of a pasted note. The app takes the note apart, asks which parts came in before, and has the others read one by one.
    .post("/imports/notes/known", async (c) => {
      const body = knownNotesRequest.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json({ error: "That note could not be checked." }, 400);
      return c.json({ known: await knownNotes(db, c.get("user").id, body.data.keys) });
    })
    // A model reads one part. Nothing is saved, and what it made of it goes back to be put right.
    .post("/imports/notes/read", async (c) => {
      const sent: unknown = await c.req.json().catch(() => null);
      const body = oldNote.safeParse(sent);
      if (!body.success || hasNul(sent)) return c.json({ error: "This part of the note is empty or too long to read." }, 400);
      if (!assistant) return c.json({ error: "No assistant is set up on this server yet, so your notes come in the way they are written." }, 409);
      try {
        const ownerId = c.get("user").id;
        return c.json(await readOldNote(assistant, body.data, { ...(await namesInLog(db, ownerId)), inUse: await tagsInUse(db, ownerId) }));
      } catch (error) {
        if (!(error instanceof AssistantProblem)) throw error;
        console.error(`assistant: a part of an old note could not be read: ${error.detail ?? error.message}`);
        return c.json({ error: error.message }, 502);
      }
    })
    // The app picks the id, so that the same import can be sent again. One that cannot go in changes nothing and says why.
    .put("/imports/:id", async (c) => {
      const id = anId.safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "Bad id" }, 400);
      const body = await readImportRequest(c);
      if ("problem" in body) return c.json({ error: body.problem }, body.status);
      const { parsed, decisions, filename } = body;
      return c.json(await importRecordsOf(db, c.get("user").id, parsed, { batchId: id.data, decisions, filename }));
    })
    .delete("/imports/:id", async (c) => {
      const id = anId.safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "Bad id" }, 400);
      const undone = await undoImport(db, c.get("user").id, id.data);
      return undone ? c.json(undone) : c.json({ error: "That import is not here any more." }, 404);
    })
    // Connections to outside services. A key goes in and never comes back out.
    .get("/connections", async (c) => c.json(await readConnections(db, connect, c.get("user").id)))
    .put("/connections/immich", async (c) => {
      const body = immichConnect.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json({ error: "Paste the key you made in Immich." }, 400);
      try {
        await connectImmich(db, connect, c.get("user").id, body.data.key);
      } catch (error) {
        if (error instanceof ImmichProblem) return c.json({ error: error.message }, error.reason === "away" ? 502 : 400);
        if (error instanceof ConnectionProblem) return c.json({ error: error.message }, error.status);
        throw error;
      }
      return c.json(await readConnections(db, connect, c.get("user").id));
    })
    .delete("/connections/immich", async (c) => {
      await disconnectImmich(db, connect, c.get("user").id);
      return c.json(await readConnections(db, connect, c.get("user").id));
    })
    // A calendar is connected with its secret address, which is treated like a key.
    .post("/connections/calendars", async (c) => {
      const body = calendarConnect.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json({ error: "Paste the secret address of your calendar." }, 400);
      try {
        await connectCalendar(db, connect, c.get("user").id, body.data);
      } catch (error) {
        if (error instanceof FeedProblem) return c.json({ error: error.message }, error.reason === "away" ? 502 : 400);
        if (error instanceof ConnectionProblem) return c.json({ error: error.message }, error.status);
        throw error;
      }
      return c.json(await readConnections(db, connect, c.get("user").id));
    })
    .delete("/connections/calendars/:id", async (c) => {
      const id = z.uuid().toLowerCase().safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "Bad id" }, 400);
      await disconnectCalendar(db, connect, c.get("user").id, id.data);
      return c.json(await readConnections(db, connect, c.get("user").id));
    })
    // Who someone Immich recognizes is. Asked once, and changed here when it was wrong.
    .on(["PUT", "DELETE"], "/photo-people/:id", async (c) => {
      const id = z.uuid().toLowerCase().safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "Bad id" }, 400);
      const body = c.req.method === "DELETE" ? { success: true as const, data: null } : photoPersonChange.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json({ error: "Pick someone from your log, or leave them out." }, 400);
      try {
        await answerFace(db, c.get("user").id, id.data, body.data);
      } catch (error) {
        if (error instanceof ConnectionProblem) return c.json({ error: error.message }, error.status);
        throw error;
      }
      return c.json(await readConnections(db, connect, c.get("user").id));
    })
    .post("/media/:id/transcript/retry", async (c) => {
      const id = z.uuid().safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "Bad file id" }, 400);
      const queued = await retryTranscript(db, c.get("user").id, id.data);
      if (!queued) return c.json({ error: "There is nothing to retry for this file." }, 409);
      onRecordingStored?.();
      return c.json({ ok: true });
    });

  app.route("/api", api);
  app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));

  if (env.WEB_DIR) {
    const root = resolve(env.WEB_DIR);
    const indexPath = resolve(root, "index.html");
    // The script files are named after their contents, so a browser may keep them for good.
    // The page that names them must be checked for a newer copy every time, or a browser
    // can go on showing the app from before the last deploy.
    app.use(
      "/*",
      serveStatic({
        root,
        onFound: (path, c) => {
          c.header("cache-control", path.includes("/_expo/static/") ? "public, max-age=31536000, immutable" : "no-cache");
          // The Android app file. Its proper type makes a phone offer to install it once it is downloaded.
          if (path.endsWith(".apk")) {
            c.header("content-type", "application/vnd.android.package-archive");
            c.header("content-disposition", 'attachment; filename="forget-me-not.apk"');
          }
        },
      }),
    );
    // Up to 2026-12-24 the app was called Clio. A link from then still leads to the file.
    app.get("/clio.apk", (c) => c.redirect("/forget-me-not.apk"));
    // Any other path belongs to the app's own router, so it gets the app shell.
    app.get("/*", (c) => {
      if (!existsSync(indexPath)) return c.notFound();
      c.header("cache-control", "no-cache");
      return c.html(readFileSync(indexPath, "utf8"));
    });
  }

  return app;
}

/** Why a note is not gone over again, as somebody reads it who asked for that. */
const NOT_READ_AGAIN = {
  gone: "This note is not in your log any more.",
  changed: "You changed this one yourself, so it is left alone.",
  "other changed": "You changed or confirmed another entry that came of this note, so the note is left alone.",
  joined: "This is one entry with other notes. Take it apart first.",
};

const OF_ANOTHER = "This was saved in another account, so it was not added to this one.";
/** The phone says with each note whose it is. A mix-up there must not put it into the log of whoever is logged in. An app from before says nothing. */
const isOfAnother = (account: string | undefined, userId: string): boolean => account !== undefined && account !== userId;

/** True when any text in what was sent holds the NUL character. */
function hasNul(value: unknown): boolean {
  if (typeof value === "string") return value.includes("\u0000");
  if (Array.isArray(value)) return value.some(hasNul);
  if (value !== null && typeof value === "object") {
    return Object.entries(value).some(([name, inner]) => name.includes("\u0000") || hasNul(inner));
  }
  return false;
}

/** One plain sentence about what was wrong with a request body. */
function describeProblem(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Bad request";
  const where = issue.path.join(".");
  return where ? `${where}: ${issue.message}` : issue.message;
}

export type App = ReturnType<typeof createApp>;
