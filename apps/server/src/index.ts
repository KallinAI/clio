import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { createAuth } from "./auth.ts";
import { createDb, runMigrations } from "./db/client.ts";
import { loadEnv } from "./env.ts";
import { createMailer } from "./mail.ts";
import { createTranscriber, startTranscriptionWorker } from "./transcribe.ts";

const env = loadEnv();
const { db, pool } = createDb(env.DATABASE_URL);

await runMigrations(db, env.MIGRATIONS_DIR);

const mailer = createMailer(env);
const auth = createAuth({ db, env, mailer });
const transcriber = createTranscriber(env);
const transcription = transcriber ? startTranscriptionWorker({ db, uploadsDir: env.UPLOADS_DIR, transcriber }) : null;
const app = createApp({ db, auth, env, onRecordingStored: transcription?.nudge });

const server = serve({ fetch: app.fetch, hostname: env.HOST, port: env.PORT }, (info) => {
  console.log(`Log My Life server listening on http://${info.address}:${info.port} (public address ${env.BASE_URL})`);
  if (!env.SMTP_URL) console.log("No SMTP_URL set: login codes are printed to this log instead of emailed.");
  if (!transcriber) console.log("No TRANSCRIBE_URL set: voice notes are kept and wait to be transcribed.");
});

const shutdown = () => {
  server.close(() => {
    void (transcription?.stop() ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => pool.end())
      .then(() => process.exit(0));
  });
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
