// Google's Timeline in a real browser: pick the file a phone exports, give places a name, import, look at the log, undo. Then an old download from Google.
//   node timeline.mjs <base> <email> <stack log> <shots folder> <folder with the files>
import { randomUUID } from "node:crypto";
import { open } from "./session.mjs";
const [base, email, logFile, shots, files] = process.argv.slice(2);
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
const text = () => page.evaluate(() => document.body.innerText);
const selected = async (name) => (await button(name).first().getAttribute("aria-pressed")) === "true";
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const put = async (path, body) => { const r = await api("PUT", path, body); if (r.status >= 300) throw new Error(`${path}: ${JSON.stringify(r)}`); return r.json; };
async function pick(...names) {
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), button("Pick the Timeline file", true).click()]);
  await chooser.setFiles(names.map((name) => `${files}/${name}`));
}
/** How many entries would come in, once the page has settled on a number. */
async function count() {
  await page.waitForTimeout(150);
  await until(async () => (await page.getByLabel("Looking through the file").count()) === 0);
  await page.waitForTimeout(250);
  return Number(((await text()).match(/([\d,]+) entr(?:y|ies),? /)?.[1] ?? "0").replace(",", ""));
}
const entries = async () => (await api("GET", "/api/entries?limit=500")).json;

// ---- What the log has: a diner next to the spot, and somebody's house by another name
const [golden, moms] = [randomUUID(), randomUUID()];
await put(`/api/entries/${randomUUID()}`, {
  date: "2010-01-01",
  title: "Old times",
  newThings: [{ id: golden, kind: "place", name: "Golden Nugget", data: { latitude: 41.9486, longitude: -87.6553 } }, { id: moms, kind: "place", name: "Mom's", data: {} }],
  links: [{ thingId: golden, role: "at" }, { thingId: moms, role: "at" }],
});
const before = (await entries()).length;

await page.goto(`${base}/import`, { waitUntil: "networkidle" });
say("the page says how to get the file", (await seen("Google Timeline", true)) && (await has("Export Timeline data")));
await shot("360-import-page");

// ---- Files that are none
await pick("Records.json");
say("a file of points says which files it wants", await seen("Semantic Location History"));
await pick("no-timeline.zip");
say("so does a zip file without one", await seen("There is no Timeline in this zip file."));
await pick("shopping.txt");
say("and something else altogether", await seen("That is no Timeline file, or only a part of one."));

// ---- The one a phone exports
const requests = [];
page.on("request", (r) => { if (!r.url().startsWith(base) && !r.url().startsWith("data:") && !r.url().startsWith("blob:")) requests.push(r.url()); });
await pick("Timeline.json");
say("it is read", await seen("Where you were away", true));
await page.waitForTimeout(500);
const body = await text();
say("where you lived, by the nights", body.includes("You lived in Chicago, Illinois (2018 to 2019) and Denver, Colorado (2019 to 2020)"), body.match(/You lived in .*/)?.[0]);
say("trips away, with their days", ["Lisbon · 7 days", "Naperville, Illinois · 4 days", "Utica, Illinois · 1 day"].every((one) => body.includes(one)), body.match(/Lisbon.*/)?.[0]);
say("the diner is known by where it is", body.includes("Golden Nugget · 18 days") && (await selected("Golden Nugget, ")));
say("the gym and Mom's house are asked about", body.includes("73 days · Chicago, Illinois") && body.includes("39 days · Naperville, Illinois") && body.includes("6 days · Lisbon"), body.match(/\d+ days · .*/g)?.join(" | "));
say("with when that was", body.includes("Mostly on Sundays, from about 12:00 PM, for about 4 hours, from Jan 14, 2018 to Nov 30, 2019.") && body.includes("Mostly on Mondays, from about 6:00 PM, for about an hour") && body.includes("Mostly from about 7:30 PM, over night"), body.match(/Mostly .*/g)?.join(" | "));
say("nothing about home and work", !body.includes("Denver, Colorado ·") && (body.match(/What is it\?/g) ?? []).length === 3);
const map = await page.getByRole("link", { name: "See on Google Maps where you were for 39 days" }).evaluate((a) => ({ href: a.href, target: a.target, rel: a.rel }));
say("each can be looked at on the map", map.href === "https://www.google.com/maps/search/?api=1&query=41.7508%2C-88.1535&query_place_id=ChIJ_moms" && map.target === "_blank" && (await page.request.get(`${base}/import`)).headers()["referrer-policy"] === "same-origin", JSON.stringify(map));
const all = await count();
// The one day in Chicago was the evening at the diner, so that is one entry.
say("towns and your places are picked to begin with", all === 13 + 18, String(all));
await shot("361-timeline");

