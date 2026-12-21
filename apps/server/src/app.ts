import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { MAX_UPLOAD_BYTES, type MeDTO, noteChange, noteStatus, noteUpload, thingKind } from "@lml/schema";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { createMiddleware } from "hono/factory";
import { secureHeaders } from "hono/secure-headers";
import { z } from "zod";
import type { Auth } from "./auth.ts";
import type { Db } from "./db/client.ts";
import { type Env, trustedOrigins } from "./env.ts";
import { changeNote, listNotes, openMedia, saveNote, storeMedia, UploadProblem } from "./notes.ts";
import { listEntries, listThings } from "./queries.ts";
import { retryTranscript } from "./transcribe.ts";

interface AppDeps {
  db: Db;
  auth: Auth;
  env: Env;
  /** Called when a voice note has just been stored, so transcription can start straight away. */
  onRecordingStored?: () => void;
}

type Vars = { Variables: { user: MeDTO } };

export function createApp({ db, auth, env, onRecordingStored }: AppDeps) {
  const app = new Hono();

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
    .get("/entries", async (c) => {
      const query = z
        .object({ thing: z.uuid().optional(), limit: z.coerce.number().int().min(1).max(500).optional() })
        .safeParse(c.req.query());
      if (!query.success) return c.json({ error: "Bad query" }, 400);
      return c.json(await listEntries(db, c.get("user").id, { thingId: query.data.thing, limit: query.data.limit }));
    })
    // Quick notes. The phone picks the ids, so every upload here can be repeated safely.
    .put("/notes/:clientId", async (c) => {
      const clientId = z.uuid().safeParse(c.req.param("clientId"));
      if (!clientId.success) return c.json({ error: "Bad note id" }, 400);
      const body = noteUpload.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json({ error: describeProblem(body.error) }, 400);
      const result = await saveNote(db, c.get("user").id, clientId.data, body.data);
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
      return note ? c.json(note) : c.json({ error: "No such note" }, 404);
    })
    .put("/media/:clientId", async (c) => {
      const clientId = z.uuid().safeParse(c.req.param("clientId"));
      if (!clientId.success) return c.json({ error: "Bad file id" }, 400);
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
            c.header("content-disposition", 'attachment; filename="log-my-life.apk"');
          }
        },
      }),
    );
    // Any other path belongs to the app's own router, so it gets the app shell.
    app.get("/*", (c) => {
      if (!existsSync(indexPath)) return c.notFound();
      c.header("cache-control", "no-cache");
      return c.html(readFileSync(indexPath, "utf8"));
    });
  }

  return app;
}

/** One plain sentence about what was wrong with a request body. */
function describeProblem(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Bad request";
  const where = issue.path.join(".");
  return where ? `${where}: ${issue.message}` : issue.message;
}

export type App = ReturnType<typeof createApp>;
