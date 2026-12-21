import { count } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { user } from "../src/db/schema.ts";
import { createUser } from "../src/users.ts";
import { createTestContext, type TestContext } from "./helpers.ts";

let t: TestContext;
const OWNER = "owner@example.com";
const STRANGER = "stranger@example.com";

const userCount = async () => (await t.db.select({ n: count() }).from(user))[0]?.n ?? 0;

beforeAll(async () => {
  t = await createTestContext();
  await createUser(t.db, { email: OWNER, name: "Owner" });
});
afterAll(async () => {
  await t.cleanup();
});

describe("login", () => {
  it("lets the account owner in with an emailed code", async () => {
    const cookie = await t.login(OWNER);
    const me = await t.get("/api/me", { cookie });
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ email: OWNER, name: "Owner" });
  });

  it("refuses a wrong code", async () => {
    await t.post("/api/auth/email-otp/send-verification-otp", { email: OWNER, type: "sign-in" });
    const res = await t.post("/api/auth/sign-in/email-otp", { email: OWNER, otp: "000000" });
    expect(res.status).not.toBe(200);
    expect(res.headers.getSetCookie().join(";")).not.toContain("session_token");
  });

  it("answers 401 without a session", async () => {
    for (const path of ["/api/me", "/api/things", "/api/entries"]) {
      expect((await t.get(path)).status, path).toBe(401);
    }
  });
});

describe("sign-up is off", () => {
  it("does not create an account when a stranger asks for a code", async () => {
    const before = await userCount();
    await t.post("/api/auth/email-otp/send-verification-otp", { email: STRANGER, type: "sign-in" });
    const guess = await t.post("/api/auth/sign-in/email-otp", { email: STRANGER, otp: "123456" });
    expect(guess.status).not.toBe(200);
    expect(await userCount()).toBe(before);
  });

  it("does not create an account even with the code that was generated for a stranger", async () => {
    const before = await userCount();
    await t.post("/api/auth/email-otp/send-verification-otp", { email: STRANGER, type: "sign-in" });
    const code = /\b(\d{6})\b/.exec(t.mailer.last(STRANGER)?.text ?? "")?.[1];
    if (code) {
      const res = await t.post("/api/auth/sign-in/email-otp", { email: STRANGER, otp: code });
      expect(res.status).not.toBe(200);
    }
    expect(await userCount()).toBe(before);
  });

  it("does not create an account through a login link", async () => {
    const before = await userCount();
    await t.post("/api/auth/sign-in/magic-link", { email: STRANGER });
    const url = /(https?:\/\/\S+)/.exec(t.mailer.last(STRANGER)?.text ?? "")?.[1];
    if (url && url.includes("magic-link")) {
      const u = new URL(url);
      await t.get(u.pathname + u.search);
    }
    expect(await userCount()).toBe(before);
  });

  it("has no password sign-up or sign-in", async () => {
    const before = await userCount();
    const signUp = await t.post("/api/auth/sign-up/email", { email: STRANGER, password: "correct horse battery", name: "S" });
    expect(signUp.status).not.toBe(200);
    const signIn = await t.post("/api/auth/sign-in/email", { email: OWNER, password: "anything-at-all" });
    expect(signIn.status).not.toBe(200);
    expect(await userCount()).toBe(before);
  });
});

describe("login link", () => {
  it("lets the account owner in", async () => {
    const sent = await t.post("/api/auth/sign-in/magic-link", { email: OWNER, callbackURL: "/" });
    expect(sent.status).toBe(200);
    const url = /(https?:\/\/\S+)/.exec(t.mailer.last(OWNER)?.text ?? "")?.[1];
    expect(url).toBeDefined();
    const u = new URL(url as string);
    const res = await t.get(u.pathname + u.search);
    const cookie = res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    expect(cookie).toContain("session_token");
    expect((await t.get("/api/me", { cookie })).status).toBe(200);
  });
});
