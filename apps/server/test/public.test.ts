import { randomBytes, randomUUID } from "node:crypto";
import type { NoteDTO } from "@clio/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AlsoLogMailer, MemoryMailer, SendThrottle } from "../src/mail.ts";
import { createUser } from "../src/users.ts";
import { BASE_URL, createTestContext, type TestContext } from "./helpers.ts";

/** What protects the server now that its login page is on the internet. */

const OWNER = "owner@example.com";
let t: TestContext;

beforeAll(async () => {
  // These tests are about the limits themselves, so they are switched on here.
  t = await createTestContext({ RATE_LIMIT_IN_TESTS: "true" });
  await createUser(t.db, { email: OWNER, name: "Owner" });
});
afterAll(async () => {
  await t.cleanup();
});

const from = (address: string) => ({ "x-forwarded-for": address });
const askForCode = (email: string, address: string) =>
  t.post("/api/auth/email-otp/send-verification-otp", { email, type: "sign-in" }, from(address));
const tryCode = (email: string, otp: string, address: string) =>
  t.post("/api/auth/sign-in/email-otp", { email, otp }, from(address));
const codeIn = (text: string | undefined) => /\b(\d{6})\b/.exec(text ?? "")?.[1] ?? "";

describe("login from the internet", () => {
  it("stops one address from asking for code after code", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) statuses.push((await askForCode("nobody@example.com", "203.0.113.10")).status);
    expect(statuses.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
    expect(statuses.slice(5)).toEqual([429, 429]);
    // Someone else is not held up by that.
    expect((await askForCode("nobody@example.com", "203.0.113.11")).status).toBe(200);
  });

  it("sends nothing to an address that has no account", async () => {
    const stranger = "stranger@example.org";
    expect((await askForCode(stranger, "203.0.113.40")).status).toBe(200);
    const link = await t.post("/api/auth/sign-in/magic-link", { email: stranger }, from("203.0.113.41"));
    expect(link.status).toBeLessThan(500);
    expect(t.mailer.sent.filter((mail) => mail.to === stranger)).toEqual([]);
  });

  it("sends one inbox only so many codes, however many addresses ask", async () => {
    const before = t.mailer.sent.filter((mail) => mail.to === OWNER).length;
    for (let i = 0; i < 9; i++) expect((await askForCode(OWNER, `198.51.100.${i + 1}`)).status).toBe(200);
    expect(t.mailer.sent.filter((mail) => mail.to === OWNER).length - before).toBe(5);
  });

  it("kills a code after three wrong guesses, even if the fourth guess is right", async () => {
    const email = "guessed@example.com";
    await createUser(t.db, { email, name: "Guessed" });
    expect((await askForCode(email, "192.0.2.1")).status).toBe(200);
    const real = codeIn(t.mailer.last(email)?.text);
    expect(real).toMatch(/^\d{6}$/);
    const wrong = real === "000000" ? "111111" : "000000";
    for (let i = 0; i < 3; i++) expect((await tryCode(email, wrong, "192.0.2.1")).status).not.toBe(200);
    const late = await tryCode(email, real, "192.0.2.1");
    expect(late.status).not.toBe(200);
    expect(late.headers.getSetCookie().join(";")).not.toContain("session_token");
  });

  it("stops one address from guessing codes over and over", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await tryCode(OWNER, "123456", "192.0.2.50")).status);
    expect(statuses.filter((status) => status === 429).length).toBeGreaterThanOrEqual(2);
    expect(statuses).not.toContain(200);
  });
});

describe("pages and files served to a browser", () => {
  it("cannot be framed by another site and are HTTPS only", async () => {
    const res = await t.get("/health");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("strict-transport-security")).toContain("max-age=");
  });

  it("never serves an upload as a web page", async () => {
    const plain = await createTestContext();
    try {
      await createUser(plain.db, { email: OWNER, name: "Owner" });
      const cookie = await plain.login(OWNER);
      const headers = { origin: BASE_URL, cookie };
      const send = async (mimeType: string, bytes: Uint8Array) => {
        const clientId = randomUUID();
        const noteId = randomUUID();
        const note = await plain.app.request(`/api/notes/${noteId}`, {
          method: "PUT",
          headers: { ...headers, "content-type": "application/json" },
          body: JSON.stringify({
            capturedAt: "2026-12-21T18:04:11.000-06:00",
            timezone: "America/Chicago",
            attachments: [{ clientId, kind: "photo", mimeType, byteSize: bytes.length }],
          }),
        });
        expect(note.status).toBe(201);
        expect((await plain.app.request(`/api/media/${clientId}`, { method: "PUT", headers, body: bytes })).status).toBe(200);
        const inbox = (await (await plain.get("/api/notes?status=inbox", { cookie })).json()) as NoteDTO[];
        const id = inbox.find((n) => n.clientId === noteId)?.media[0]?.id;
        return plain.get(`/api/media/${id}/file`, { cookie });
      };

      const page = await send("text/html", Buffer.from("<script>alert(1)</script>"));
      expect(page.headers.get("content-type")).toBe("application/octet-stream");
      expect(page.headers.get("content-disposition")).toBe("attachment");
      expect(page.headers.get("content-security-policy")).toContain("sandbox");
      await page.arrayBuffer();

      const picture = await send("image/jpeg", randomBytes(256));
      expect(picture.headers.get("content-type")).toBe("image/jpeg");
      expect(picture.headers.get("content-disposition")).toBeNull();
      expect(picture.headers.get("content-security-policy")).toContain("sandbox");
      expect(picture.headers.get("x-content-type-options")).toBe("nosniff");
      await picture.arrayBuffer();
    } finally {
      await plain.cleanup();
    }
  });
});

describe("mail helpers", () => {
  it("lets five through in a quarter of an hour, then waits", () => {
    const throttle = new SendThrottle(5, 15 * 60_000);
    const start = 1_000_000;
    for (let i = 0; i < 5; i++) expect(throttle.allow("Owner@Example.com", start + i)).toBe(true);
    expect(throttle.allow("owner@example.com", start + 10)).toBe(false);
    expect(throttle.allow("other@example.com", start + 10)).toBe(true);
    expect(throttle.allow("owner@example.com", start + 15 * 60_000 + 10)).toBe(true);
  });

  it("prints a test account's mail to the log as well as sending it, and nobody else's", async () => {
    const service = new MemoryMailer();
    const log = new MemoryMailer();
    const mailer = new AlsoLogMailer(service, ["Test@Example.com"], log);
    await mailer.send({ to: "test@example.com", subject: "s", text: "code 1" });
    await mailer.send({ to: "owner@example.com", subject: "s", text: "code 2" });
    expect(service.sent.map((mail) => mail.to)).toEqual(["test@example.com", "owner@example.com"]);
    expect(log.sent.map((mail) => mail.to)).toEqual(["test@example.com"]);
  });
});
