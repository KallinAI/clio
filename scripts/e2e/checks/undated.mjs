// Something you did without knowing when, in a real browser: found, counted, and given a date later.
//   node undated.mjs <base> <email> <stack log> <shots folder>
import { randomUUID } from "node:crypto";
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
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
const box = (name) => page.getByRole("textbox", { name, exact: true }).filter({ visible: true });
const text = () => page.evaluate(() => document.body.innerText);
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });

// What an import leaves behind: a book with an entry without a date, on a list called "Read". And one given up on.
const [frankenstein, ulysses, emma, list, entry] = Array.from({ length: 5 }, () => randomUUID());
const book = (id, name) => ({ id, kind: "work", name, data: { medium: "book" } });
const put = async (path, body) => { const r = await api("PUT", path, body); if (r.status >= 300) throw new Error(`${path}: ${JSON.stringify(r)}`); };
await put(`/api/entries/${entry}`, { date: "unknown", title: "Read Frankenstein", body: "4 of 5 stars.", newThings: [book(frankenstein, "Frankenstein")], links: [{ thingId: frankenstein, role: "read", detail: { progress: "finished", reaction: "liked" } }] });
await put(`/api/entries/${randomUUID()}`, { date: "unknown", title: "Stopped reading Ulysses", newThings: [book(ulysses, "Ulysses")], links: [{ thingId: ulysses, role: "read", detail: { progress: "abandoned" } }] });
await put(`/api/entries/${randomUUID()}`, { date: "2014", title: "Read Emma", newThings: [book(emma, "Emma")], links: [{ thingId: emma, role: "read", detail: { progress: "finished" } }] });
await put(`/api/lists/${list}`, { name: "Read" });
await put(`/api/lists/${list}/items/${randomUUID()}`, { thingId: frankenstein });
const books = (await api("GET", "/api/entries?limit=100")).json.filter((e) => e.links.some((l) => l.role === "read" && !["started", "continued", "abandoned"].includes(l.detail.progress)));
const read = new Set(books.flatMap((e) => e.links.filter((l) => l.role === "read").map((l) => l.thing.id))).size;

// ── Searching for it, which is where it went wrong ─────────────
await page.goto(base, { waitUntil: "networkidle" });
await link("Search your log").click();
const search = page.getByRole("textbox", { name: "Search your log" }).filter({ visible: true }).last();
await search.waitFor();
await page.keyboard.type("frankenstein");
say("the search says it was read", await seen("Read, date unknown · liked it · on “Read”", true), (await text()).slice(0, 600));
await shot("300-search");
await search.fill("ulysses");
say("and of one given up on it does not", await seen("Gave up on it, date unknown", true));

// ── Asking ─────────────────────────────────────────────────────
await search.fill("How many books have I read?");
await page.keyboard.press("Enter");
say(`"How many books have I read?" counts it: ${read}`, await seen(`${read} books`, true), (await text()).slice(0, 600));
say("and leaves out the one given up on", !(await has("Ulysses")));
await shot("301-how-many");
await search.fill("Have I read Frankenstein?");
await page.keyboard.press("Enter");
say(`"Have I read Frankenstein?" says yes, and not when`, (await seen("You read it", true)) && (await has("Your log doesn't say when.", true)), (await text()).slice(0, 600));
await shot("302-have-i");

