// Once a day is over, the assistant takes who was there and where from the photos and the calendar. In a real browser.
//   node around.mjs <base> <email> <stack log> <shots folder>
import { execFileSync } from "node:child_process";
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const REPO = new URL("../../..", import.meta.url).pathname.replace(/\/$/, "");
const { browser, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
let shotAt = 0;
await page.setViewportSize({ width: 430, height: 1300 });
const shot = async (name) => { await page.waitForTimeout(350); await page.screenshot({ path: `${shots}/${900 + shotAt++}-${name}.png` }); };
let failed = 0;
const say = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !more ? "" : `: ${more}`}`); };
const visible = (text, exact = false) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const until = async (test, times = 80) => { for (let i = 0; i < times; i++) { if (await test()) return true; await page.waitForTimeout(100); } return false; };
const seen = (text, exact = false, times = 80) => until(() => has(text, exact), times);
const gone = (text, exact = false) => until(async () => !(await has(text, exact)));
const button = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const uuid = () => crypto.randomUUID();
const two = (v) => String(v).padStart(2, "0");
const ago = (days) => { const now = new Date(); const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days); return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`; };
const day = async (date) => (await api("GET", `/api/days/${date}`)).json;
const said = (entry) => (entry?.links ?? []).map(({ role, thing }) => `${role} ${thing.name}`).sort().join(", ");
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const write = (date, time, text) => api("PUT", `/api/notes/${uuid()}`, { capturedAt: new Date(`${date}T${time}:00`).toISOString(), timezone: zone, text });
const read = (date, count) => until(async () => { const { notes } = await day(date); return notes.length === count && notes.every(({ reading }) => reading === "done"); });
const night = () => execFileSync("npx", ["tsx", "src/cli/go-over.ts", email], { cwd: `${REPO}/apps/server`, encoding: "utf8", env: process.env }).trim().split("\n").map((line) => `     ${line}`).join("\n");

// Somebody whose whole name the log has, and Immich only half of it.
const riley = uuid();
await api("PUT", `/api/entries/${uuid()}`, { date: "2020-01-01", title: "Met Riley", body: null, tags: [], newThings: [{ id: riley, kind: "person", name: "Riley Novak", data: {} }], links: [{ thingId: riley, role: "with", detail: { medium: "in_person" } }] });
// A day is over at four in the morning, so shortly after midnight the last one that is over is the day before yesterday.
const [open1, dinner, yesterday, chats] = [ago(20), ago(10), ago(new Date().getHours() < 4 ? 2 : 1), ago(12)];
await write(chats, "17:45", "Planned the camping with Dana, we can use her tent");
await write(chats, "20:45", "Long call with Theo");
await write(open1, "20:10", "Dinner was so good");
await write(dinner, "20:40", "Dinner with Dana");
await write(yesterday, "14:00", "Lunch was great");
await write(yesterday, "23:00", "The concert was loud");
say("the notes are read", await read(open1, 1) && await read(dinner, 1) && await read(yesterday, 2) && await read(chats, 2));
console.log(night());
say("without connections nothing is added", said((await day(yesterday)).entries[0]) === "" && (await day(open1)).asked.length === 0);

await page.goto(`${base}/connections`, { waitUntil: "networkidle" });
say("the page says what becomes of it", await seen("it also takes from them who was there and where") && await has("Each night, the ones of something you wrote about go on that entry") && await has("When you wrote about it, your entry gets who was there and where from it.") && await has("A screenshot goes on the entry that says the same as what is written in it."));
await shot("around-connections");
say("Immich is connected", (await api("PUT", "/api/connections/immich", { key: "stand-in-key" })).status === 200);
const calendar = `http://${process.env.CALENDAR_LOCAL_HOSTS}/private-stand-in/basic.ics`;
const connected = await api("POST", "/api/connections/calendars", { address: calendar, timezone: zone });
say("the calendar too", connected.status < 300, JSON.stringify(connected));
console.log(night());

// ── From the calendar ──────────────────────────────────────────────────────
await page.goto(`${base}/day/${yesterday}`, { waitUntil: "networkidle" });
const entry = async (date, title) => (await day(date)).entries.find((one) => one.title === title);
say("a concert that was planned says where it was", said(await entry(yesterday, "The concert was loud")) === "at The Blue Door", said(await entry(yesterday, "The concert was loud")));
say("and the page says that this is from the calendar", await seen("Filled in for you. From your calendar: The Blue Door.", true));
const plan = `Was this "Lunch with Sam" from your calendar? It was planned at Joe's Diner.`;
say("a lunch that may be the one that was planned is asked about", await seen(plan, true) && said(await entry(yesterday, "Lunch was great")) === "");
await shot("around-calendar");
await button(`${plan} Yes`).click();
say("a yes says who and where", await gone(plan, true) && await until(async () => said(await entry(yesterday, "Lunch was great")) === "at Joe's Diner, with Sam Rivera"), said(await entry(yesterday, "Lunch was great")));
say("and the event is marked as used", await until(async () => (await api("GET", `/api/days/${yesterday}/events`)).json.events.some(({ title, usedIn }) => title === "Lunch with Sam" && usedIn.length === 1)));
await shot("around-calendar-yes");

