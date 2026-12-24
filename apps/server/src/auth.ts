import { expo } from "@better-auth/expo";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createAuthMiddleware } from "better-auth/api";
import { emailOTP } from "better-auth/plugins/email-otp";
import { magicLink } from "better-auth/plugins/magic-link";
import type { Db } from "./db/client.ts";
import * as schema from "./db/schema.ts";
import { type Env, trustedOrigins } from "./env.ts";
import { type Mailer, SendThrottle } from "./mail.ts";
import { findUserByEmail } from "./users.ts";

/** The app's deep-link scheme. The phone app identifies itself with it when logging in. */
export const APP_SCHEME = "forgetmenot";

const DAY = 60 * 60 * 24;

/** What has a code or a link made and mailed, and what that answers. */
const ASKS_FOR_MAIL: Record<string, object> = { "/email-otp/send-verification-otp": { success: true }, "/sign-in/magic-link": { status: true } };

/**
 * Login is by emailed code or emailed link. There is no password and no sign-up:
 * accounts are created ahead of time with the `user:create` command, and both
 * login methods refuse an address that has no account.
 */
export function createAuth(deps: { db: Db; env: Env; mailer: Mailer; log?: (line: string) => void }) {
  const { db, env, mailer, log = console.warn } = deps;
  const throttle = new SendThrottle();

  /**
   * Sends login mail, but only to an address that has an account. Without that
   * check anyone on the internet could make this server email a stranger.
   */
  async function sendLoginMail(mail: { to: string; subject: string; text: string }): Promise<void> {
    if (await findUserByEmail(db, mail.to)) await mailer.send(mail);
  }

  return betterAuth({
    baseURL: env.BASE_URL,
    secret: env.AUTH_SECRET,
    trustedOrigins: [...trustedOrigins(env), `${APP_SCHEME}://`],
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    emailAndPassword: { enabled: false },
    hooks: {
      // Too much mail for one address is held back here, before a code is made. A code that is made
      // but not mailed would put an end to the last one that was, and give a stranger three more guesses.
      before: createAuthMiddleware(async (ctx) => {
        const answer = ASKS_FOR_MAIL[ctx.path];
        const email: unknown = ctx.body?.email;
        if (!answer || typeof email !== "string" || !(await findUserByEmail(db, email)) || throttle.allow(email)) return;
        log(`Too many login emails were asked for ${email}. Not sending another for a while.`);
        return ctx.json(answer);
      }),
    },
    session: { expiresIn: 90 * DAY, updateAge: DAY },
    // The login endpoints are reachable from the internet, so each address gets few tries.
    // Tests log in over and over from no address at all, so the limit is off there.
    rateLimit: {
      enabled: env.NODE_ENV !== "test" || env.RATE_LIMIT_IN_TESTS,
      storage: "memory",
      window: 60,
      max: 300,
      customRules: {
        "/email-otp/send-verification-otp": { window: 300, max: 5 },
        "/sign-in/email-otp": { window: 300, max: 10 },
        "/sign-in/magic-link": { window: 300, max: 5 },
        "/magic-link/verify": { window: 300, max: 10 },
      },
    },
    // The reverse proxy in front (Caddy, or Tailscale Serve) puts the caller's address here.
    advanced: { ipAddress: { ipAddressHeaders: ["x-forwarded-for"] } },
    plugins: [
      emailOTP({
        disableSignUp: true,
        // Whoever asks again gets the same code again, so it does not matter which of two mails they take it from.
        // For that it has to be readable, with AUTH_SECRET.
        resendStrategy: "reuse",
        storeOTP: "encrypted",
        expiresIn: 10 * 60,
        // Three wrong guesses and the code is dead.
        allowedAttempts: 3,
        async sendVerificationOTP({ email, otp, type }) {
          if (type !== "sign-in") return;
          await sendLoginMail({
            to: email,
            subject: `${otp} is your Forget Me Not code`,
            text: `Your login code is ${otp}\n\nIt works for 10 minutes. If you did not ask for it, ignore this message.`,
          });
        },
      }),
      magicLink({
        disableSignUp: true,
        storeToken: "hashed",
        expiresIn: 10 * 60,
        async sendMagicLink({ email, url }) {
          await sendLoginMail({
            to: email,
            subject: "Your Forget Me Not login link",
            text: `Open this link to log in:\n\n${url}\n\nIt works for 10 minutes. If you did not ask for it, ignore this message.`,
          });
        },
      }),
      expo(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
