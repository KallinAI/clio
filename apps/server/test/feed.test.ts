import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFeedReader, FeedProblem, isPublicAddress } from "../src/connect/feed.ts";

const CALENDAR = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n";

let host: string;
let answer: RequestListener;
const seen: { url: string | undefined; headers: Record<string, unknown> }[] = [];
const server = createServer((req, res) => {
  seen.push({ url: req.url, headers: req.headers });
  answer(req, res);
});

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => void server.close(() => resolve())));

async function problem(address: string, read = createFeedReader()): Promise<FeedProblem> {
  const error = await read(address).then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error, address).toBeInstanceOf(FeedProblem);
  return error as FeedProblem;
}

describe("where a calendar address may lead", () => {
  it("is out to the internet and nowhere else", () => {
    for (const address of ["142.250.80.46", "8.8.8.8", "2607:f8b0:4006:81f::200e"]) expect(isPublicAddress(address), address).toBe(true);
    for (const address of [
      "127.0.0.1", "10.1.2.3", "172.17.0.1", "172.31.255.255", "192.168.1.10", "100.101.102.103", "169.254.169.254", "0.0.0.0", "224.0.0.1", "255.255.255.255",
      "::1", "::", "fe80::1", "fd7a:115c:a1e0::1", "::ffff:127.0.0.1", "::ffff:192.168.1.1", "64:ff9b::a00:1", "2002:7f00:1::", "2001:db8::1", "localhost", "",
    ]) {
      expect(isPublicAddress(address), address).toBe(false);
    }
  });

  it("is refused before anything is sent when it is not a public https address", async () => {
    const before = seen.length;
    expect((await problem("not an address")).message).toContain("not a web address");
    expect((await problem("http://calendar.example.com/a.ics")).message).toContain("https://");
    expect((await problem("file:///etc/passwd")).reason).toBe("address");
    expect((await problem("https://pat:secret@calendar.example.com/a.ics")).message).toContain("name and password");
    // An address in numbers, also written in the odd ways that mean the same.
    for (const address of [`https://${host}/a.ics`, "https://127.1/", "https://2130706433/", "https://0x7f.1/", "https://[::1]/a.ics", "https://localhost/a.ics", "https://immich/a.ics"]) {
      expect((await problem(address)).message, address).toContain("private network");
    }
    expect(seen.length).toBe(before);
  });

  it("is refused when a name on the internet points at a private address", async () => {
    // localtest.me is made for this: everything under it is 127.0.0.1. Without a network the name is simply not found.
    const refused = await problem("https://calendar.localtest.me/a.ics");
    expect(refused.reason === "address" || refused.reason === "away").toBe(true);
  });
});

describe("reading a calendar from its address", () => {
  // A host of your own that was named in the settings, which is also how these tests get to one.
  const read = (path: string) => createFeedReader(`other.example, ${host}`)(`http://${host}${path}`);
  const refused = (path: string) => problem(`http://${host}${path}`, createFeedReader(host));

  it("gives the text, packed or not, and says nothing about who asks", async () => {
    answer = (_req, res) => void res.end(CALENDAR);
    expect(await read("/private-abc/basic.ics#top")).toBe(CALENDAR);
    expect(seen.at(-1)?.url).toBe("/private-abc/basic.ics");
    expect(JSON.stringify(seen.at(-1)?.headers).toLowerCase()).not.toMatch(/clio|forget/);
    answer = (_req, res) => void res.writeHead(200, { "content-encoding": "gzip" }).end(gzipSync(CALENDAR));
    expect(await read("/a.ics")).toBe(CALENDAR);
  });

  it("follows a redirect, but not into the private network and not in circles", async () => {
    answer = (req, res) => (req.url === "/old.ics" ? void res.writeHead(302, { location: "/new.ics" }).end() : void res.end(CALENDAR));
    expect(await read("/old.ics")).toBe(CALENDAR);
    answer = (_req, res) => void res.writeHead(302, { location: "https://192.168.1.1/admin" }).end();
    expect((await refused("/a.ics")).message).toContain("private network");
    answer = (_req, res) => void res.writeHead(302, { location: "/again.ics" }).end();
    expect((await refused("/a.ics")).reason).toBe("gone");
  });

  it("tells an address that is gone from a service that is having a bad moment", async () => {
    for (const [status, reason] of [[404, "gone"], [403, "gone"], [500, "away"], [429, "away"]] as const) {
      answer = (_req, res) => void res.writeHead(status).end("no");
      expect((await refused("/private-abc/basic.ics")).reason, String(status)).toBe(reason);
    }
    answer = (req) => void req.socket.destroy();
    expect((await refused("/a.ics")).reason).toBe("away");
    expect((await problem("http://127.0.0.1:1/a.ics", createFeedReader("127.0.0.1:1"))).reason).toBe("away");
    answer = (_req, res) => void res.writeHead(200, { "content-encoding": "gzip" }).end("not packed at all");
    expect((await refused("/a.ics")).reason).toBe("away");
  });

  it("never repeats the address in what it says", async () => {
    for (const status of [404, 500]) {
      answer = (_req, res) => void res.writeHead(status).end();
      const { message, stack } = await refused("/private-0123456789abcdef/basic.ics");
      expect(`${message} ${stack}`).not.toContain("0123456789abcdef");
    }
  });

  it("stops at a calendar that is far too large, also when it is packed small", async () => {
    answer = (_req, res) => void res.writeHead(200, { "content-encoding": "gzip" }).end(gzipSync(Buffer.alloc(45_000_000, 32)));
    expect((await refused("/a.ics")).message).toContain("too large");
  });
});
