// Pasting a note with days and a list, having it read, putting it right, importing it, and undoing that, in a real browser.
//   node days.mjs <base> <email> <stack log> <shots folder>
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
let shotAt = 0;
await page.setViewportSize({ width: 1000, height: 2600 });
const shot = async (name) => { await page.waitForTimeout(150); await page.screenshot({ path: `${shots}/${400 + shotAt++}-${name}.png` }); };
let failed = 0;
const say = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !more ? "" : `: ${more}`}`); };
const visible = (text, exact = false) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const until = async (test, times = 80) => { for (let i = 0; i < times; i++) { if (await test()) return true; await page.waitForTimeout(100); } return false; };
const seen = (text, exact = false, times = 80) => until(() => has(text, exact), times);
const gone = (text, exact = false) => until(async () => !(await has(text, exact)));
const button = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
const box = (label) => page.getByLabel(label, { exact: true }).filter({ visible: true });
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const uuid = () => crypto.randomUUID();
const entries = async () => (await api("GET", "/api/entries?limit=100")).json;

// Two people called Alex, so that it has to be asked which one it was.
for (const name of ["Alex Okafor", "Alex Reyes"]) {
  const thing = uuid();
  await api("PUT", `/api/entries/${uuid()}`, { date: "2020-01-01", title: `Met ${name}`, body: null, tags: [], newThings: [{ id: thing, kind: "person", name, data: {} }], links: [{ thingId: thing, role: "with", detail: { medium: "in_person" } }] });
}
const before = { things: (await api("GET", "/api/things")).json.length, entries: (await entries()).length };

const NOTE = `Japan trip 2018

4/2 - ramen with Priya near the station
4/3 - rain all day, stayed in

Restaurants to try
- Kasama (get the longanisa)
- Avec, West Loop

