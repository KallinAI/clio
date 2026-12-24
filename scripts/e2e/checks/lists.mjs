// Lists in a real browser: making them, adding by name and by lookup, ticking off, narrowing down, moving, correcting a thing.
//   node lists.mjs <base> <email> <stack log> <shots folder>
import { randomUUID } from "node:crypto";
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, context, page } = await open({ base, email, logFile });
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
const tick = (name) => page.getByRole("checkbox", { name, exact: true }).filter({ visible: true });
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
/** The names on a list as they stand on the page, top to bottom. */
const order = () => page.evaluate(() => [...document.querySelectorAll('[role="link"], a')].filter((a) => a.offsetParent && /^Open .+\. /.test(a.getAttribute("aria-label") ?? "")).map((a) => a.getAttribute("aria-label").replace(/^Open (.+?)\. .*$/, "$1")));
const now = new Date();
const two = (v) => String(v).padStart(2, "0");
const today = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;

// ── From nothing ───────────────────────────────────────────────
await page.goto(base, { waitUntil: "networkidle" });
say("the start page offers to start a list", await seen("Start a list ›", true));
await visible("Start a list ›").click();
await button("Start the list To watch").waitFor();
await shot("150-no-lists");
await button("Start the list To watch").click();
await box("What goes on “To watch”?").waitFor();
say("a new list opens ready to add to", await seen("Empty", true));

// A film nobody has logged, by name
await box("What goes on “To watch”?").fill("Dune");
await seen("Movie", true);
await shot("151-adding");
say("films come first, and shows can be looked up", (await has("Look up \"Dune\" as a TV show")) && !(await has("as a book")));
await button("Movie").click();
say("the film is on the list", await seen("“Dune” is on the list.", true));
say("the box is ready for the next", (await box("What goes on “To watch”?").inputValue()) === "");
await box("What goes on “To watch”?").fill("dune");
say("typing it again says it is there already", await seen("Already on this list", true));

// A show, from the catalog
await box("What goes on “To watch”?").fill("the bear");
await button('Look up "the bear" as a TV show', false).click();
await page.getByRole("button", { name: /^Pick The Bear\./ }).first().click();
say("a show from a lookup is on the list", await seen("“The Bear” is on the list.", true));
await button("Take The Bear off again").click();
say("undo takes it off", await until(async () => !(await order()).includes("The Bear")));
await box("What goes on “To watch”?").fill("the bear");
await button("Choose The Bear").click();
say("and it can be picked again, from the log", await until(async () => (await order())[0] === "The Bear"));
await button("Close").click();
await shot("152-to-watch");
say("nothing was logged for it", (await api("GET", "/api/entries?limit=50")).json.every((e) => e.links.every((l) => !["Dune", "The Bear"].includes(l.thing.name))));

// ── A note, and who suggested it ───────────────────────────────
await button("Change Dune on this list").click();
await box("Note").fill("The one from 2021");
await button("Save what you wrote about Dune").click();
say("a note is kept", await seen("The one from 2021", true));
await button("Change Dune on this list").click();
await button("Who suggested it?").click();
await box("Who suggested it?").fill("Sam");
await seen("Choose Sam", false);
await shot("153-choices");
await page.getByRole("button", { name: /^(Choose Sam|Add "Sam")/ }).filter({ visible: true }).first().click();
say("so is who suggested it", await seen("Suggested by Sam", false));
await button("Close the choices for Dune").click();

// ── Found in the main search, with its list ────────────────────
await page.goto(`${base}/log?q=dune`, { waitUntil: "networkidle" });
say("the main search shows it and the list it is on", await seen("On “To watch”", true));
await shot("154-search");
await page.goto(`${base}/log?q=watch`, { waitUntil: "networkidle" });
say("a list is found by its name", (await seen("Lists", true)) && (await link("Open the list To watch").count()) === 1);

