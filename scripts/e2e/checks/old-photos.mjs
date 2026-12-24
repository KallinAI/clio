// Writing about old photos in a real browser, a day at a time: who is who, words, tag, later, skip, undo, and what became of it.
//   node old-photos.mjs <base> <email> <stack log> <shots folder>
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
const isOn = async (name) => (await button(name, true).first().getAttribute("aria-pressed")) === "true";
const box = () => page.getByLabel("What do you remember?").filter({ visible: true });
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const queue = async () => (await api("GET", "/api/photo-groups")).json;
const heading = async () => (await page.getByRole("heading").filter({ visible: true }).allInnerTexts()).find((t) => /, \d{4}$/.test(t)) ?? "";

// ---- Before Immich is connected
await page.goto(`${base}/`, { waitUntil: "networkidle" });
say("the start page does not speak of old photos", !(await has("Old photos", true)));
await page.goto(`${base}/photos`, { waitUntil: "networkidle" });
say("the page says that Immich is not connected", await seen("Clio takes your old photos from Immich, and that is not connected."));
await link("Your connections").click();
await page.getByLabel("Immich key").fill("stand-in-key");
say("a key should have album.read as well", await has("album.read"));
await button("Connect", true).first().click();
await seen("Connected to Pat Tester's photos.");
say("then the way there is on that page", (await link("Write about your old photos").count()) === 1);

// ---- The first time
await page.goto(`${base}/`, { waitUntil: "networkidle" });
say("the start page offers the first ones", (await seen("Old photos", true)) && (await has("Look at the first ones")));
await shot("630-start-first");
await link("Look through your old photos").click();
say("the first day of the album comes up", await seen("Chicago with Grandma, 1 of 4"));
const first = (await queue()).groups[0];
await page.waitForTimeout(400);
const body = await text();
say("with its date, times and count", /9:30 AM to 8:15 PM · 3 photos/.test(body) && (await heading()).includes(first.date.slice(0, 4)), body.slice(0, 300));
say("the town is picked", await isOn("At Chicago, Illinois"));
const pictures = () => page.evaluate(() => [...document.querySelectorAll("img")].filter((i) => i.src.includes("/api/photos/") || i.src.startsWith("blob:")).map((i) => i.naturalWidth));
await until(async () => (await pictures()).filter((w) => w > 0).length >= 4);
say(`the photos are there (${(await pictures()).length})`, (await pictures()).filter((w) => w > 0).length >= 4);
say("it asks who Grandma is", await has("Immich recognizes Grandma here."));
await shot("631-first");
// Picking one quickly after the other. A small picture that is loaded again while it fades in stays invisible.
let again = 0;
const count = (request) => { if (/\/api\/photos\/.+size=small/.test(request.url())) again++; };
page.on("request", count);
const small = page.locator('[aria-label^="Photo. Tap to see it larger"]').filter({ visible: true });
for (const n of [1, 2, 1, 2, 0]) { await small.nth(n).click(); await page.waitForTimeout(60); }
await page.waitForTimeout(800);
page.off("request", count);
say("picking another photo loads no small one again", again === 0, `${again} times`);
const inSight = await small.evaluateAll((boxes) => boxes.map((box) => [...box.querySelectorAll("img")].some((img) => img.naturalWidth > 0 && getComputedStyle(img).opacity === "1")));
say("and all of them stay in sight", inSight.length === 3 && inSight.every(Boolean), JSON.stringify(inSight));

// ---- Who is who
await button("Grandma Jo", true).click();
say("Grandma Jo is there, and Sam comes next", (await seen("Immich recognizes Sam here.")) && (await isOn("With Grandma Jo")));
await button("Sam is someone new").click();
say("Sam is new", (await seen("Sam (new)", true)) && !(await has("Immich recognizes")));

// ---- Words, kept while you are somewhere else
await box().fill("Dinner at Joe's with Sam, and Grandma told the story of the boat again");
await page.goto(`${base}/`, { waitUntil: "networkidle" });
say("the start page shows the next one, with its photo", (await seen("What do you remember?")) && (await has("Chicago with Grandma", true)));
await shot("632-start-next");
await page.getByRole("link", { name: /^Write about your photos of/ }).filter({ visible: true }).click();
await seen("Chicago with Grandma, 1 of 4");
say("the words are still there", (await box().inputValue()).startsWith("Dinner at Joe's with Sam"));
await button("Sam is someone new").click();
say("the album's name is offered as a tag, not put on", (await button("With the tag Chicago with Grandma", true).count()) === 1 && !(await isOn("With the tag Chicago with Grandma")));
await button("With the tag Chicago with Grandma", true).click();
await shot("633-ready");
await button("Save and next", true).click();
say("saved, and the next day is there", (await seen("Saved for ")) && (await seen("Chicago with Grandma, 2 of 4")));
say("the box is empty again", (await box().inputValue()) === "");
await until(async () => (await queue()).groups[0].id !== first.id);
say("the tag stays on for the rest of the album", await until(() => isOn("With the tag Chicago with Grandma")));
say("both are known now, and nobody is asked about", (await seen("Sam", true)) && !(await has("Immich recognizes")));
await shot("634-next");