5/12/19 - dinner w/ Alex at Joe's, short rib was amazing
6/2/19 - called Grandma, and later watched Arrival, loved it
7/4/19 - fireworks with Priya
8/1/19 - nothing much`;

await page.goto(`${base}/import`, { waitUntil: "networkidle" });
say("the page offers it", await seen("Your notes", true));
await box("Your note").fill("hello");
await button("Read it").click();
await page.waitForTimeout(200);
await button("Back to the note").click().catch(() => {});
await box("Your note").fill(NOTE);
await button("Read it").click();
say("it starts reading by itself", await seen("Reading 1 of 6", false, 30));
await shot("days-reading");
say("the list of the same note is there too", await has("Restaurants to try", true));
say("it reads all of them", await seen("Call with Grandma", true, 150) && await gone("Reading"));
await seen("Fireworks with Priya".slice(0, 9));
await until(async () => !(await has("Not read yet")));
await shot("days-read");
say("says from when to when", await has("6 parts of your note say when something happened, from Apr 2, 2018 to Aug 1, 2019."));
say("shows who, where and what", await has("with Alex · in person", true) && await has("at Joe's Diner", true) && await has("ate Short rib · loved", true), "the dinner");
say("two things in one part are two entries", await has("Call with Grandma", true) && await has("Watched Arrival", true));
say("the title of the trip is a tag", await button("#japan trip 2018").count() === 1);

// One name, corrected everywhere.
await button("Correct Priya").click();
await box("Name of this person").fill("Priya Nair");
await button("Change it everywhere").click();
say("a name put right is right everywhere", await until(async () => (await visible("with Priya Nair · in person", true).count()) === 2));

// One entry put right.
await button("Change nothing much").click();
await box("Title").fill("A quiet day");
await box("When").fill("Aug 2, 2019");
await button("Add a book").click();
await box("Read (book)").fill("Piranesi");
await button("Liked it").last().click();
await shot("days-editing");
await button("Done").click();
say("an entry can be put right", await seen("A quiet day", true) && await has("Aug 2, 2019", true) && await has("read Piranesi · liked", true));
await button("Leave out Apr 3, 2018").click();
say("a part can be left out", await seen("Apr 3, 2018 is left out: rain all day, stayed in"));

say("then says what would come in", await seen("What would come in", true, 100) && await seen("6 entries, from Apr 2, 2018 to Aug 2, 2019", false, 50), await visible(/entries, from/).first().textContent().catch(() => "nothing"));
say("asks which Alex", await has("The same as Alex Okafor") && await has("The same as Alex Reyes"));
say("does not import before that is said", await has("One name above still needs an answer."));
await page.getByRole("button", { name: /^Alex is the same as Alex Okafor/ }).first().click();
await gone("One name above still needs an answer.");
await page.waitForTimeout(300);
await shot("days-look");
await button("Import").click();
say("goes in", await seen("It's in", true));
await shot("days-done");
const log = await entries();
const dinner = log.find(({ title }) => title === "Dinner at Joe's with Alex");
say("the dinner is in the log", dinner?.date === "2019-05-12" && dinner.body === "dinner w/ Alex at Joe's, short rib was amazing" && dinner.links.map(({ role, thing }) => `${role} ${thing.name}`).join() === "with Alex Okafor,at Joe's Diner,ate Short rib", JSON.stringify(dinner?.links));
const ramen = log.find(({ date }) => date === "2018-04-02");
say("the day of the trip has its tag", ramen?.tags.join() === "japan trip 2018", JSON.stringify(ramen?.tags));
say("what was put right came in like that", log.some(({ title, date, links }) => title === "A quiet day" && date === "2019-08-02" && links[0]?.detail.reaction === "liked"));
say("what was left out did not", !log.some(({ date }) => date === "2018-04-03"));
say("the list came along", (await api("GET", "/api/lists")).json.some(({ name, count, items }) => name === "Restaurants to try"));

// The same note with one line more.
await button("Import something else").click();
await box("Your note").fill(`${NOTE}\n9/9/19 - coffee with Alex`);
await button("Read it").click();
say("the same note is known again", await seen("5 of them came in before and stay as they are.", false, 60));
await until(async () => !(await has("Not read yet")));
say("Alex is not asked about again", await seen("“Alex” is Alex Okafor, as you said before.", false, 80));
await shot("days-again");

// Without a year anywhere, and a model that goes away in between.
await button("Back to the note").click();
await box("Your note").fill("11/20 - dinner with Ben\n12/25 - MODEL DOWN lunch with Dana\n1/3 - called Ben");
await button("Read it").click();
say("asks for the year when there is none", await seen("Which year is this from?", true) && await has("The first one is Nov 20."));
await shot("days-year");
await page.getByPlaceholder("2019").filter({ visible: true }).fill("2016");
await button("Go on").click();
say("the days after it follow", await seen("Nov 20, 2016", true) && await has("Dec 25, 2016", true) && await has("Jan 3, 2017", true));
say("says so when it cannot be read", await seen("2 are not read yet.", false, 100) && await button("Try again").count() === 1);
await shot("days-stuck");
await button("Take the rest the way it is written").click();
say("takes the rest as it is written", await seen("called Ben", true) && await gone("Not read yet") && await seen("3 entries, from Nov 20, 2016 to Jan 3, 2017", false, 60));
await shot("days-plain");

// Stopping.
await button("Back to the note").click();
await box("Your note").fill(Array.from({ length: 12 }, (_, at) => `3/${at + 1}/15 - walk number ${at + 1} with Ben`).join("\n"));
await button("Read it").click();
await seen("Reading 3 of 12", false, 60);
await button("Stop").click();
say("can be stopped", await seen("are not read yet.") && !(await has("Reading")));
await button("Read the rest").click();
say("and goes on where it was", await until(async () => !(await has("Not read yet")) && !(await has("are not read yet")), 120));

// A server without an assistant.
await button("Back to the note").click();
await page.route("**/api/imports/notes/read", (route) => route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "No assistant is set up on this server yet, so your notes come in the way they are written." }) }));
await box("Your note").fill("2/2/14 - snow. Stayed in with Ben.");
await button("Read it").click();
say("without an assistant they come in as they are written", await seen("No assistant is set up on this server yet, so your notes come in the way they are written.") && await seen("One entry".slice(0, 0) || "1 entry, on Feb 2, 2014", false, 60));
await shot("days-no-assistant");
await page.unroute("**/api/imports/notes/read");

// Something else with the same person, on a day that is there.
await button("Back to the note").click();
await box("Your note").fill("5/12/19 - long walk by the river with Alex\n9/10/19 - first snow, in September");
await button("Read it").click();
say("asks about what may be there already, in other words", await seen("Written down already?", true, 100) && await has("This is about the same as something you have, in other words. If it is the same, it can stay out, so that it is not there twice.") && await has("In your log: “Dinner at Joe's with Alex”"), (await visible(/^In your log/).allTextContents()).join(" | "));
const isPicked = async (name) => (await button(name).getAttribute("aria-pressed")) === "true";
const [KEEP, SAME] = ["Keep “Time with Alex” as well", "“Time with Alex” is the same, leave it out"];
say("and brings it in unless you say otherwise", await isPicked(KEEP) && !(await isPicked(SAME)) && await has("2 entries, from May 12, 2019 to Sep 10, 2019"));
await shot("days-double");
await button(SAME).click();
say("the same one stays out", await seen("1 entry, on Sep 10, 2019") && await isPicked(SAME));
await button(KEEP).click();
await seen("2 entries, from May 12, 2019 to Sep 10, 2019");
await button("Import").click();
await seen("It's in", true);
const both = (await entries()).filter(({ date }) => date === "2019-05-12").map(({ body }) => body).sort();
say("kept, both are in the log", both.join(" | ") === "dinner w/ Alex at Joe's, short rib was amazing | long walk by the river with Alex", both.join(" | "));
await button("Import something else").click();

// And out again.
const undo = page.getByRole("button", { name: /^Undo the import of Your notes/ }).filter({ visible: true });
await until(async () => (await undo.count()) === 2);
for (let left = await undo.count(); left > 0; left--) {
  await undo.first().click();
  await button("Yes, undo it").click();
  await until(async () => (await undo.count()) === left - 1);
}
say("comes out again", await seen("Taken out:"));
const after = { things: (await api("GET", "/api/things")).json.length, entries: (await entries()).length };
say("and leaves nothing behind", JSON.stringify(after) === JSON.stringify(before), JSON.stringify({ before, after }));
const real = errors.filter((e) => !/502|409|Bad Gateway|Conflict/.test(e));
say("no errors in the page", real.length === 0, real.slice(0, 3).join(" | "));
console.log(failed === 0 ? "all ok" : `${failed} failed`);
await browser.close();
