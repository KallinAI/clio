// The trips Clio finds, in a real browser: on the start page after one, all of them on their page, a tag on each, another name, no trip, and back.
//   node trips.mjs <base> <email> <stack log> <shots folder>
import { randomUUID } from "node:crypto";
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
const shot = (name, fullPage = false) => page.screenshot({ path: `${shots}/${name}.png`, fullPage });
let failed = 0;
const say = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !more ? "" : `: ${more}`}`); };
const visible = (text, exact = false) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const until = async (test, times = 100) => { for (let i = 0; i < times; i++) { if (await test()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
const seen = (text, exact = false) => until(() => has(text, exact));
const gone = (text, exact = false) => until(async () => !(await has(text, exact)));
const button = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
const link = (name, exact = true) => page.getByRole("link", { name, exact }).filter({ visible: true });
const box = (name) => page.getByRole("textbox", { name, exact: true }).filter({ visible: true }).last();
const line = (name) => page.getByRole("checkbox", { name }).filter({ visible: true });
const heads = () => page.getByRole("heading").filter({ visible: true }).allInnerTexts();
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const day = (back) => new Date(Date.now() - back * 86_400_000 - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const today = day(0);
const open_ = async () => (await api("GET", `/api/trips?today=${today}`)).json;

// ── Two and a half years at home, with thirteen trips. The last one ended three days ago ──
await page.goto(`${base}/`, { waitUntil: "networkidle" });
say("without a trip nothing is said of any", !(await has("Back from a trip?")));
const save = async (title, date, its = {}) => {
  const id = randomUUID();
  const { status, json } = await api("PUT", `/api/entries/${id}`, { date, title, body: null, newThings: [], links: [], tags: [], noteIds: [], mediaIds: [], ...its });
  if (status !== 201) throw new Error(`${title}: ${status} ${JSON.stringify(json)}`);
  return id;
};
const TOWNS = [["Duluth", 46.79, -92.1], ["Denver", 39.74, -104.99], ["Boston", 42.36, -71.06], ["Austin", 30.27, -97.74], ["Seattle", 47.61, -122.33], ["Nashville", 36.16, -86.78], ["Portland", 45.52, -122.68], ["Memphis", 35.15, -90.05], ["Phoenix", 33.45, -112.07], ["Omaha", 41.26, -95.93], ["Atlanta", 33.75, -84.39], ["Tulsa", 36.15, -95.99], ["Fargo", 46.88, -96.79]];
const home = randomUUID();
await save("Lunch around the corner", day(900), { newThings: [{ id: home, kind: "place", name: "The corner cafe", data: { latitude: 41.88, longitude: -87.63 } }], links: [{ thingId: home, role: "at" }] });
for (let back = 886; back > 0; back -= 14) if (back % 65 > 6) await save("Lunch around the corner", day(back), { links: [{ thingId: home, role: "at" }] });
const ids = [];
for (const [at, [town, latitude, longitude]] of TOWNS.entries()) {
  const there = randomUUID();
  const last = 3 + at * 65;
  const at_ = { links: [{ thingId: there, role: "at" }] };
  ids.push([
    await save(`Got to ${town}`, day(last + 2), { newThings: [{ id: there, kind: "place", name: `Hotel ${town}`, data: { latitude, longitude } }], ...at_ }),
    await save(`Walked all over ${town}`, day(last + 1), at_),
    await save(`Bought a hat in ${town}`, day(last + 1)),
    await save(`Last breakfast in ${town}`, day(last), at_),
  ]);
}
const tagsOf = async (id) => (await api("GET", `/api/entries/${id}`)).json.tags;
say("one that may still be going on is not among them", (await open_()).length === 12);
await save("Lunch around the corner", day(1), { links: [{ thingId: home, role: "at" }] });
const all = await open_();
const names = all.map(({ name }) => name);
say("all thirteen are found", all.length === 13, names.join(", "));

// ── After one, on the start page ──
await page.reload({ waitUntil: "networkidle" });
say("the start page asks about the one you just came back from", (await seen("Back from a trip?")) && (await has(names[0], true)) && !(await has(names[1], true)));
await shot("trips-start");
await link(`Keep your trip together: ${names[0]}`, false).click();
await page.waitForURL(/\/trips/);
say("which leads to all of them, the last one first", (await until(async () => (await heads()).filter((name) => names.includes(name)).length === 10)) && (await heads()).filter((name) => names.includes(name)).join() === names.slice(0, 10).join(), (await heads()).join());
say("ten at a time", await has("3 earlier ones after these."));
const [first, second, third] = names;
say("each with a tag for all of it in one press", (await button(`Put #${first} on 4 entries`).count()) === 1);
await shot("trips-page", true);

// ── What belongs to it, and what to call it ──
await button(`Show what belongs to ${first}`).click();
say("everything of those days belongs to it at first", (await line(/Duluth/).count()) === 4 && (await line(/Duluth/).evaluateAll((all) => all.every((one) => one.getAttribute("aria-checked") === "true"))));
await line(/^Bought a hat in Duluth/).click();
say("and one can be left out", (await button(`Put #${first} on 3 entries`).count()) === 1);
await button(`Call ${first} something else`).click();
say("the name is ready to be typed over", (await box("What to call it").evaluate((el) => el === document.activeElement)) && (await box("What to call it").inputValue()) === first);
await box("What to call it").fill("Up north, again");
say("one name", (await seen("One name, without a comma.")) && (await button("Put a tag on them").getAttribute("aria-disabled")) === "true");
await box("What to call it").fill("#Up north");
say("which the button says", (await button("Put #Up north on 3 entries").count()) === 1);
await shot("trips-choices");