// ---- What became of it
const entryOf = async (date) => (await api("GET", `/api/days/${date}`)).json.entries[0];
await until(async () => (await entryOf(first.date))?.sources.notes[0]?.reading === "done");
const entry = await entryOf(first.date);
say("the entry has the words, the photos and the tag", entry.title === "Dinner at Joe's with Sam, and Grandma told the story of the boat again" && entry.sources.photos.length === 3 && entry.tags.includes("Chicago with Grandma"), JSON.stringify([entry.title, entry.sources.photos.length, entry.tags]));
const linked = entry.links.map(({ role, thing }) => `${role} ${thing.name}`).sort().join(", ");
say("and who and where from the photos, next to what the words say", linked.includes("with Grandma Jo") && linked.includes("with Sam") && linked.includes("at Chicago"), linked);
const sams = entry.links.filter(({ thing }) => thing.name === "Sam");
say("Sam is the one in the photos, once", sams.length === 1 && !linked.includes("Sam Rivera"), linked);
await link("Open that day").click();
await seen("Grandma told the story");
await page.waitForTimeout(500);
await shot("635-day");
await page.goBack();
await seen("Chicago with Grandma, 2 of 4");

// ---- Without words
const second = (await queue()).groups[0];
await button("With Grandma Jo", true).click();
await button("Save without words", true).click();
await seen("Chicago with Grandma, 3 of 4");
const bare = await entryOf(second.date);
say("one without words has its photos, and nobody you took off", bare.body === null && bare.sources.photos.length === 3 && !bare.links.some(({ thing }) => thing.name === "Grandma Jo"), JSON.stringify(bare.links.map(({ thing }) => thing.name)));

// ---- Later, and back
await button("Leave all of these for later", true).click();
say("later is all that is left of the album", (await seen("All of Chicago with Grandma: left for later.")) && !(await has("3 of 4")));
const denver = (await queue()).groups[0];
say("and the trip after it comes up", await seen("A trip, 1 of 2"), (await text()).slice(0, 300));
await shot("636-later");
await button("Undo", true).click();
say("undone", (await seen("Chicago with Grandma, 3 of 4")) && !(await has("left for later.")));

// ---- Skip one, then all
await button("Skip these photos", true).click();
say("skipped, with the next one", (await seen(": skipped.")) && (await seen("Chicago with Grandma, 4 of 4")));
await button("Skip all of Chicago with Grandma", true).click();
say("skipped all of them", (await seen("All of Chicago with Grandma: skipped.")) && (await seen("A trip, 1 of 2")));
await shot("637-skipped");
await button("Undo", true).click();
say("one step back brings back both", (await seen("Chicago with Grandma, 3 of 4")) && (await queue()).groups.filter(({ album }) => album).length === 2);

// ---- Until there is nothing left
for (let n = 0; n < 60 && (await queue()).groups.some(({ later }) => !later); n++) {
  const { groups } = await queue();
  await api("PUT", `/api/photo-groups/${groups[0].id}`, { state: groups[0].id === denver.id ? "later" : "skipped", all: true });
}
await page.reload({ waitUntil: "networkidle" });
say("only what you left for later is left", await seen("That was everything, except for what you left for later."));
await shot("638-later-only");
await page.goto(`${base}/`, { waitUntil: "networkidle" });
await page.waitForTimeout(300);
say("the start page does not push it", !(await has("Old photos", true)));
await page.goto(`${base}/photos`, { waitUntil: "networkidle" });
await button("Go on with those", true).click();
say("they can be had anyway", await seen("A trip, 1 of 2"));
await button("Skip these photos", true).click();
await seen("A trip, 2 of 2");
await button("Skip these photos", true).click();
say("then nothing is waiting", await seen("Nothing is waiting."));
await shot("639-nothing");
await button("Look through my photos again", true).click();
say("looking again finds nothing new", (await seen("Nothing is waiting.")) && (await queue()).left === 0);

// ---- A small screen
await button("Undo", true).click();
await seen("A trip, 2 of 2");
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(400);
say("fits a small screen", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
await shot("640-small");
say("no errors on the page", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
process.exit(failed ? 1 : 0);
