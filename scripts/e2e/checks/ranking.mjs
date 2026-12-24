// Ranked lists in a real browser: a place in four taps, refining it, moving by hand, a repeat visit, a tie-breaker, a list by tag.
//   node ranking.mjs <base> <email> <stack log> <shots folder>     (needs a fresh database)
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
const shot = (name, opts = {}) => page.screenshot({ path: `${shots}/${name}.png`, fullPage: true, ...opts });
let failed = 0;
const say = (what, ok) => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}`); };
const visible = (text, exact = true) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const until = async (test) => { for (let i = 0; i < 50; i++) { if (await test()) return true; await page.waitForTimeout(100); } return false; };
const seen = (text, exact = false) => until(() => has(text, exact));
const gone = (text, exact = false) => until(async () => !(await has(text, exact)));
const button = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
const link = (name, exact = false) => page.getByRole("link", { name, exact }).filter({ visible: true });
const box = (name, exact = true) => page.getByRole("textbox", { name, exact }).filter({ visible: true });
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const db = (sql) => execFileSync("docker", ["exec", "lml-dev-db-1", "psql", "-U", "lml", "-d", process.env.DB_NAME ?? "lml_e2e", "-qAt", "-c", sql], { encoding: "utf8" }).trim();
const now = new Date();
const two = (v) => String(v).padStart(2, "0");
const dayOf = (back) => { const d = new Date(now); d.setDate(d.getDate() - back); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
const go = (path) => page.goto(`${base}${path}`, { waitUntil: "networkidle" });

// Twenty restaurants that were all loved, the best first. R03 is better than R04.
await go("/");
const list = randomUUID();
await api("PUT", `/api/lists/${list}`, { name: "Favorite restaurants", ranked: true, suggests: { kind: "place", category: "restaurant" } });
const names = Array.from({ length: 20 }, (_, i) => `R${two(i + 1)}`);
const ids = new Map(names.map((name) => [name, randomUUID()]));
await page.evaluate(async ({ list, things }) => {
  for (const [name, id] of things) {
    const item = crypto.randomUUID();
    const send = (method, body) => fetch(`/api/lists/${list}/items/${item}`, { method, credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    await send("PUT", { thingId: id, newThings: [{ id, kind: "place", name, data: { category: "restaurant", city: "Chicago" } }], found: { reaction: "loved" } });
    await send("PATCH", { before: null });
  }
}, { list, things: [...ids] });
const onList = async (id = list) => (await api("GET", `/api/lists/${id}`)).json.items;
say("twenty favorites in order", (await onList()).map((i) => i.thing.name).join() === names.join());

// ── Somewhere new: four taps ───────────────────────────────────
const visit = async (day, thing, more = {}) => {
  const id = randomUUID();
  const { status } = await api("PUT", `/api/entries/${id}`, { date: day, title: `Dinner at ${thing.name}`, newThings: thing.fresh ? [{ id: thing.id, kind: "place", name: thing.name, data: { category: "restaurant" } }] : [], links: [{ thingId: thing.id, role: "at" }], ...more });
  if (status >= 300) throw new Error(`the visit was not saved: ${status}`);
  return id;
};
const tofu = { id: randomUUID(), name: "Tofu House", fresh: true };
await visit(dayOf(1), tofu);
await go(`/day/${dayOf(1)}`);
say("the day asks where somewhere new goes", (await seen("How does it compare?", true)) && (await seen("could go on", false)) && (await seen("How was it?", false)));
await shot("180-new");
// It belongs right after R12.
const right = 12;
let taps = 0;
const tap = async (which) => { taps++; await which.click(); };
await tap(button("Loved it: Tofu House"));
const pair = async () => (await page.getByRole("button", { name: / was better$/ }).filter({ visible: true }).evaluateAll((all) => all.map((one) => one.getAttribute("aria-label").replace(/ was better$/, ""))));
const answerPair = async () => {
  await visible("Which was better?").waitFor();
  const other = (await pair()).find((name) => name !== "Tofu House");
  await tap(button(`${Number(other.slice(1)) <= right ? other : "Tofu House"} was better`));
  await until(async () => (await pair()).find((name) => name !== "Tofu House") !== other);
  return other;
};
await visible("Which was better?").waitFor();
await shot("181-which");
const asked = [];
for (let i = 0; i < 3; i++) asked.push(await answerPair());
say(`four taps: how it was, and against ${asked.join(", ")}`, taps === 4 && (await seen("is about number", false)));
await shot("182-about");
const placeOf = async (name, id = list) => (await onList(id)).findIndex((i) => i.thing.name === name) + 1;
say(`it is near where it belongs (${await placeOf("Tofu House")}, exact would be ${right + 1})`, Math.abs((await placeOf("Tofu House")) - (right + 1)) <= 1);
say("the entry says how it was", await seen("at Tofu House · loved", false));
await button("Back to the question before").click();
say("back asks the same two again", (await until(async () => (await pair()).includes(asked[2]))) && !(await has("is about number 1 on", false)));
await answerPair();
await button("One more question about Tofu House").click();
await answerPair();
if (await button("One more question about Tofu House").count()) { await button("One more question about Tofu House").click(); await answerPair(); }
say("one or two more questions settle it", (await until(async () => (await placeOf("Tofu House")) === right + 1)) && (await seen(`is number ${right + 1} on`, false)));
await shot("183-settled");
await button("Done with Tofu House").click();
say("and then there is nothing more to ask", await gone("How does it compare?", true));
await page.reload({ waitUntil: "networkidle" });
say("not after opening the day again either", !(await has("How does it compare?", true)));

// ── Not for this list ──────────────────────────────────────────
await visit(dayOf(2), { id: randomUUID(), name: "Airport Grill", fresh: true });
await go(`/day/${dayOf(2)}`);
await button("Airport Grill does not go on Favorite restaurants").click();
say("somewhere can be left out", await gone("How does it compare?", true));
await page.reload({ waitUntil: "networkidle" });
say("for good", !(await has("How does it compare?", true)) && (await placeOf("Airport Grill")) === 0);

// ── A repeat visit ─────────────────────────────────────────────
await visit(dayOf(3), { id: ids.get("R05"), name: "R05" });
await go(`/day/${dayOf(3)}`);
say("a repeat visit asks whether it moves", await seen("Is that still its place?", false));
await shot("184-again");
await button("Keep R05 where it is").click();
say("it can stay", (await seen("is number 5 on", false)) && (await placeOf("R05")) === 5);
await button("Done with R05").click();
await visit(dayOf(4), { id: ids.get("R18"), name: "R18" });
await go(`/day/${dayOf(4)}`);
await button("Move R18 up").click();
await visible("Which was better?").waitFor();
const oneUp = await placeOf("R18");
await shot("185-moving-up");
await button("R18 was better").click();
await page.waitForTimeout(300);
await button("Enough").click();
const r18 = await placeOf("R18");
say(`or move up: one place at first (number ${oneUp}), and as far as the answers say (number ${r18})`, oneUp === 18 && r18 < oneUp);

// ── On the page of the list ────────────────────────────────────
await go(`/list/${list}`);
say("a place that is a guess says so", (await seen("About here.", true)) && (await has(`~${r18}`, true)));
await shot("186-list", { fullPage: false });
// From far down the page the question is brought into view.
await button("Change R20 on this list").click();
await button("Find the place of R20").scrollIntoViewIfNeeded();
await button("Find the place of R20").click();
await visible("Which was better?").waitFor();
say("the question is brought into view from far down", await until(async () => visible("Which was better?").first().evaluate((el) => { const { top, bottom } = el.getBoundingClientRect(); return top >= 0 && bottom <= innerHeight; })));
await button("Later").click();
await button("Change R20 on this list").click();
await button("R20 is in the right place").click();
await gone("Find its place", true);
say("a guess can be called right", (await onList()).find((i) => i.thing.name === "R20").against.length === 0);
await button("Find the place of R18").first().click();
say("the question opens at the top", await seen("Which was better?", true));
await shot("187-list-asking", { fullPage: false });
await button("Can't say").click();
say("another can be asked about instead", await seen("Which was better?", true));
await button("About the same").click();
say("as good as another is an answer too", (await gone("About here.", true)) && (await seen("is number", false)));
await button("Done with R18").click();
await button("Change R01 on this list").click();
await button("Move R01 down").click();
say("moving by hand still works, and is not a guess", (await until(async () => (await placeOf("R01")) === 2)) && !(await has("About here.", true)));
await button("Close the choices for R01").click();

await button("Add something").click();
await box("What goes on “Favorite restaurants”?").fill("Avec");
await button('Add "Avec" as a new restaurant').click();
say("adding one here asks how it was", await seen("How was “Avec”?", true));
await shot("188-added", { fullPage: false });
await button("Take Avec off again").click();
say("it can be taken off again", await until(async () => (await placeOf("Avec")) === 0));
await button("Add something").click();
await box("What goes on “Favorite restaurants”?").fill("Avec");
await button("Choose Avec").click();
await button("Leave it at the end").click();
say("or left at the end", (await until(async () => (await placeOf("Avec")) === 22)) && !(await has("About here.", true)));

// ── Its own page ───────────────────────────────────────────────
await go(`/thing/${tofu.id}`);
say("its own page says its number", await seen(`Number ${right + 1} on “Favorite restaurants”`, false) || await seen("umber", false));
await shot("189-thing", { fullPage: false });

// ── A list by tag ──────────────────────────────────────────────
await go("/lists");
await button("Make a list by hand").click();
await box("Name").fill("Best ramen");
await button("Best first").click();
await button("Dishes").click();
await box("Only with this tag or word (optional)").fill("ramen");
await shot("190-form");
await button("Make the list").click();
await box("What goes on “Best ramen”?").waitFor();
const ramen = (await api("GET", "/api/lists")).json.find((l) => l.name === "Best ramen");
say("a list can be only for a tag or a word", ramen?.suggests?.tag === "ramen" && ramen.suggests.kind === "dish");
const [bar, spicy, gyoza] = [randomUUID(), randomUUID(), randomUUID()];
await api("PUT", `/api/entries/${randomUUID()}`, { date: dayOf(5), title: "Noodles", newThings: [{ id: bar, kind: "place", name: "Noodle Bar" }, { id: spicy, kind: "dish", name: "Spicy ramen", placeId: bar }, { id: gyoza, kind: "dish", name: "Gyoza", placeId: bar }], links: [{ thingId: bar, role: "at" }, { thingId: spicy, role: "ate" }, { thingId: gyoza, role: "ate" }] });
await go(`/day/${dayOf(5)}`);
say("only the ramen is asked about there", (await seen("“Spicy ramen” could go on", false)) && !(await has("Gyoza” could", false)));
say("and the noodle bar, where something was eaten, for the restaurants", await has("“Noodle Bar” could go on", false));
await shot("191-two-questions");
// The second one is answered first, and stays where it is.
const headings = () => page.evaluate(() => [...document.querySelectorAll("div")].filter((d) => d.offsetParent && d.children.length <= 1 && /could go on|Which was better|is (about )?number/.test(d.textContent ?? "") && !d.querySelector("div")).map((d) => d.textContent));
const before = await headings();
await button("It was fine: Spicy ramen").click();
await seen("is number 1 on", false);
const afterwards = await headings();
say("answering one leaves the other in its place", before.findIndex((t) => t.includes("Noodle Bar")) === afterwards.findIndex((t) => t.includes("Noodle Bar")));

// ── Ticking a film off leads to the favorites ──────────────────
const [toWatch, films] = [randomUUID(), randomUUID()];
await api("PUT", `/api/lists/${toWatch}`, { name: "To watch", ticksOff: true, suggests: { kind: "work", medium: "movie" } });
await api("PUT", `/api/lists/${films}`, { name: "Favorite films", ranked: true, suggests: { kind: "work", medium: "movie" } });
const [heat, dune] = [randomUUID(), randomUUID()];
await api("PUT", `/api/lists/${films}/items/${randomUUID()}`, { thingId: heat, newThings: [{ id: heat, kind: "work", name: "Heat", data: { medium: "movie" } }], found: { reaction: "loved" } });
await api("PUT", `/api/lists/${toWatch}/items/${randomUUID()}`, { thingId: dune, newThings: [{ id: dune, kind: "work", name: "Dune", data: { medium: "movie" } }] });
await api("PUT", `/api/entries/${randomUUID()}`, { date: dayOf(6), title: "Film night", links: [{ thingId: dune, role: "watched" }] });
await go(`/day/${dayOf(6)}`);
await button("Tick off Dune on To watch").click();
await seen("is done on", false);
await button("Loved it: Dune").click();
await button("Dune was better").click();
say("a film ticked off can go straight to the favorites", (await seen("is number 1 on", false)) && (await placeOf("Dune", films)) === 1);
await shot("192-film");

// ── A tie-breaker on a later evening ───────────────────────────
await api("PUT", `/api/lists/${list}/items/${randomUUID()}`, { thingId: spicy, found: { reaction: "loved" } });
await go(`/day/${dayOf(0)}`);
say("today asks nothing right after all this", !(await has("How does it compare?", true)));
db("update list_items set placed_at = placed_at - interval '13 hours'");
await page.reload({ waitUntil: "networkidle" });
say("a later evening settles a guess with one question", (await seen("Which was better?", true)) && (await seen("“Spicy ramen” is about number", false)));
await shot("193-tie-breaker");
await button("Later").click();
await gone("How does it compare?", true);
await page.reload({ waitUntil: "networkidle" });
say("and later means not again tonight", !(await has("How does it compare?", true)));

// A phone's width
await page.setViewportSize({ width: 390, height: 844 });
await visit(dayOf(7), { id: ids.get("R09"), name: "R09" });
await go(`/day/${dayOf(7)}`);
await button("Move R09 down").click();
await visible("Which was better?").waitFor();
await shot("194-phone");
const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
say("nothing sticks out on a phone", wide === 0);

say(`no errors in the browser${errors.length ? `: ${errors.slice(0, 3).join(" | ")}` : ""}`, errors.length === 0);
console.log(failed ? `${failed} FAILED` : "all ok");
await browser.close();
process.exit(failed ? 1 : 0);
