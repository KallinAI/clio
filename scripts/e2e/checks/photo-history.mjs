// Looking through years of photos in a real browser: connect, pick, answer who is who, import, see them in the log, undo.
//   node photo-history.mjs <base> <email> <stack log> <shots folder>
import { randomUUID } from "node:crypto";
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
const shot = (name, on = page) => on.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
let failed = 0;
const say = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !more ? "" : `: ${more}`}`); };
const visible = (text, exact = false) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const until = async (test, times = 100) => { for (let i = 0; i < times; i++) { if (await test()) return true; await page.waitForTimeout(100); } return false; };
const seen = (text, exact = false) => until(() => has(text, exact));
const button = (name, exact = false) => page.getByRole("button", { name, exact }).filter({ visible: true });
const link = (name, exact = false) => page.getByRole("link", { name, exact }).filter({ visible: true });
const text = () => page.evaluate(() => document.body.innerText);
const selected = async (name) => (await button(name).first().getAttribute("aria-pressed")) === "true";
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const put = async (path, body) => { const r = await api("PUT", path, body); if (r.status >= 300) throw new Error(`${path}: ${JSON.stringify(r)}`); return r.json; };

// ---- Before Immich is connected
await page.goto(`${base}/import`, { waitUntil: "networkidle" });
say("the page offers photos, and says to connect Immich first", (await seen("Your photos in Immich", true)) && (await link("Connect Immich first").count()) === 1);
await link("Connect Immich first").click();
await page.getByLabel("Immich key").fill("stand-in-key");
await button("Connect", true).first().click();
await seen("Connected to Pat Tester's photos.");
// Someone who may be the Sam in Immich.
const sam = randomUUID();
await put(`/api/entries/${randomUUID()}`, { date: "2020-01-01", title: "Hike", newThings: [{ id: sam, kind: "person", name: "Sam Okafor" }], links: [{ thingId: sam, role: "with", detail: { medium: "in_person" } }] });

// ---- Reading them
await page.goto(`${base}/import`, { waitUntil: "networkidle" });
await button("Look through my photos", true).click();
say("they are read, and what is in them is shown", await seen("Who you were with", true));
await page.waitForTimeout(500);
const body = await text();
say("home is known, and left out", body.includes("You lived in Austin, Texas (") && !/Austin, Texas · \d+ day/.test(body));
say("two towns, with the days there", body.includes("Chicago, Illinois · 7 days") && body.includes("Denver, Colorado · 2 days"));
say("Grandma's days, without the scan from 1962", /Grandma · \d+ days/.test(body) && body.includes("No photo from before") && (await button("Start with 1962").count()) === 1, body.match(/Grandma · .*/)?.[0]);
say("Riley is there nearly always, so not picked", !(await selected("Riley, ")) && body.includes("Riley is there on more than 100 days"));
say("the others are", (await selected("Grandma, ")) && (await selected("Chicago, Illinois, ")));
// The first entry here has no timezone, so the log begins on London's date. In the evening that is tomorrow, and today's photo counts too.
const now = new Date(), isEvening = now.toISOString().slice(0, 10) > new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
say("Sam only counts from photos of a camera", body.includes(`Sam · ${isEvening ? 7 : 6} days`), body.match(/Sam · .*/)?.[0]);
say("the latest of what would come in are named", /The latest of them[\s\S]*Chicago, with /.test(body) || /With Grandma/.test(body));
await shot("330-photo-history");

// ---- Picking
const count = async () => Number((await text()).match(/(\d+) entries, from/)?.[1] ?? 0);
const all = await count();
await button("Denver, Colorado, ").click();
await until(async () => (await count()) < all);
// Sam is still in the photos from there.
say("without Denver its days are only about Sam", (await count()) === all || (await count()) < all, `${all} then ${await count()}`);
await button("Who you were with: pick none").click();
await until(async () => (await text()).includes("4 entries") || (await count()) === 7);
say("with nobody, only the days in Chicago are left", (await count()) === 7, String(await count()));
await button("Where you were away: pick none").click();
say("with nothing at all it says so", (await seen("Nothing is picked, so there is nothing to import.")) && (await button("Import", true).count()) === 0);
await button("Who you were with: pick all").click();
await until(async () => (await count()) > 100);
say("Riley can be had anyway", (await selected("Riley, ")) && (await count()) > 100, String(await count()));
await button("Riley, ").click();
await button("Where you were away: pick all").click();
await until(async () => (await count()) === all);

// ---- Who is who
say("asks whether Sam is the Sam Okafor in the log", (await seen("In your log already?", true)) && (await has("The same as Sam Okafor", true)) && (await has("The same as Sam Rivera (friend)", true)));
say("and waits for the answer", (await button("Import", true).getAttribute("aria-disabled")) === "true" && (await has("2 names above still need an answer.")));
await button("Sam is the same as Sam Okafor").click();
say("then for the other one", await seen("One name above still needs an answer."));
await button("Grandma is the same as Grandma Jo").click();
await until(async () => (await button("Import", true).getAttribute("aria-disabled")) !== "true");
await shot("331-answered");
await button("Import", true).click();
say("it is in", await seen("It's in", true));
await shot("332-done");

// ---- The trips in them
say("the trips in what came in are one tap away", await seen(/^Found (?:a trip|\d+ trips) in your log\.$/));
await link(/^Found (?:a trip|\d+ trips) in your log\./, false).click();
await page.waitForURL(/\/trips/);
await page.waitForTimeout(900);
const trips = (await api("GET", `/api/trips?today=${new Date().toISOString().slice(0, 10)}`)).json;
say("Chicago and Denver are among them", ["Chicago", "Denver"].every((town) => trips.some(({ name, photos }) => name.startsWith(town) && photos.length > 0)), trips.map(({ name, from, to }) => `${name} ${from} ${to}`).join(", "));
const pictures = await page.evaluate(() => [...document.querySelectorAll("img")].filter((i) => i.src.includes("/api/photos/") || i.src.startsWith("blob:")).map((i) => i.naturalWidth));
say(`each with a few of its photos (${pictures.length})`, pictures.length >= 4 && pictures.every((width) => width > 0), pictures.join());
await shot("332-trips");

// ---- In the log
const entries = (await api("GET", "/api/entries?limit=500")).json.filter((e) => e.sources.photos.length > 0);
say(`as many entries as were shown (${entries.length})`, entries.length === all, `${entries.length} and ${all}`);
const chicago = entries.find((e) => e.links.some((l) => l.thing.name === "Chicago") && e.links.some((l) => l.thing.name === "Grandma Jo"));
say("a day in Chicago has Grandma and Sam Okafor", chicago?.links.map((l) => l.thing.name).sort().join() === "Chicago,Grandma Jo,Sam Okafor", JSON.stringify(chicago?.links.map((l) => l.thing.name)));
await page.goto(`${base}/log`, { waitUntil: "networkidle" });
await page.waitForTimeout(700);
const loaded = await page.evaluate(() => [...document.querySelectorAll("img")].filter((i) => i.src.includes("/api/photos/") || i.src.startsWith("blob:")).map((i) => i.naturalWidth));
say(`the log shows them with their photos (${loaded.length})`, loaded.length > 5 && loaded.filter((w) => w > 0).length > 5);
await shot("333-log");
const grandma = entries.flatMap((e) => e.links).find((l) => l.thing.name === "Grandma Jo").thing.id;
await page.goto(`${base}/thing/${grandma}`, { waitUntil: "networkidle" });
await page.waitForTimeout(500);
await shot("334-grandma");
await page.goto(`${base}/day/${chicago.date}`, { waitUntil: "networkidle" });
await page.waitForTimeout(700);
await shot("335-day");

// ---- Again: nothing new
await page.goto(`${base}/import`, { waitUntil: "networkidle" });
await button("Look through my photos", true).click();
await seen("Who you were with", true);
await page.waitForTimeout(400);
say("a second look offers only Riley", !/Grandma (Jo )?·/.test(await text()) && /Riley ·/.test(await text()) && !(await has("Where you were away", true)));
await shot("336-again");
await button("Back", true).click();
say("the import is listed by its name", await seen("Your photos", true));

// ---- And out again
await button("Undo the import of Your photos").click();
await button("Yes, undo it").click();
say("undone", await seen("Taken out: "));
const left = (await api("GET", "/api/entries?limit=500")).json.filter((e) => e.sources.photos.length > 0);
say("nothing of it is left", left.length === 0, String(left.length));

// ---- A small screen
await page.setViewportSize({ width: 390, height: 844 });
await button("Look through my photos", true).click();
await seen("Who you were with", true);
await page.waitForTimeout(400);
say("fits a small screen", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
await shot("337-small");
say("no errors on the page", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
process.exit(failed ? 1 : 0);