// ── Its page, and a year put in later ──────────────────────────
await link("read Frankenstein · liked. Open Frankenstein", true).click();
await page.waitForURL(/\/thing\//);
say("its page says that nobody knows when", (await seen("1 time. If you remember the year, put it in the entry below.", true)) && (await has("Date unknown", true)));
await shot("303-thing");
await link("Edit Read Frankenstein").click();
await page.waitForURL(/\/entry\//);
await box("When").waitFor();
say("the entry opens by itself, with an empty box for when", (await box("When").inputValue()) === "" && (await has("No date. It goes to the end of your log, under “Date unknown”.")));
await shot("304-entry");
await box("When").fill("a while back");
await button("Save").click();
say("what is no date is refused in words", await seen("Write when like Dec 21, 2026, May 2019 or 2019. Leave it empty if you don't know."));
await shot("305-no-date");
await page.goBack();
await page.waitForURL(/\/thing\//);
await link("Edit Read Frankenstein").click();
await box("When").waitFor();
say("what was typed is still there after leaving", (await box("When").inputValue()) === "a while back");
await box("When").fill("2012");
say("the line about no date is gone", await gone("No date. It goes to the end of your log"));
await button("Save").click();
await page.waitForURL(/\/thing\//);
say("saving goes back to where you were, with the year", (await seen("2012", true)) && (await gone("If you remember the year")), (await text()).slice(0, 500));
await shot("306-with-a-year");
for (const [typed, want] of [["May 2011", "2011-05"], ["12/21/2010", "2010-12-21"], ["2009-03-04", "2009-03-04"], ["", "unknown"]]) {
  await link("Edit Read Frankenstein").click();
  await box("When").waitFor();
  await box("When").fill(typed);
  await button("Save").click();
  await page.waitForURL(/\/thing\//);
  const now = (await api("GET", `/api/entries/${entry}`)).json;
  say(`"${typed}" is kept as ${want}`, now.date === want, now.date);
}
say("and the page has forgotten the date again", await seen("If you remember the year"));

// ── In the log ─────────────────────────────────────────────────
await page.goto(`${base}/log`, { waitUntil: "networkidle" });
await seen("Read Frankenstein");
const words = (await text()).split("\n");
say("in the log they are at the end, under a heading of their own", words.lastIndexOf("Date unknown") > words.findIndex((l) => l === "2019" || l === "May 2019") && words.indexOf("Read Frankenstein") > words.indexOf("Date unknown"), words.slice(-30).join(" | "));
await visible("Read Frankenstein").first().scrollIntoViewIfNeeded();
await shot("307-log");
console.log(words.filter(Boolean).slice(-16).map((l) => `      ${l}`).join("\n"));
await link("Edit Read Frankenstein").click();
await box("When").waitFor();
await button("Cancel").click();
say("Cancel goes back to the log", await until(async () => new URL(page.url()).pathname === "/log"));

// ── An entry on a day loses its date ───────────────────────────
const today = new Date(); const two = (v) => String(v).padStart(2, "0");
const day = `${today.getFullYear()}-${two(today.getMonth() + 1)}-${two(today.getDate())}`;
const coffee = randomUUID();
await put(`/api/entries/${coffee}`, { date: day, title: "Coffee by the lake" });
await page.goto(`${base}/day/${day}`, { waitUntil: "networkidle" });
await button("Edit Coffee by the lake").click();
await box("When").waitFor();
const written = await box("When").inputValue();
say("on a day the box has the date as people write it", /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(written), written);
await box("When").fill("");
await button("Save").click();
say("without its date it leaves the day", (await until(async () => (await box("When").count()) === 0)) && (await gone("Coffee by the lake")) && (await api("GET", `/api/entries/${coffee}`)).json.date === "unknown");

// ── Opened from an address, by itself ──────────────────────────
await page.goto(`${base}/entry/${coffee}`, { waitUntil: "networkidle" });
say("an entry has an address of its own", (await seen("Start page")) && (await box("Title").inputValue()) === "Coffee by the lake");
await button("Delete").click();
await shot("308-delete");
const sure = button(/^(Yes, delete|Delete this entry|Yes, delete it)$/, false);
await (await sure.count() ? sure : button("Delete")).first().click();
say("and can be deleted there", await until(async () => (await api("GET", `/api/entries/${coffee}`)).status === 404));
await page.goto(`${base}/entry/${randomUUID()}`, { waitUntil: "networkidle" });
say("one that is not there says so", await seen("No such entry."));

// ── On a narrow page ───────────────────────────────────────────
const phone = await context.newPage();
await phone.setViewportSize({ width: 390, height: 844 });
await phone.goto(`${base}/entry/${entry}`, { waitUntil: "networkidle" });
await phone.getByRole("textbox", { name: "When", exact: true }).waitFor();
say("the entry fits a narrow window", (await phone.evaluate(() => document.documentElement.scrollWidth)) <= 390);
await shot("309-narrow", phone);

const real = errors.filter((e) => !/404/.test(e));
say("no errors on the page", real.length === 0, real.slice(0, 3).join(" | "));
console.log(failed === 0 ? "all ok" : `${failed} failed`);
await browser.close();
process.exit(failed === 0 ? 0 : 1);
