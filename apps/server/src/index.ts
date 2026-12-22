import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { createAssistant } from "./assist/provider.ts";
import { createSessionRunner } from "./assist/sessions.ts";
import { createAuth } from "./auth.ts";
import { createConnect } from "./connect/connections.ts";
import { createDb, runMigrations } from "./db/client.ts";
import { loadEnv } from "./env.ts";
import { createLookup } from "./lookup/lookup.ts";
import { createMailer } from "./mail.ts";
import { createTranscriber, startTranscriptionWorker } from "./transcribe.ts";

const env = loadEnv();
const { db, pool } = createDb(env.DATABASE_URL);

await runMigrations(db, env.MIGRATIONS_DIR);

const mailer = createMailer(env);
const auth = createAuth({ db, env, mailer });
const transcriber = createTranscriber(env);
const transcription = transcriber ? startTranscriptionWorker({ db, uploadsDir: env.UPLOADS_DIR, transcriber }) : null;
const assistant = createAssistant(env);
const connect = createConnect(env);
const sessions = createSessionRunner({ db, assistant, connect });
const lookup = createLookup(env);
const app = createApp({ db, auth, env, connect, lookup, onRecordingStored: transcription?.nudge, sessions, assistant });

const server = serve({ fetch: app.fetch, hostname: env.HOST, port: env.PORT }, (info) => {
  console.log(`Clio server listening on http://${info.address}:${info.port} (public address ${env.BASE_URL})`);
  if (!env.SMTP_URL) console.log("No SMTP_URL set: login codes are printed to this log instead of emailed.");
  if (!transcriber) console.log("No TRANSCRIBE_URL set: voice notes are kept and wait to be transcribed.");
  console.log(connect.immich ? "Photos: people can connect their Immich account." : "No IMMICH_URL set: days are shown without photos from Immich.");
  console.log(
    assistant
      ? `Suggestions come from ${assistant.model} (${assistant.provider}).`
      : "No model set up (ANTHROPIC_API_KEY or MODEL_URL): days are written by hand.",
  );
});

const shutdown = () => {
  server.close(() => {
    void (transcription?.stop() ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => sessions.idle())
      .then(() => pool.end())
      .then(() => process.exit(0));
  });
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
