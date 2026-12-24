import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { createApp } from "../src/app.ts";
import { startNoteReader } from "../src/assist/fill.ts";
import type { Assistant } from "../src/assist/provider.ts";
import { createAuth } from "../src/auth.ts";
import { createConnect } from "../src/connect/connections.ts";
import { createDb, runMigrations } from "../src/db/client.ts";
import { loadEnv } from "../src/env.ts";
import { createLookup } from "../src/lookup/lookup.ts";
import { MemoryMailer } from "../src/mail.ts";
import { createShares } from "../src/share/shares.ts";

const ADMIN_URL = process.env.TEST_DATABASE_ADMIN_URL ?? "postgres://lml:lml@127.0.0.1:54329/postgres";
export const BASE_URL = "https://clio.test";

/** The answer of a stand-in model that finds nothing of another day in a note. */
export const allThatDay = (text: string) => ({ statements: [...text.matchAll(/^(\d+)\. The writer/gm)].map(([, number]) => ({ number: Number(number), words: "", when: "today" })) });

/**
 * A throwaway database with the real migrations applied, plus the app wired to it.
 * With `assistant`, notes and questions go to that stand-in model; without, the assistant is off.
 * `settled` waits until every note that can be read has been.
 */
export async function createTestContext(settings: Record<string, string> = {}, options: { assistant?: Assistant } = {}) {
  const name = `lml_test_${randomBytes(6).toString("hex")}`;
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`create database ${name}`);
  await admin.end();

  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  const uploadsDir = await mkdtemp(join(tmpdir(), "clio-uploads-"));
  const sharesDir = await mkdtemp(join(tmpdir(), "clio-shares-"));
  const env = loadEnv({
    NODE_ENV: "test",
    DATABASE_URL: url.toString(),
    BASE_URL,
    AUTH_SECRET: randomBytes(32).toString("hex"),
    UPLOADS_DIR: uploadsDir,
    SHARES_DIR: sharesDir,
    ...settings,
  });
  const { db, pool } = createDb(env.DATABASE_URL);
  await runMigrations(db);
  const mailer = new MemoryMailer();
  const auth = createAuth({ db, env, mailer });
  const connect = createConnect(env);
  const assistant = options.assistant ?? null;
  const reader = assistant ? startNoteReader({ db, assistant, log: () => undefined }) : null;
  const shares = createShares({ db, connect, env, log: () => undefined });
  const app = createApp({ db, auth, env, connect, lookup: createLookup(env), shares, assistant, onNoteWaiting: reader?.nudge, modelTrouble: reader?.trouble });
  const settled = async () => {
    reader?.nudge();
    await reader?.idle();
  };

  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASE_URL, ...headers },
      body: JSON.stringify(body),
    });
  const get = (path: string, headers: Record<string, string> = {}) => app.request(path, { headers });

  /** Logs in with an emailed code, the way a person would, and returns the session cookie. */
  const login = async (email: string): Promise<string> => {
    const sent = await post("/api/auth/email-otp/send-verification-otp", { email, type: "sign-in" });
    if (sent.status !== 200) throw new Error(`send code failed: ${sent.status} ${await sent.text()}`);
    const code = /\b(\d{6})\b/.exec(mailer.last(email)?.text ?? "")?.[1];
    if (!code) throw new Error(`no login code was mailed to ${email}`);
    const res = await post("/api/auth/sign-in/email-otp", { email, otp: code });
    if (res.status !== 200) throw new Error(`login failed: ${res.status} ${await res.text()}`);
    const cookie = res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    if (!cookie) throw new Error("login returned no session cookie");
    return cookie;
  };

  const cleanup = async () => {
    await reader?.stop();
    await shares.close();
    await pool.end();
    await rm(uploadsDir, { recursive: true, force: true });
    await rm(sharesDir, { recursive: true, force: true });
    const c = new pg.Client({ connectionString: ADMIN_URL });
    await c.connect();
    await c.query(`drop database if exists ${name} with (force)`);
    await c.end();
  };

  return { env, db, pool, mailer, auth, app, connect, shares, settled, post, get, login, cleanup };
}

export type TestContext = Awaited<ReturnType<typeof createTestContext>>;
