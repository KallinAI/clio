import { expo } from "@better-auth/expo";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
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

/**
 * Login is by emailed code or emailed link. There is no password and no sign-up:
 * accounts are created ahead of time with the `user:create` command, and both
 * login methods refuse an address that has no account.
 */
export function createAuth(deps: { db: Db; env: Env; mailer: Mailer; log?: (line: string) => void }) {
  const { db, env, mailer, log = console.warn } = deps;
  const throttle = new SendThrottle();

  /**
   * Sends login mail, but only to an address that has an account, and not if that
   * address has been sent too much lately. Without the first check anyone on the
   * internet could make this server email a stranger.
   */
  async function sendLoginMail(mail: { to: string; subject: string; text: string }): Promise<void> {
    if (!(await findUserByEmail(db, mail.to))) return;
    if (!throttle.allow(mail.to)) {
      log(`Too many login emails were asked for ${mail.to}. Not sending another for a while.`);
      return;
    }
    await mailer.send(mail);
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
        storeOTP: "hashed",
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