// ── Watching it offers to tick it off ──────────────────────────
const lists = (await api("GET", "/api/lists")).json;
const toWatch = lists.find((l) => l.name === "To watch");
const items = (await api("GET", `/api/lists/${toWatch.id}`)).json.items;
const dune = items.find((i) => i.thing.name === "Dune");
await page.goto(`${base}/day/${today}`, { waitUntil: "networkidle" });
await button("Write an entry by hand").click();
await box("Title").fill("Film night");
await button("Add: Watched").click();
await box("What did you watch?").fill("dune");
await button("Choose Dune").click();
await button("Save").click();
await visible("On your lists").waitFor();
say("the day asks whether to tick it off", await seen("Tick it off?", false));
await shot("155-offer");
await button("Tick off Dune on To watch").click();
say("ticked off, and it says so", (await seen("is done on", false)) && (await gone("Tick it off?", false)));
await shot("156-ticked");
await link("To watch", true).first().click();
await visible("Done: 1").waitFor();
say("on the list it is among what is done", !(await order()).includes("Dune"));
await button("Show what is done, 1").click();
say("with the day it was", await seen("Done ", false));
await shot("157-done");
const after = (await api("GET", `/api/lists/${toWatch.id}`)).json.items.find((i) => i.thing.name === "Dune");
say("the ticked item leads to its entry", after.done?.entryId && after.done.date === today);
await link("The entry about Dune", true).click();
say("and opens it", await until(async () => page.url().endsWith(`/day/${today}`) && (await has("Film night", true))));
await page.goBack();
await button("Show what is done, 1").or(button("Hide what is done")).first().waitFor();
if (!(await tick("Put Dune back").count())) await button("Show what is done, 1").click();
await tick("Put Dune back").click();
say("it can be put back", await until(async () => (await order()).includes("Dune")));

// ── Ticking by hand, and a slip of the finger ──────────────────
await tick("Tick off The Bear").click();
await tick("Put The Bear back").waitFor();
say("ticked by hand, it stays where it is", (await order()).includes("The Bear"));
await shot("158-by-hand");
await tick("Put The Bear back").click();
await tick("Tick off The Bear").waitFor();
say("and a second tap takes that back", (await api("GET", `/api/lists/${toWatch.id}`)).json.items.every((i) => i.done === null));

// ── Restaurants, narrowed down by city ─────────────────────────
await page.goto(`${base}/lists`, { waitUntil: "networkidle" });
await button("Start the list Restaurants to try").click();
await box("What goes on “Restaurants to try”?").waitFor();
for (const name of ["Girl & the Goat", "Kasama", "Avec", "Franklin Barbecue", "Odd Duck", "Lula Cafe"]) {
  await box("What goes on “Restaurants to try”?").fill(name);
  await button(`Add "${name}" as a new restaurant`).click();
  await visible(`“${name}” is on the list.`).waitFor();
}
await button("Close").click();
say("six restaurants by name, the newest on top", (await order()).join() === "Lula Cafe,Odd Duck,Franklin Barbecue,Avec,Kasama,Girl & the Goat");
for (const [name, city] of [["Girl & the Goat", "Chicago"], ["Kasama", "Chicago"], ["Franklin Barbecue", "Austin"], ["Odd Duck", "Austin"]]) {
  await button(`Change ${name} on this list`).click();
  await box("City or town").fill(city);
  await button(`Save what you wrote about ${name}`).click();
  await button(`Change ${name} on this list`).waitFor();
}
say("the city shows next to what it is", await seen("Restaurant · Chicago", true));
await button("Narrow it down").click();
await button("Only Chicago, 2").waitFor();
await shot("159-narrow");
await button("Only Chicago, 2").click();
say("only that city's places", await until(async () => (await order()).join() === "Kasama,Girl & the Goat"));
await shot("160-chicago");
await button("Not only Chicago").click();
await box("Find on this list").fill("odd");
say("and by typing", await until(async () => (await order()).join() === "Odd Duck"));
await box("Find on this list").fill("");

// ── Order ──────────────────────────────────────────────────────
await until(async () => (await order()).length === 6);
await button("Change Avec on this list").click();
await button("Move Avec up").click();
say("up by one", await until(async () => (await order()).join() === "Lula Cafe,Odd Duck,Avec,Franklin Barbecue,Kasama,Girl & the Goat"));
await button("Move Avec to the top").click();
say("to the top", await until(async () => (await order())[0] === "Avec"));
await button("Move Avec down").click();
say("down by one", await until(async () => (await order())[1] === "Avec"));
await button("Move Avec to the end").click();
say("to the end", await until(async () => (await order()).at(-1) === "Avec"));
await shot("161-moved");
await button("Close the choices for Avec").click();