// ── A failure is said where it happened ──
await page.route("**/api/trips", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
await button("Put #Up north on 3 entries").click();
say("without a connection it says so on that trip", await seen("Could not reach the server. Check your connection and try again."));
errors.splice(0, errors.length, ...errors.filter((e) => !/Failed to load resource/.test(e)));
await page.unroute("**/api/trips");
await button("Put #Up north on 3 entries").click();
say("one press puts the tag on", (await seen("#Up north is on 3 entries now.")) && (await gone("Could not reach the server")));
const on = await Promise.all(ids[0].map(tagsOf));
say("on what was ticked and nothing else", on.map((tags) => tags.join()).join("|") === "Up north|Up north||Up north", JSON.stringify(on));
say("and the next one moves up", (await until(async () => (await heads()).filter((name) => names.includes(name)).length === 10)) && (await has("2 earlier ones after these.")));
await shot("trips-tagged");
await button("Take the tag Up north off again").click();
say("one tap takes it back, with everything you had changed", (await gone("is on 3 entries now")) && (await button("Put #Up north on 3 entries").count()) === 1);
say("the tag is off again", (await Promise.all(ids[0].map(tagsOf))).every((tags) => tags.length === 0) && (await open_()).length === 13);
await button("Put #Up north on 3 entries").click();
await seen("#Up north is on 3 entries now.");
await link("Open the tag Up north").click();
await page.waitForURL(/\/tag\/Up/);
say("and its page has them all", (await seen("3 entries")) && (await has("Got to Duluth", true)) && !(await has("Bought a hat in Duluth", true)));
await page.goBack();
await page.waitForURL(/\/trips/);
say("back here it is where it was", await seen("#Up north is on 3 entries now."));

// ── None at all ──
await button(`${second} was not a trip`).click();
say("one that was none is only a line", (await seen(": not a trip.")) && (await until(async () => !(await heads()).includes(second))));
await button(`${second} was a trip after all`).click();
say("and can be one after all", (await until(async () => (await heads()).includes(second))) && (await gone(": not a trip.")));
await button(`${second} was not a trip`).click();
await seen(": not a trip.");
say("nothing got a tag from that", (await Promise.all(ids[1].map(tagsOf))).every((tags) => tags.length === 0));

// ── The rest in one go ──
await button("Put their tags on all 10").click();
say("one press for all ten on the page", await seen(`#${third} is on 4 entries now.`));
const left = await open_();
say("which leaves the one that was not on the page", left.length === 1 && left[0].name === names[12] && (await until(async () => (await heads()).filter((name) => names.includes(name)).join() === names[12])), left.map(({ name }) => name).join());
say("a single one is not all of them", (await button("Put their tags on all", false).count()) === 0);
await shot("trips-all", true);
await button(`Take the tag ${names[4]} off again`).click();
say("each can still be taken back by itself", (await until(async () => (await heads()).includes(names[4]))) && (await open_()).length === 2);
await button(`${names[4]} was not a trip`).click();
await until(async () => !(await heads()).includes(names[4]));

// ── Where else they are ──
await page.goto(`${base}/tags`, { waitUntil: "networkidle" });
say("the page of tags leads there too", (await seen("Clio found a trip in your log.")) && (await has(`#${third}`, true)));
await shot("trips-tags");
await link("Clio found a trip in your log.", false).click();
await page.waitForURL(/\/trips/);
await button(`Put #${names[12]} on 4 entries`).click();
say("until all are done", (await seen("That was all of them.")) && (await link("Pick entries for a trip yourself ›").count()) === 1);
await page.goto(`${base}/tags`, { waitUntil: "networkidle" });
say("then nothing is said of them any more", (await seen(`#${names[12]}`, true)) && !(await has("Clio found")));
await page.goto(`${base}/trips`, { waitUntil: "networkidle" });
say("and the page says how there are more", await seen("No trips to put together right now."));
await shot("trips-none");
await page.goto(`${base}/`, { waitUntil: "networkidle" });
say("and the start page does not ask again", !(await has("Back from a trip?")));
await page.goto(`${base}/tag/${encodeURIComponent(third)}`, { waitUntil: "networkidle" });
say("a trip is a tag like any other", (await seen("4 entries")) && (await link(`Pick entries from your log for the tag ${third}`).count()) === 1);
await shot("trips-tag");


// ── On a phone, light and dark ──
const more = randomUUID();
await save("Got to Savannah", day(400), { newThings: [{ id: more, kind: "place", name: "The inn", data: { latitude: 32.08, longitude: -81.09 } }], links: [{ thingId: more, role: "at" }] });
await save("Rode the ferry back and forth until it got dark, just because it is free and the lights on the river are pretty", day(399), { links: [{ thingId: more, role: "at" }] });
await page.setViewportSize({ width: 380, height: 800 });
await page.goto(`${base}/trips`, { waitUntil: "networkidle" });
await button("Show what belongs to Savannah", false).click();
await button("Call Savannah", false).click();
await shot("trips-phone");
await page.emulateMedia({ colorScheme: "dark" });
await button("was not a trip", false).click();
await seen(": not a trip.");
await shot("trips-phone-dark");
say("nothing sticks out sideways on a narrow screen", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

say("nothing went wrong in the page", errors.length === 0, errors.join(" | "));
await browser.close();
console.log(failed ? `${failed} FAILED` : "all fine");
process.exit(failed ? 1 : 0);
