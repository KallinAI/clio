// A calendar that answers like Google's secret iCal address: a few made-up events for today and
// the two days before, and one that repeats. Connect it with http://127.0.0.1:<port>/private-stand-in/basic.ics
//   node scripts/e2e/fake-calendar.mjs <port>
import { createServer } from "node:http";

const port = Number(process.argv[2]);
const two = (value) => String(value).padStart(2, "0");
const day = (back) => {
  const at = new Date();
  return new Date(at.getFullYear(), at.getMonth(), at.getDate() - back);
};
const dateOnly = (back) => `${day(back).getFullYear()}${two(day(back).getMonth() + 1)}${two(day(back).getDate())}`;
/** A moment by this machine's clock, written in UTC the way Google does. */
const moment = (back, hour, minute = 0) => new Date(day(back).getTime() + (hour * 60 + minute) * 60_000).toISOString().replace(/[-:]|\.\d+/g, "");

const event = (uid, lines) => ["BEGIN:VEVENT", `UID:${uid}@stand-in`, "DTSTAMP:20261201T000000Z", ...lines, "END:VEVENT"];
const timed = (uid, back, from, to, title, more = []) => event(uid, [`DTSTART:${moment(back, ...from)}`, `DTEND:${moment(back, ...to)}`, `SUMMARY:${title}`, ...more]);

function calendar() {
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//stand-in//EN", "X-WR-CALNAME:tester@example.test",
    ...[0, 1, 2].flatMap((back) => [
      ...event(`birthday-${back}`, [`DTSTART;VALUE=DATE:${dateOnly(back)}`, "SUMMARY:Dana's birthday"]),
      ...timed(`lunch-${back}`, back, [12, 30], [13, 30], "Lunch with Sam", ["LOCATION:Joe's Diner\\, 12 Main St\\, Springfield\\, IL 62701"]),
      ...timed(`call-${back}`, back, [15], [15, 30], "Call Grandma", ["LOCATION:https://meet.example.test/abc-defg"]),
      ...timed(`concert-${back}`, back, [20], [22, 30], "Concert", ["LOCATION:The Blue Door\\, 5 Elm St\\, Springfield\\, IL 62701"]),
      ...timed(`off-${back}`, back, [18], [19], "Called off", ["STATUS:CANCELLED"]),
    ]),
    ...event("standup", [`DTSTART:${moment(30, 9)}`, `DTEND:${moment(30, 9, 15)}`, "RRULE:FREQ=DAILY", "SUMMARY:Morning swim"]),
    "END:VCALENDAR", "",
  ].join("\r\n");
}

createServer((req, res) => {
  if (req.url !== "/private-stand-in/basic.ics") return void res.writeHead(404).end();
  res.writeHead(200, { "content-type": "text/calendar; charset=UTF-8" }).end(calendar());
}).listen(port, "127.0.0.1", () => console.log(`stand-in calendar on ${port}`));
