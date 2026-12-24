// Bringing in a Goodreads library, in a real browser.
//   node import.mjs <base> <email> <stack log> <shots folder> <folder with the made-up exports>
import { open } from "./session.mjs";
const [base, email, logFile, shots, files] = process.argv.slice(2);
const { browser, context, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
const shot = (name, on = page) => on.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
let failed = 0;
const say = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !more ? "" : `: ${more}`}`); };
const visible = (text, exact = false) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const until = async (test, times = 80) => { for (let i = 0; i < times; i++) { if (await test()) return true; await page.waitForTimeout(100); } return false; };
const seen = (text, exact = false) => until(() => has(text, exact));
const gone = (text, exact = false) => until(async () => !(await has(text, exact)));
const button = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
const link = (name, exact = false) => page.getByRole("link", { name, exact }).filter({ visible: true });
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const main = () => page.evaluate(() => document.body.innerText);
const pick = async (label, file) => {
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), button(label).click()]);
  await chooser.setFiles(`${files}/${file}`);
};

// Something in the log that only goes by the name of one of the books, and a film with the name of another.
const uuid = () => crypto.randomUUID();
const work = async (name, data, title) => {
  const id = uuid();
  const res = await api("PUT", `/api/entries/${uuid()}`, { date: "2026-12-02", title, links: [{ thingId: id, role: "read" }], newThings: [{ id, kind: "work", name, data }] });
  if (res.status !== 201) throw new Error(JSON.stringify(res));
  return id;
};
const kitchen = await work("Kitchen Confidential", { medium: "book" }, "Read Kitchen Confidential");
await api("PUT", `/api/things/${kitchen}`, { name: "Kitchen Confidential", aliases: ["Kitchen"], data: { medium: "book" } }).then((r) => r.status >= 400 && console.log("alias:", r.status, JSON.stringify(r.json)));
const film = uuid();
await api("PUT", `/api/entries/${uuid()}`, { date: "2026-12-03", title: "Watched Dune", links: [{ thingId: film, role: "watched" }], newThings: [{ id: film, kind: "work", name: "Dune", data: { medium: "movie", year: 2021 } }] });
const before = { things: (await api("GET", "/api/things")).json.length, lists: (await api("GET", "/api/lists")).json.length, imports: (await api("GET", "/api/imports")).json.length };

await page.goto(base, { waitUntil: "networkidle" });
say("the start page offers it", (await link("Open import").count()) === 1);
await link("Open import").click();
say("the page says what will happen before anything does", await seen("You see what would come in before anything is saved"));
const out = link("Goodreads' import and export page");
say("the way to the export opens beside the app", (await out.getAttribute("href")) === "https://www.goodreads.com/review/import" && (await out.getAttribute("target")) === "_blank");
await shot("200-import-start");

// ── A file that is not one ─────────────────────────────────────
await pick("Pick the Goodreads file", "not-goodreads.csv");
say("a file that is something else is refused in words", await seen("This file cannot come in as it is"));
console.log("     ", (await main()).split("\n").filter((l) => /Goodreads|Line/.test(l)).join(" | "));
say("and there is no button to import it", (await button("Import").count()) === 0);
await shot("201-not-goodreads");
await button("Pick another file").click();
await pick("Pick the Goodreads file", "broken.csv");
say("a broken line is named", await seen("Line 3"));
await shot("202-broken");
await button("Pick another file").click();

// ── A look ─────────────────────────────────────────────────────
const t0 = Date.now();
await pick("Pick the Goodreads file", "goodreads_library_export.csv");
say("it says what would come in", await seen("What would come in", true));
console.log(`      looked in ${Date.now() - t0} ms`);
console.log((await main()).split("\n").filter(Boolean).slice(0, 45).map((l) => `      ${l}`).join("\n"));
say("nothing is saved by looking", (await api("GET", "/api/things")).json.length === before.things && (await api("GET", "/api/imports")).json.length === before.imports);
say("names that are in the log are asked about", (await has("In your log already?")) && (await button("Medium Raw", false).count()) >= 0);
say("the one that is unclear has no answer yet", (await has("One name above still needs an answer.")) && (await button("Import").isDisabled()));
await shot("203-look");
await button("Kitchen is a different one").click();
say("answering it frees the button", await until(async () => !(await has("still need")) && !(await button("Import").isDisabled())));
await shot("204-answered");

// ── In ─────────────────────────────────────────────────────────
const t1 = Date.now();
await button("Import").click();
say("it goes in", await seen("It's in", true));
console.log(`      imported in ${Date.now() - t1} ms`);
await shot("205-done");
const things = (await api("GET", "/api/things")).json;
const named = (name) => things.filter((t) => t.name === name);
say("the book that was there is there once", named("Medium Raw").length === 1 && !things.some((t) => t.name.startsWith("Medium Raw:")));
say("the book Dune stands beside the film", named("Dune").length === 2);
say("Kitchen is a book of its own", named("Kitchen").length === 1 && named("Kitchen Confidential").length === 1);
say("the import is on the page", (await seen("Imports so far")) && (await has("goodreads_library_export.csv", true)));

// ── In the log and on the lists ────────────────────────────────
await link("Your lists").click();
say("the lists are there", (await seen("To read", true)) && (await has("Favorite books", true)) && (await has("Reading now", true)) && (await has("Did not finish", true)));
say("what was read without a date is on none of them", !(await has("Read, date unknown", true)));
await shot("206-lists");
await link("Favorite books").first().click();
say("the favorites keep the order of the shelf", await until(async () => (await page.evaluate(() => [...document.querySelectorAll("a")].filter((a) => a.offsetParent && /^Open .+\. /.test(a.getAttribute("aria-label") ?? "")).map((a) => a.getAttribute("aria-label")))).at(0)?.startsWith("Open Dune.") ));
await shot("207-favorites");
await page.goto(`${base}/log`, { waitUntil: "networkidle" });
say("the log has the reading", await seen("Read "));
const undated = (await api("GET", "/api/entries?limit=500")).json.filter((e) => e.date === "unknown");
say("the ones without a date are in it too", undated.length > 30 && undated.every((e) => /^(Read|Stopped reading) /.test(e.title)), String(undated.length));
console.log(`      ${undated.length} without a date`);
await shot("208-log");

// ── The same file again, and a later one ───────────────────────
await page.goto(`${base}/import`, { waitUntil: "networkidle" });
await pick("Pick the Goodreads file", "goodreads_library_export.csv");
say("the same file has nothing new", (await seen("Nothing new")) && (await has("All of it is in your log already.")) && (await button("Import").count()) === 0);
await shot("209-again");
await button("Pick another file").click();
await pick("Pick the Goodreads file", "later.csv");
say("a later file brings in only what is new", (await seen("What would come in", true)) && (await has("1 book", true)) && (await has("Different since the last import")));
await shot("210-later");
await button("Import").click();
say("and that goes in", await seen("It's in", true));

// ── Undo ───────────────────────────────────────────────────────
// Something of the first import changed by hand since.
const log = (await api("GET", "/api/entries?limit=100")).json;
const all = Array.isArray(log) ? log : log.entries;
const mine = all.find((e) => e.title?.startsWith("Read The"));
const full = mine;
const changed = await api("PUT", `/api/entries/${mine.id}`, { date: full.date, title: `${full.title} on the porch`, body: full.body, tags: full.tags, links: full.links.map(({ thing, role, detail }) => ({ thingId: thing.id, role, detail })) });
say("an imported entry can be changed by hand", changed.status === 200, JSON.stringify(changed).slice(0, 300));
await page.goto(`${base}/import`, { waitUntil: "networkidle" });
say("both imports are listed, newest first", (await seen("later.csv")) && (await button("Undo the import of", false).count()) === before.imports + 2);
await button("Undo the import of Goodreads, goodreads_library_export.csv").click();
say("undoing asks first", await seen("Take out what this import brought in?"));
await shot("211-undo-asks");
await button("Keep it").click();
say("and can be left", await gone("Take out what this import brought in?"));
await button("Undo the import of Goodreads, goodreads_library_export.csv").click();
const t2 = Date.now();
await button("Yes, undo it").click();
say("it takes out what it brought in", await seen("Taken out:"));
console.log(`      undone in ${Date.now() - t2} ms`);
say("what changed since stays, by name", await has(`${full.title} on the porch`));
await shot("212-undone");
const left = (await api("GET", "/api/things")).json;
say("your own records are as they were", left.some((t) => t.name === "Medium Raw") && left.some((t) => t.name === "Kitchen Confidential") && !left.some((t) => t.name === "Kitchen"));
console.log(`      things: ${before.things} before, ${things.length} with the library, ${left.length} after undoing`);
await button("Undo the import of Goodreads, later.csv").click();
await button("Yes, undo it").click();
say("the later one goes too", await until(async () => (await button("Undo the import of Goodreads, later.csv").count()) === 0));

// ── On a narrow page ───────────────────────────────────────────
const phone = await context.newPage();
await phone.setViewportSize({ width: 390, height: 844 });
await phone.goto(`${base}/import`, { waitUntil: "networkidle" });
const wide = await phone.evaluate(() => document.documentElement.scrollWidth);
say("the page fits a narrow window", wide <= 390, String(wide));
await shot("213-narrow", phone);
const [chooser] = await Promise.all([phone.waitForEvent("filechooser"), phone.getByRole("button", { name: "Pick the Goodreads file" }).click()]);
await chooser.setFiles(`${files}/goodreads_library_export.csv`);
await phone.getByText("What would come in", { exact: true }).waitFor();
await phone.waitForTimeout(400);
await shot("214-narrow-look", phone);
say("and so does the look", (await phone.evaluate(() => document.documentElement.scrollWidth)) <= 390);

say("no errors on the page", errors.length === 0, errors.slice(0, 3).join(" | "));
console.log(failed === 0 ? "all ok" : `${failed} failed`);
await browser.close();
process.exit(failed === 0 ? 0 : 1);
