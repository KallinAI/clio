import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  /** Listen on localhost only. Tailscale Serve is what makes the app reachable. */
  HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  DATABASE_URL: z.string().min(1),
  /** The address people open, for example https://media-server.example.ts.net:8443 */
  BASE_URL: z.url(),
  /** Signs sessions. At least 32 characters. */
  AUTH_SECRET: z.string().min(32),
  /** Extra origins allowed to call the login endpoints, comma separated. */
  TRUSTED_ORIGINS: z.string().default(""),
  /** For example smtp://user:pass@host:587. Without it, login codes are printed to the server log. */
  SMTP_URL: z.string().optional(),
  MAIL_FROM: z.string().default("Log My Life <login@localhost>"),
  /**
   * Accounts used for testing, comma separated. Their login mail is also printed to the server log,
   * so automated checks can log in without anyone's inbox.
   */
  TEST_ACCOUNT_EMAILS: z.string().default(""),
  /** Only for the tests that check the login limits themselves. */
  RATE_LIMIT_IN_TESTS: z.stringbool().default(false),
  /** Folder holding the browser build of the app. Served at / when set. */
  WEB_DIR: z.string().optional(),
  MIGRATIONS_DIR: z.string().optional(),
  /** Folder that holds uploaded photos and recordings. */
  UPLOADS_DIR: z.string().default("./data/uploads"),
  /**
   * Base address of a speech-to-text service with an OpenAI-style API, for example http://whisper:8000/v1.
   * Without it, voice notes are kept and wait to be transcribed.
   */
  TRANSCRIBE_URL: z.url().optional(),
  TRANSCRIBE_MODEL: z.string().default("Systran/faster-whisper-large-v3"),
  TRANSCRIBE_API_KEY: z.string().optional(),
  /** A sentence in the style the transcript should have. */
  TRANSCRIBE_PROMPT: z.string().default("A voice note for my journal, written with full punctuation and capital letters."),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join("\n")}`);
  }
  return parsed.data;
}

export function trustedOrigins(env: Env): string[] {
  const extra = env.TRUSTED_ORIGINS.split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return [new URL(env.BASE_URL).origin, ...extra];
}