// ── The list itself ────────────────────────────────────────────
await button("Change this list").click();
await box("Name").fill("Places to eat");
await button("Best first").click();
await shot("162-form");
await button("Save").click();
say("renamed and numbered", (await seen("Places to eat", true)) && (await seen("6", true)));
await shot("163-ranked");

// ── A thing's own page: lists, and putting it right ────────────
await link("Open Kasama.").click();
await visible("On “Places to eat”", false).or(visible("Number 4 on “Places to eat”")).first().waitFor();
say("its page says which list, and where on it", await has("Number", false));
await button("Change what is known about Kasama").click();
await box("Also called, with commas between").fill("Kasama Chicago");
await box("State or region").fill("Illinois");
await box("Tags, with commas between").fill("filipino, #brunch");
await button("Cafe").click();
await shot("164-form-place");
await button("Save").click();
say("facts, other names and tags are kept", (await seen("Also called Kasama Chicago", true)) && (await seen("Chicago, Illinois", true)) && (await seen("#filipino", true)) && (await seen("#brunch", true)));
await shot("165-place");
await page.goto(`${base}/log?q=filipino`, { waitUntil: "networkidle" });
say("a tag on a thing is searched too", (await link("Open Kasama.").count()) === 1);

// A person's birthday, the way people write it
const sam = (await api("GET", "/api/things")).json.find((t) => t.kind === "person" && t.name.startsWith("Sam"));
await page.goto(`${base}/thing/${sam.id}`, { waitUntil: "networkidle" });
await button(`Change what is known about ${sam.name}`).click();
await box("Birthday").fill("sometime in May");
await button("Save").click();
say("a birthday that is none is not sent", await seen("Write the birthday like", false));
await box("Birthday").fill("May 5th, 1990");
await button("Save").click();
say("one that is, is", await seen("Birthday May 5, 1990", true));
await button(`Change what is known about ${sam.name}`).click();
const grandma = (await api("GET", "/api/things")).json.find((t) => t.kind === "person" && t.id !== sam.id);
await box("Name").fill(grandma.name);
await button("Save").click();
say("another's name is asked about", (await seen("You already have", false)) && (await button("Save it anyway").count()) === 1);
await shot("166-same-name");
await button("Cancel").click();

// ── From a thing's page onto a list ────────────────────────────
const film = (await api("GET", "/api/things")).json.find((t) => t.name === "The Bear");
await page.goto(`${base}/lists`, { waitUntil: "networkidle" });
await button("Start the list Favorite films").click();
await box("What goes on “Favorite films”?").waitFor();
await page.goto(`${base}/thing/${film.id}`, { waitUntil: "networkidle" });
await button("Add to another list").click();
await button("Put it on Favorite films").waitFor();
say("only lists that fit are offered first", (await button("Put it on Places to eat").count()) === 0);
await shot("167-put-on");
await button("Put it on Favorite films").click();
say("put on a list from its page", await seen("Number 1 on “Favorite films”", true));

// ── The start page, and deleting ───────────────────────────────
await page.goto(base, { waitUntil: "networkidle" });
say("the start page has the lists", (await link("Open the list Favorite films").count()) === 1 && (await link("Open the list Places to eat").count()) === 1);
await shot("168-start");
await link("Open the list Favorite films").click();
await button("Change this list").click();
await button("Delete").click();
await button("Yes, delete it").click();
say("a list can be deleted", await until(async () => !(await api("GET", "/api/lists")).json.some((l) => l.name === "Favorite films")));
say("and it leaves the start page", (await seen("Recent", true)) && (await until(async () => (await link("Open the list Favorite films").count()) === 0)) && (await link("Open the list Places to eat").count()) === 1);
say("what was on it stays", (await api("GET", `/api/things/${film.id}`)).status === 200);

const real = errors.filter((e) => !/status of 409/.test(e));
say(`no errors on the page${real.length ? `: ${real.slice(0, 3).join(" | ")}` : ""}`, real.length === 0);
await browser.close();
console.log(failed ? `${failed} FAILED` : "all ok");
process.exit(failed ? 1 : 0);