// ---- Picking and naming
await button("Where you were away: pick none").click();
say("without the towns only the diner is left", (await count()) === 18, String(await count()));
await button("Golden Nugget, ").click();
say("with nothing at all it says so", (await seen("Nothing is picked, so there is nothing to import.")) && (await button("Import", true).count()) === 0);
await button("Golden Nugget, ").click();
await button("Lisbon, ").click();
const box = page.getByLabel("What is it, where you were for 39 days in Naperville, Illinois?");
await box.fill("Mom's house");
say("a name counts once you leave the box", (await count()) === 25, String(await count()));
await box.blur();
say("then those days come in too", (await until(async () => (await count()) === 25 + 39, 20)), String(await count()));
say("and it asks whether that is the Mom's in the log", (await seen("In your log already?", true)) && (await has("The same as Mom's", true)));
await button("Mom's house is the same as Mom's").click();
await button("Start with 2019").click();
say("a later year has less of it", (await until(async () => (await text()).includes("visits, from 2019"), 40)) && (await count()) < 64, String(await count()));
say("and keeps what you said", (await box.count()) === 0 && (await page.getByLabel(/^What is it, where you were for \d+ days in Naperville, Illinois\?$/).inputValue()) === "Mom's house");
await button("Start with 2018").click();
await until(async () => (await count()) === 64, 20);
await shot("362-named");
await button("Import", true).click();
say("it is in", await seen("It's in", true));
await shot("363-done");
say("the trips in it are one tap away", await seen(/^Found (?:a trip|\d+ trips) in your log\.$/));
const trips = (await api("GET", `/api/trips?today=${new Date().toISOString().slice(0, 10)}`)).json;
say("with the week in Lisbon", trips.some(({ name, from, to }) => name === "Lisbon 2018" && from === "2018-09-08" && to === "2018-09-14"), trips.map(({ name, from, to }) => `${name} ${from} ${to}`).join(", "));
say("nothing went anywhere but to the server", requests.length === 0, requests.slice(0, 3).join());

// ---- In the log
const now = await entries();
say("as many entries as were shown", now.length - before === 64, String(now.length - before));
const lisbon = now.filter((e) => e.links.some((l) => l.thing.name === "Lisbon"));
say("a week in Lisbon", lisbon.map((e) => e.date).sort().join() === ["08", "09", "10", "11", "12", "13", "14"].map((d) => `2018-09-${d}`).join(), lisbon.map((e) => e.date).join());
say("Mom's is still the one from before", now.filter((e) => e.links.some((l) => l.thing.id === moms)).length === 40);
await page.goto(`${base}/thing/${moms}`, { waitUntil: "networkidle" });
await page.waitForTimeout(400);
say("her page knows when you were last there", (await text()).includes("Nov 30, 2019"));
await shot("364-moms");

// ---- Again: only what is left
await page.goto(`${base}/import`, { waitUntil: "networkidle" });
await pick("Timeline.json");
await seen("Places you kept going back to", true);
await page.waitForTimeout(500);
const again = await text();
say("a second look has only the rest", !again.includes("Golden Nugget ·") && !again.includes("Lisbon · 7") && !again.includes("39 days ·") && again.includes("Naperville, Illinois · 4 days") && again.includes("73 days · Chicago, Illinois"), again.match(/· \d+ days?/g)?.join());
await button("Back", true).click();
await button("Undo the import of Google Timeline, Timeline.json").click();
await button("Yes, undo it").click();
say("undone", await seen("Taken out: "));
say("nothing of it is left, and what was there before is", (await entries()).length === before);

