// A note is an entry at once, Clio fills it in and asks, and any day can be added to. In a real browser.
//   node notes.mjs <base> <email> <stack log> <shots folder>
import { execFileSync } from "node:child_process";
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
let shotAt = 0;
await page.setViewportSize({ width: 430, height: 1500 });
const shot = async (name) => { await page.waitForTimeout(150); await page.screenshot({ path: `${shots}/${500 + shotAt++}-${name}.png` }); };
let failed = 0;
const say = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !more ? "" : `: ${more}`}`); };
const visible = (text, exact = false) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const until = async (test, times = 80) => { for (let i = 0; i < times; i++) { if (await test()) return true; await page.waitForTimeout(100); } return false; };
const seen = (text, exact = false, times = 80) => until(() => has(text, exact), times);
const gone = (text, exact = false) => until(async () => !(await has(text, exact)));
const button = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
const link = (name, exact = false) => page.getByRole("link", { name, exact }).filter({ visible: true });
const box = (label) => page.getByLabel(label, { exact: true }).filter({ visible: true });
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const uuid = () => crypto.randomUUID();
const two = (v) => String(v).padStart(2, "0");
const dateOf = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const today = dateOf(new Date());
const day = async (date) => (await api("GET", `/api/days/${date}`)).json;
const said = (entry) => (entry?.links ?? []).map(({ role, thing }) => `${role} ${thing.name}`).sort().join(", ");
const add = async (words) => { await page.getByRole("textbox").filter({ visible: true }).first().fill(words); await button("Add to this day").click(); };

// Two people called Alex, so that it has to be asked which one it was.
for (const name of ["Alex Okafor", "Alex Reyes"]) {
  const thing = uuid();
  await api("PUT", `/api/entries/${uuid()}`, { date: "2020-01-01", title: `Met ${name}`, body: null, tags: [], newThings: [{ id: thing, kind: "person", name, data: {} }], links: [{ thingId: thing, role: "with", detail: { medium: "in_person" } }] });
}

// ── The start page ─────────────────────────────────────────────────────────
await page.goto(base, { waitUntil: "networkidle" });
say("no inbox to work through, and no days left open", !(await has("Inbox", true)) && !(await has("Catch up")) && !(await has("still open")));
say("no questions, no mention of them", !(await has("question")));
await shot("notes-start");
await link("Today. Nothing yet").click();

// ── A note is an entry ─────────────────────────────────────────────────────
say("today has a box to write in", await seen("What happened?", true) && await seen("It is in your log right away, and Clio fills in who, where and what."));
say("and nothing to finish", !(await has("Done with this day")) && !(await has("Nothing notable")) && !(await has("Suggest entries")));
await shot("notes-empty");
await add("Dinner at Joe's with Priya, short rib was great");
say("a note is there at once, in your words", await seen("Dinner at Joe's with Priya, short rib was great", true, 20));
say("and says that it is being filled in", await seen("Clio is filling this in…", true, 20));
await shot("notes-reading");
say("who, where and what come by themselves", await seen("with Priya · in person", true) && await has("at Joe's Diner", true) && await has("Filled in by Clio.", true), said((await day(today)).entries[0]));
say("the box is empty again", (await box("What happened?").inputValue()) === "");
await shot("notes-filled");
await button("Dinner at Joe's with Priya, short rib was great is right").click();
say("saying it is right takes the mark off", await gone("Filled in by Clio.", true));

// ── Questions ──────────────────────────────────────────────────────────────
await add("Coffee with Alex this morning");
say("of a name that fits two, one is on the entry, and it is asked about", await seen('Is "Alex" Alex Okafor?', true) && await has("with Alex Okafor · in person", true));
await shot("notes-which");
await button('Is "Alex" Alex Okafor? Alex Reyes').click();
say("the answer is on the entry", await seen("with Alex Reyes · in person", true) && await gone('Is "Alex" Alex Okafor?') && !(await has("with Alex Okafor · in person", true)));
await add("We had dinner at Joe's again");
say("who was there is asked when only we were", await seen("Who were you with at Joe's Diner?", true));
await page.getByPlaceholder("Names, like Dana and Sam").fill("Dana and Priya");
await shot("notes-who");
await button("Answer: Who were you with at Joe's Diner?").click();
say("typed names are read", await seen("with Dana · in person", true) && await gone("Who were you with"));

// ── Just my words ──────────────────────────────────────────────────────────
await add("Watched Arrival, loved it");
say("a film is a film", await seen("watched Arrival", false), said((await day(today)).entries.at(-1)));
await button("Just my words for Watched Arrival, loved it").click();
say("back to just your words", await until(async () => said((await day(today)).entries.at(-1)) === "") && await gone("watched Arrival · loved"));
await button("Let Clio fill in Watched Arrival, loved it").click();
say("and filled in again when you ask", await seen("watched Arrival", false));

// ── Lists ──────────────────────────────────────────────────────────────────
await add("Add Dune to my watch list");
say("what you ask for is on the list", await seen("“Dune” is on To watch.", true));
say("and is no entry", !(await day(today)).entries.some(({ title }) => title?.includes("Dune")));
await shot("notes-list");
await button("Take “Dune” off To watch and keep just my words").click();
say("unless that was not what you meant", await seen("Add Dune to my watch list", true) && await gone("“Dune” is on To watch."));

// ── Another day ────────────────────────────────────────────────────────────
await page.goto(base, { waitUntil: "networkidle" });
await button("Open another day").click();
await box("Which day?").fill("soon");
await button("Open that day").click();
say("says how to write a day", await seen("Write a day up to today"));
await box("Which day?").fill("Dec 3, 2025");
await button("Open that day").click();
say("any day can be opened", await seen("Wednesday, December 3, 2025", true));
await box("What happened that day?").fill("Lunch with Priya");
await page.reload({ waitUntil: "networkidle" });
say("what you typed is still there after closing the page", (await box("What happened that day?").inputValue()) === "Lunch with Priya");
await button("Add to this day").click();
say("a note for that day is on that day", await seen("with Priya · in person", true));
const then = await day("2025-12-03");
say("dated to it, whenever it was written", then.entries[0]?.date === "2025-12-03" && then.notes[0]?.day === "2025-12-03" && then.notes[0].capturedAt.slice(0, 4) === new Date().toISOString().slice(0, 4), JSON.stringify(then.notes[0]));
await shot("notes-another-day");

// ── The questions of all days ──────────────────────────────────────────────
await add("Tea with Alex");
await seen('Is "Alex" Alex Reyes?', true);
await add("We had dinner at Joe's");
await seen("Who were you with at Joe's Diner?", true);
await page.goto(base, { waitUntil: "networkidle" });
say("the start page says how many there are", await seen("Clio has 2 questions for you", true));
await shot("notes-start-questions");
await link("Clio has 2 questions for you").click();
say("they are all on one page, with the entry", await seen("Everything here is in your log already.") && await has("Tea with Alex", true) && await has("Dec 3, 2025", true));
await shot("notes-queue");
await button('Is "Alex" Alex Reyes? Someone new').click();
say("an answered one goes", await gone('Is "Alex" Alex Reyes?'));
await button("Skip: Who were you with at Joe's Diner?").click();
say("and so does a skipped one", await seen("No questions. When Clio is not sure about something in your notes, it asks here."));
say("somebody new of the same name is made", (await api("GET", "/api/things")).json.some(({ name }) => name === "Alex"));

// ── More than one note can hold ────────────────────────────────────────────
await page.goto(`${base}/day/2025-12-05`, { waitUntil: "networkidle" });
const pages = Array.from({ length: 500 }, (_, at) => `Page ${at + 1} of the old diary, copied out by hand.`).join("\n");
await box("What happened that day?").fill(pages.slice(0, 19_000));
say("a long text is one note", !(await has("more than one note can hold")));
await box("What happened that day?").fill(pages);
say("a very long one says that it becomes two", await seen("This is more than one note can hold, so it becomes 2. Nothing is left out."));
await shot("notes-very-long");
await button("Add to this day").click();
await until(async () => (await day("2025-12-05")).entries.length === 2);
const parts = (await day("2025-12-05")).notes.map(({ text }) => text);
say("and it is there in two, whole and in order", parts.length === 2 && parts.join("\n") === pages && (await box("What happened that day?").inputValue()) === "", JSON.stringify(parts.map((part) => [part.length, part.slice(0, 20), part.slice(-20)])));
say("the box is back to its size", await until(async () => (await box("What happened that day?").boundingBox()).height < 200, 20), JSON.stringify(await box("What happened that day?").boundingBox()));
await page.evaluate(() => { for (const one of document.querySelectorAll("*")) if (one.scrollTop > 0) one.scrollTop = 0; });
await shot("notes-in-two");

// ── Two that belong together ───────────────────────────────────────────────
await page.goto(`${base}/day/2025-12-04`, { waitUntil: "networkidle" });
await add("Dinner with Dana");
await seen("with Dana · in person", true);
await add("The short rib at Joe's was the best part");
await seen("at Joe's Diner", true);
await button("Edit Dinner with Dana").click();
await button("Make The short rib at Joe's was the best part part of the entry you are writing").click();
say("one entry can take in another", (await box("More about it").inputValue()) === "The short rib at Joe's was the best part" && await has("becomes part of the entry you are writing"));
await shot("notes-join");
await button("Save").click();
await gone("becomes part of the entry you are writing");
await until(async () => (await day("2025-12-04")).entries.length === 1);
const joined = await day("2025-12-04");
say("and is one afterwards, with everything both had", joined.entries.length === 1 && said(joined.entries[0]) === "at Joe's Diner, ate Short rib, with Dana" && joined.notes.every(({ status, usedIn }) => status === "used" && usedIn.length === 1), `${joined.entries.length}: ${said(joined.entries[0])}`);

// ── Deleting ───────────────────────────────────────────────────────────────
await button("Edit Dinner with Dana").click();
await button("Delete").click();
await shot("notes-delete");
await button("Yes, delete it").click();
say("a deleted entry takes its notes along", await seen("Show 2 deleted notes", true) && (await day("2025-12-04")).entries.length === 0);
await button("Show 2 deleted notes").click();
await shot("notes-deleted");
await button("Put back: Dinner with Dana").click();
say("and one can be put back", await seen("with Dana · in person", true) && await seen("1 deleted note"));

// ── By hand, and a model that is away ──────────────────────────────────────
await button("Write an entry by hand").click();
await box("Title").fill("Fixed the fence");
await button("Save").click();
say("an entry can still be written by hand", await seen("Fixed the fence", true) && !(await has("Just my words for Fixed the fence")));
await add("MODEL GARBAGE with Dana");
say("a note no use can be made of is in the log all the same", await seen("MODEL GARBAGE with Dana", true));
// It is asked three times, with pauses of minutes between them. Here that is over at once.
execFileSync("docker", ["exec", "lml-dev-db-1", "psql", "-U", "lml", "-d", process.env.DB_NAME ?? "lml_e2e", "-qAt", "-c", "update notes set read_state = 'failed', read_next_at = null where text like 'MODEL GARBAGE%'"]);
await page.goto(page.url(), { waitUntil: "networkidle" });
say("when nothing can be made of it, it says so", await seen("Clio could not fill this in.", true));
say("and it can be tried again", (await button("Clio could not fill this in. Try again").count()) === 1);
await shot("notes-garbage");
await add("MODEL DOWN with Dana");
say("a note is in the log without a model too", await seen("MODEL DOWN with Dana", true));

// ── On a wide page ─────────────────────────────────────────────────────────
await page.setViewportSize({ width: 1280, height: 1300 });
await page.goto(`${base}/day/${today}`, { waitUntil: "networkidle" });
await seen("Dinner at Joe's with Priya", false);
await shot("notes-wide");
await page.goto(`${base}/log`, { waitUntil: "networkidle" });
await seen("Dinner at Joe's with Priya", false);
await shot("notes-log");

const real = errors.filter((text) => !/status of 4\d\d/.test(text));
say("nothing went wrong in the page", real.length === 0, real.join(" | "));
await browser.close();
console.log(failed ? `${failed} failed` : "all good");
process.exit(failed ? 1 : 0);