// ── From the photos ────────────────────────────────────────────────────────
await page.goto(`${base}/day/${open1}`, { waitUntil: "networkidle" });
const who = `Is "Riley" in your photos Riley Novak?`;
say("the photo of a dinner is on its entry", (await entry(open1, "Dinner was so good")).sources.photos.length === 1 && await seen("Used in: Dinner was so good", true));
say("somebody in it who may be in the log is asked about", await seen(who, true));
const pictures = () => page.getByRole("imagebutton").filter({ visible: true }).count().then(async (count) => count || page.getByLabel("Photo. Tap to see it larger.").filter({ visible: true }).count());
say("with the photo next to the question", await until(async () => (await pictures()) >= 3), String(await pictures()));
await shot("around-face");
await button(`${who} Yes, Riley Novak`).click();
say("a yes puts them on the entry", await gone(who, true) && await until(async () => said(await entry(open1, "Dinner was so good")) === "with Riley Novak"), said(await entry(open1, "Dinner was so good")));
say("and the page says that this is from the photos", await seen("Filled in for you. From your photos: Riley Novak.", true));
say("the photo beside it knows them too", await seen("With Riley Novak", true) && !(await has("Who is that in your log?")));
await shot("around-face-yes");

console.log(night());
await page.goto(`${base}/questions`, { waitUntil: "networkidle" });
const its = "Is your photo from 7:00 PM from this? It shows Riley Novak.";
say("a photo that may be of a dinner is among the questions", await seen(its, true), JSON.stringify((await api("GET", "/api/questions")).json.questions.map(({ text }) => text)));
say("and is shown there", await until(async () => (await pictures()) === 1), String(await pictures()));
await shot("around-question");
await button(`${its} No`).click();
say("after a no it is not asked again", await gone(its, true));
console.log(night());
say("and nothing was added", said(await entry(dinner, "Dinner with Dana")) === "with Dana" && !(await day(dinner)).asked.some(({ kind }) => kind === "photos") && (await entry(dinner, "Dinner with Dana")).sources.photos.length === 0, said(await entry(dinner, "Dinner with Dana")));

// ── From what was on the screen ────────────────────────────────────────────
await page.goto(`${base}/day/${chats}`, { waitUntil: "networkidle" });
const [camping, call] = ["Planned the camping with Dana, we can use her tent", "Long call with Theo"];
const screenshots = page.getByLabel("Screenshot. Tap to see it larger.").filter({ visible: true });
say("a screenshot of the chat about it is on the entry", (await entry(chats, camping)).sources.photos.map(({ kind }) => kind).join() === "screenshot" && await seen(`Used in: ${camping}`, true));
say("which says who it was with as before", said(await entry(chats, camping)) === "with Dana", said(await entry(chats, camping)));
say("the day shows what there is", await seen("1 screenshot", true) && !(await has("1 photo", true)) && await until(async () => (await screenshots.count()) === 4), String(await screenshots.count()));
await shot("around-screenshots");
// The whole chat, which is much longer than the screen.
await screenshots.first().click();
const large = page.getByRole("button", { name: "Close photo", exact: true });
const picture = () => large.locator("img").last().evaluate((img) => { const { width, height, top } = img.getBoundingClientRect(); return { width: Math.round(width), height: Math.round(height), top: Math.round(top), isThere: img.complete && img.naturalWidth > 0 }; });
say("a long one is as wide as the page", await until(async () => { const { width, height, isThere } = await picture(); return isThere && width === 430 && height > 1500; }), JSON.stringify(await picture()));
await shot("around-long");
await page.mouse.move(215, 600);
await page.mouse.wheel(0, 900);
say("and scrolls to its end", await until(async () => { const { height, top } = await picture(); return top < 0 && top + height <= 1302; }), JSON.stringify(await picture()));
await shot("around-long-end");
await large.click({ position: { x: 200, y: 1000 } });
say("a tap closes it", await until(async () => (await large.count()) === 0));
const maybe = "Is your screenshot from 8:20 PM about this?";
say("one that may be of an entry is asked about", await seen(maybe, true) && (await entry(chats, call)).sources.photos.length === 0);
await button(`${maybe} Yes`).click();
say("a yes puts it there", await gone(maybe, true) && await until(async () => (await entry(chats, call)).sources.photos.length === 1) && await seen(`Used in: ${call}`, true));
await shot("around-screenshot-yes");

// ── The way back ───────────────────────────────────────────────────────────
await page.goto(`${base}/day/${open1}`, { waitUntil: "networkidle" });
await seen("From your photos: Riley Novak.");
await page.getByRole("button", { name: "Just my words for Dinner was so good", exact: true }).click();
say("just my words takes all of it off", await gone("From your photos: Riley Novak.") && await until(async () => { const one = await entry(open1, "Dinner was so good"); return one.links.length === 0 && one.sources.photos.length === 0; }));
console.log(night());
say("and it stays off", (await entry(open1, "Dinner was so good")).links.length === 0);
await shot("around-own-words");

say("no errors on the page", errors.length === 0, errors.join(" | "));
await browser.close();
process.exit(failed ? 1 : 0);
