import { describe, expect, it } from "vitest";
import { FallbackMailer, type Mail, type Mailer, MemoryMailer } from "../src/mail.ts";

const mail: Mail = { to: "owner@example.com", subject: "123456 is your Forget Me Not code", text: "Your login code is 123456" };

function failing(message: string): Mailer {
  return {
    async send() {
      throw new Error(message);
    },
  };
}

describe("login email", () => {
  it("goes through the mail service when it works, and nowhere else", async () => {
    const service = new MemoryMailer();
    const log = new MemoryMailer();
    const lines: string[] = [];
    await new FallbackMailer(service, log, { log: (line) => lines.push(line) }).send(mail);
    expect(service.sent).toEqual([mail]);
    expect(log.sent).toEqual([]);
    expect(lines).toEqual([]);
  });

  it("is printed to the server log, with the reason, when the mail service refuses it", async () => {
    const log = new MemoryMailer();
    const lines: string[] = [];
    const mailer = new FallbackMailer(failing("550 The domain is not verified"), log, { log: (line) => lines.push(line) });
    await expect(mailer.send(mail)).resolves.toBeUndefined();
    expect(log.sent).toEqual([mail]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("550 The domain is not verified");
    expect(lines[0]).not.toContain("123456");
  });

  it("does not leave a login waiting on a mail service that never answers", async () => {
    const log = new MemoryMailer();
    const lines: string[] = [];
    const hangs: Mailer = { send: () => new Promise(() => undefined) };
    const started = Date.now();
    await new FallbackMailer(hangs, log, { timeoutMs: 50, log: (line) => lines.push(line) }).send(mail);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(log.sent).toEqual([mail]);
    expect(lines[0]).toContain("did not answer in time");
  });
});
