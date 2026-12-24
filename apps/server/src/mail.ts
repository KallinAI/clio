import nodemailer from "nodemailer";
import type { Env } from "./env.ts";

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

/** Prints mail to the server log. Used until an email service is configured. */
export class ConsoleMailer implements Mailer {
  async send(mail: Mail): Promise<void> {
    console.log(`\n--- mail to ${mail.to}: ${mail.subject} ---\n${mail.text}\n---\n`);
  }
}

/** Keeps mail in memory so tests can read the login code. */
export class MemoryMailer implements Mailer {
  readonly sent: Mail[] = [];
  async send(mail: Mail): Promise<void> {
    this.sent.push(mail);
  }
  last(to: string): Mail | undefined {
    return this.sent.findLast((m) => m.to === to);
  }
}

export class SmtpMailer implements Mailer {
  readonly #transport: ReturnType<typeof nodemailer.createTransport>;
  readonly #from: string;
  constructor(smtpUrl: string, from: string) {
    this.#transport = nodemailer.createTransport(smtpUrl);
    this.#from = from;
  }
  async send(mail: Mail): Promise<void> {
    await this.#transport.sendMail({ from: this.#from, to: mail.to, subject: mail.subject, text: mail.text });
  }
}

/**
 * Sends through the mail service. If that fails or takes too long, says why in
 * the server log and prints the message there instead, so a login code is never
 * lost to a mail outage (scripts/login-code.sh reads it from the log).
 */
export class FallbackMailer implements Mailer {
  readonly #primary: Mailer;
  readonly #fallback: Mailer;
  readonly #timeoutMs: number;
  readonly #log: (line: string) => void;
  constructor(primary: Mailer, fallback: Mailer, options: { timeoutMs?: number; log?: (line: string) => void } = {}) {
    this.#primary = primary;
    this.#fallback = fallback;
    this.#timeoutMs = options.timeoutMs ?? 20_000;
    this.#log = options.log ?? console.error;
  }
  async send(mail: Mail): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.#primary.send(mail),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("the mail service did not answer in time")), this.#timeoutMs);
        }),
      ]);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.#log(`Could not email ${mail.to}: ${reason}. The message is printed here instead.`);
      await this.#fallback.send(mail);
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Sends as usual, but only prints to the server log what is for one of the listed test accounts.
 * A check that logs in there must not put a code into an inbox where somebody is waiting for their own.
 */
export class TestAccountMailer implements Mailer {
  readonly #inner: Mailer;
  readonly #addresses: Set<string>;
  readonly #log: Mailer;
  constructor(inner: Mailer, addresses: string[], log: Mailer = new ConsoleMailer()) {
    this.#inner = inner;
    this.#addresses = new Set(addresses.map((address) => address.toLowerCase()));
    this.#log = log;
  }
  async send(mail: Mail): Promise<void> {
    await (this.#addresses.has(mail.to.toLowerCase()) ? this.#log : this.#inner).send(mail);
  }
}

/**
 * Caps how many login mails one address is sent in a stretch of time, whoever asks.
 * This is what stops a stranger from flooding an inbox, or from getting endless
 * fresh codes to guess at.
 */
export class SendThrottle {
  readonly #max: number;
  readonly #windowMs: number;
  readonly #sent = new Map<string, number[]>();
  constructor(max = 5, windowMs = 15 * 60_000) {
    this.#max = max;
    this.#windowMs = windowMs;
  }
  /** True when another mail may go to this address now. Counts it if so. */
  allow(address: string, now: number = Date.now()): boolean {
    const key = address.toLowerCase();
    const recent = (this.#sent.get(key) ?? []).filter((at) => now - at < this.#windowMs);
    if (recent.length >= this.#max) {
      this.#sent.set(key, recent);
      return false;
    }
    recent.push(now);
    this.#sent.set(key, recent);
    return true;
  }
}

export function createMailer(env: Env): Mailer {
  if (!env.SMTP_URL) return new ConsoleMailer();
  const service = new FallbackMailer(new SmtpMailer(env.SMTP_URL, env.MAIL_FROM), new ConsoleMailer());
  const testAccounts = env.TEST_ACCOUNT_EMAILS.split(",")
    .map((address) => address.trim())
    .filter(Boolean);
  return testAccounts.length > 0 ? new TestAccountMailer(service, testAccounts) : service;
}
