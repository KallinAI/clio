import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

/** One event for a calendar. `lines` are its own lines, like "DTSTART:20261221T000000Z". */
export const event = (uid: string, lines: string) => `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTAMP:20261201T000000Z\r\n${lines.replace(/\n/g, "\r\n")}\r\nEND:VEVENT`;
export const calendar = (name: string, ...events: string[]) =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//test//EN", `X-WR-CALNAME:${name}`, ...events, "END:VCALENDAR", ""].join("\r\n");

/** A stand-in for a calendar service, which hands out calendars by their path. */
export async function startFakeCalendar() {
  /** What it answers, by path: a calendar, or a status. */
  const state = { pages: {} as Record<string, string | number>, asked: [] as string[] };
  const server = createServer((req, res) => {
    const page = state.pages[req.url ?? ""] ?? 404;
    state.asked.push(req.url ?? "");
    if (typeof page === "number") res.writeHead(page).end();
    else res.writeHead(200, { "content-type": "text/calendar" }).end(page);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    state,
    host: `127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise<void>((resolve) => void server.close(() => resolve())),
  };
}

export type FakeCalendar = Awaited<ReturnType<typeof startFakeCalendar>>;