// ---- Two places of yours that are both right there
for (const [name, latitude] of [["Steam Room", 41.8894], ["Boxing Club", 41.8889]]) {
  const id = randomUUID();
  await put(`/api/entries/${randomUUID()}`, { date: "2010-01-02", title: `Tried ${name}`, newThings: [{ id, kind: "place", name, data: { latitude, longitude: -87.6414 } }], links: [{ thingId: id, role: "at" }] });
}
await pick("Timeline.json");
say("it asks which of yours it was, and does not pick one", await seen("Which of yours was it?", true) && (await has("The file does not say, and there is more than one place right there. Pick the one it was, and each day there becomes an entry. The others stay out.")));
const itsNames = ["Steam Room", "Boxing Club"].map((name) => `${name}, where you were for 73 days`);
say("with the names of both", (await button(itsNames[0], true).count()) === 1 && (await button(itsNames[1], true).count()) === 1 && !(await selected(itsNames[0])) && !(await selected(itsNames[1])) && !(await text()).includes("Steam Room · 73 days"));
await shot("365-which-of-yours");
const without = await count();
await button(itsNames[1], true).click();
say("the one you pick gets its days", await until(async () => (await count()) === without + 73, 20) && await selected(itsNames[1]), `${without} then ${await count()}`);
await button("Import", true).click();
await seen("It's in", true);
const went = (await entries()).flatMap(({ links }) => links.map(({ thing }) => thing.name));
say("and nothing goes to the other", went.filter((name) => name === "Boxing Club").length === 74 && went.filter((name) => name === "Steam Room").length === 1, String([went.filter((name) => name === "Boxing Club").length, went.filter((name) => name === "Steam Room").length]));
await button("Import something else").click();
await button("Undo the import of Google Timeline, Timeline.json").click();
await button("Yes, undo it").click();
await seen("Taken out: ");

// ---- An old download from Google, in two zip files
await pick("takeout-001.zip", "takeout-002.zip");
say("the zip files are read together", await seen("Places it has a name for", true));
await page.waitForTimeout(500);
const old = await text();
say("places go by their names, and none is picked", old.includes("Fulton Gym · 73 days") && old.includes("12 Maple Ave · 39 days") && !(await selected("Fulton Gym, ")) && !old.includes("What is it?"));
say("two of one name say which they are", old.includes("Shell, 1 Main St · 1 day") && old.includes("Shell, 9 Second Ave · 1 day"), old.match(/Shell.*/g)?.join());
const first = await count();
await button("Pena Palace, ").click();
say("one more for the palace", await until(async () => (await count()) === first + 1, 20), `${first} then ${await count()}`);
await shot("365-old-download");
await button("Import", true).click();
await seen("It's in", true);
const palace = (await entries()).find((e) => e.links.some((l) => l.thing.name === "Pena Palace"));
say("the palace is an entry with its address", palace?.date === "2018-09-11");
const things = (await api("GET", "/api/things")).json;
say("and a place in Sintra", JSON.stringify(things.find((t) => t.name === "Pena Palace")?.data).includes("Estrada da Pena, Sintra"), JSON.stringify(things.find((t) => t.name === "Pena Palace")));

// ---- Ten years of somebody who gets around
await button("Import something else").click();
const begin = Date.now();
await pick("big.json");
say("a large file is read", await until(() => has("30,000 visits, 2016 to"), 300));
const took = Date.now() - begin;
say(`in a few seconds (${(took / 1000).toFixed(1)})`, took < 10_000);
await page.waitForTimeout(500);
await button("Show more places without a name").click();
say("places without a name come twelve at a time", (await page.getByLabel(/^What is it, where you were/).count()) === 24, String(await page.getByLabel(/^What is it, where you were/).count()));
const few = await count();
const from = Date.now();
const one = page.getByLabel(/^What is it, where you were/).first();
await one.fill("The coffee shop");
await one.blur();
await until(async () => (await text()).match(/([\d,]+) entr(?:y|ies),? /)?.[1] !== String(few) && (await page.getByLabel("Looking through the file").count()) === 0 && /[\d,]+ entr/.test(await text()), 200);
say(`and what would come in is there soon (${((Date.now() - from) / 1000).toFixed(1)})`, Date.now() - from < 6000);
await shot("366-large");

// ---- A small screen
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(400);
say("fits a small screen", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
await page.screenshot({ path: `${shots}/367-small.png` });
say("no errors on the page", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
process.exit(failed ? 1 : 0);
