// A new tag and what was logged before it: how far Clio is, what it found, yes, no and back, among the questions too. In a real browser.
//   node older.mjs <base> <email> <stack log> <shots folder>
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
let shotAt = 0;
await page.setViewportSize({ width: 430, height: 1100 });
const shot = async (name) => { await page.waitForTimeout(150); await page.screenshot({ path: `${shots}/${900 + shotAt++}-${name}.png` }); };
let failed = 0;
const say = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !more ? "" : `: ${more}`}`); };
const visible = (text, exact = false) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const until = async (test, times = 80) => { for (let i = 0; i < times; i++) { if (await test()) return true; await page.waitForTimeout(100); } return false; };
const seen = (text, exact = false, times = 80) => until(() => has(text, exact), times);
const gone = (text, exact = false) => until(async () => !(await has(text, exact)));
const button = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
const link = (name, exact = true) => page.getByRole("link", { name, exact }).filter({ visible: true });
const box = (name) => page.getByLabel(name, { exact: true }).filter({ visible: true });
const lines = () => page.getByRole("checkbox").filter({ visible: true });
const line = (name) => page.getByRole("checkbox", { name }).filter({ visible: true });
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const day = async (date) => (await api("GET", `/api/days/${date}`)).json;
const write = (date, time, text) => api("PUT", `/api/notes/${crypto.randomUUID()}`, { capturedAt: `${date}T${time}:00-06:00`, timezone: "America/Chicago", text });
const byHand = (date, entry) => api("PUT", `/api/entries/${crypto.randomUUID()}`, { date, ...entry });
const tagged = async (name) => (await api("GET", `/api/tags/${encodeURIComponent(name)}`)).json;
const older = async (name) => (await api("GET", `/api/tags/${encodeURIComponent(name)}/older`)).json;
const entriesOf = (count) => (count === 1 ? "1 older entry" : `${count} older entries`);
const path = () => decodeURIComponent(new URL(page.url()).pathname);

// ── A log from before ──────────────────────────────────────────────────────
await write("2025-11-20", "12:40", "Bucket in the bathroom again, every time it rains");
await write("2025-11-21", "09:10", "Mopped the kitchen, the dishwasher let go");
await write("2025-11-22", "19:10", "Watched the rain from the porch");
await until(async () => (await day("2025-11-22")).notes.every(({ reading }) => reading === "done"));
await byHand("2024-03-02", { title: "Painted the bathroom ceiling" });
const book = crypto.randomUUID();
await byHand("unknown", { newThings: [{ id: book, kind: "work", name: "The Kitchen House", data: { medium: "book", creators: ["Kathleen Grissom"] } }], links: [{ thingId: book, role: "read" }] });

// ── A new tag, and the page it opens ───────────────────────────────────────
await page.goto(`${base}/tags`, { waitUntil: "networkidle" });
await button("Make a tag").click();
await box("Name").fill("leaks");
say("the form says that older entries are looked through", await has("and looks through your older entries for it"));
await box("What it is for").fill("water in the kitchen or the bathroom");
await button("Make the tag").click();
say("the tag's page offers what it fits, by itself", await until(() => path() === "/tag/leaks") && await seen("Does #leaks fit these older entries?"));
say("all of them, newest first, and none that it does not fit", (await lines().count()) === 4 && (await lines().first().innerText()).includes("Mopped the kitchen") && !(await has("Watched the rain")));
say("a book without a word by its title", (await line(/Read The Kitchen House by Kathleen Grissom/).count()) === 1);
say("all are ticked", (await lines().evaluateAll((all) => all.every((one) => one.getAttribute("aria-checked") === "true"))) && (await button("Put #leaks on 4 entries").count()) === 1);
say("and nothing has it yet", (await tagged("leaks")).entries === 0 && await has("0 entries"));
await shot("older-found");

// ── Some of them, and back ─────────────────────────────────────────────────
await line(/The Kitchen House/).click();
await line(/Painted the bathroom/).click();
say("leaving some out says that they do not come up again", (await button("Put #leaks on 2 entries").count()) === 1 && await has("What you leave out does not come up again."));
await shot("older-some");
await button("Put #leaks on 2 entries").click();
say("a yes says what it did", await seen("#leaks is on 2 older entries now.") && await gone("Does #leaks fit"));
say("and they are on its page", await seen("2 entries", true) && await has("Mopped the kitchen") && await has("Bucket in the bathroom") && !(await has("Painted the bathroom")));
await shot("older-yes");
await button("Take back what you said about older entries for leaks").click();
say("undo has all of them back to say yes or no to", await seen("Does #leaks fit these older entries?") && (await lines().count()) === 4 && await gone("is on 2 older entries now") && await seen("0 entries"));
say("ticked, as at first", (await button("Put #leaks on 4 entries").count()) === 1);

// ── The other ways there ───────────────────────────────────────────────────
await page.goto(`${base}/tags`, { waitUntil: "networkidle" });
say("the page with all tags says how many", await seen("May fit 4 older entries") && (await link("Open the tag leaks. 0 entries. May fit 4 older entries").count()) === 1);
await shot("older-on-tags");
await page.goto(base, { waitUntil: "networkidle" });
say("on the start page it is a question", await seen("Clio has 1 question for you"));
await visible("Clio has 1 question for you").click();
say("among the questions it is the same", await until(() => path() === "/questions") && await seen("Does #leaks fit these older entries?") && (await link("Open the tag leaks").count()) === 1 && !(await has("No questions.")));
await shot("older-question");
await line(/The Kitchen House/).click();
await button("Put #leaks on 3 entries").click();
say("what was answered there stays to be taken back", await seen("#leaks is on 3 older entries now.") && (await button("Take back what you said about older entries for leaks").count()) === 1);
await page.waitForTimeout(600);
say("also once the questions were read again", await has("#leaks is on 3 older entries now."));
await page.goto(base, { waitUntil: "networkidle" });
await page.waitForTimeout(400);
say("and the start page has no question any more", !(await has("question for you")));

// ── What was refused does not come again, and what the tag is for can change ──
await page.goto(`${base}/tag/leaks`, { waitUntil: "networkidle" });
const { of: gone1 } = await older("leaks");
say("once it is through, it says so", gone1 >= 5 && await seen(`Clio looked through ${entriesOf(gone1)} on`) && await has("Nothing more fits."), `${gone1}`);
await shot("older-nothing-more");
await button("Look for older entries that leaks fits again").click();
// Three have it by now, and one was refused.
say("looking again leaves out what has it and what was refused", await seen(`Clio looked through ${entriesOf(gone1 - 4)} on`) && (await older("leaks")).of === gone1 - 4 && !(await has("Does #leaks fit")));
await button("Change the tag leaks").click();
await box("What it is for").fill("water in the kitchen or the bathroom, and rain that I watched");
await button("Save").click();
say("with other words for it, it looks again by itself, and finds what fits those", await seen("Does #leaks fit this older entry?") && await has("Watched the rain from the porch") && (await lines().count()) === 1, (await page.locator("body").innerText()).slice(0, 600));
await shot("older-other-words");
await until(async () => (await older("leaks")).lookedAt !== null);

// ── One that Clio knows only by what has it ────────────────────────────────
await byHand("2025-12-01", { title: "Tomatoes on the windowsill", tags: ["plants"] });
await byHand("2025-12-02", { title: "Watered the plants" });
await page.goto(`${base}/tag/plants`, { waitUntil: "networkidle" });
say("without a word on what it is for, it looks when you ask", await seen("Look for older entries it fits") && !(await has("Does #plants fit")));
await button("Look for older entries it fits").click();
say("and offers what it found", await seen("Does #plants fit this older entry?") && await has("Watered the plants"));
await shot("older-by-use");
await button("Put plants on none of these").click();
say("a no says so", await seen("None of them got #plants.") && (await tagged("plants")).entries === 1);
await shot("older-none");

// ── What the tag says more about ───────────────────────────────────────────
await byHand("2025-12-03", { title: "Got Dana a teapot for her birthday" });
await byHand("2025-12-04", { title: "Gift from Omar: a scarf", tags: ["gift"] });
await page.goto(`${base}/tag/gift`, { waitUntil: "networkidle" });
await button("Look for older entries it fits").click();
say("what it says for the details is there to see", await seen("Does #gift fit this older entry?") && await has("teapot") && await has("To: Dana"), await page.locator("body").innerText());
await shot("older-details");
await button("Put #gift on 1 entry").click();
await seen("#gift is on 1 older entry now.");
say("and is filled in with the yes", (await tagged("gift")).items.some(({ values }) => values.some(({ words, thing }) => `${thing?.name ?? words}`.includes("Dana"))));

// ── Another name, from the page with the questions ─────────────────────────
await api("PUT", "/api/tags/rainy", { about: "rain that I watched" });
await until(async () => (await older("rainy")).lookedAt !== null);
await page.goto(`${base}/questions`, { waitUntil: "networkidle" });
await seen("Does #rainy fit this older entry?");
await link("Open the tag rainy").click();
await button("Change the tag rainy").click();
await box("Name").fill("Rain watching");
const wrongName = errors.length;
await button("Save").click();
say("with another name it is still offered", await until(() => path() === "/tag/Rain watching") && await seen("Does #Rain watching fit this older entry?"));
await page.goBack();
say("and among the questions it has that name, and no other", await until(() => path() === "/questions") && await seen("Does #Rain watching fit this older entry?") && await gone("Does #rainy fit"));
await shot("older-renamed");
// The page with the questions was still open behind it, and may have asked for the old name once.
errors.splice(wrongName, errors.length, ...errors.slice(wrongName).filter((one) => !one.includes("404")));
await button("Put Rain watching on none of these").click();
await seen("None of them got #Rain watching.");
await page.goto(`${base}/tag/gift`, { waitUntil: "networkidle" });

// ── Left to you ────────────────────────────────────────────────────────────
await button("Change the tag gift").click();
await button("Only me").click();
await button("Save").click();
say("one that you keep to yourself is not looked for", await seen("Only you put it on.") && !(await has("Look for older")) && !(await has("Look again")) && !(await has("Clio looked through")));

// ── While Clio is at it ────────────────────────────────────────────────────
let polled = 0;
await page.route("**/api/tags/leaks/older", async (route) => { polled++; await route.fulfill({ json: { can: true, of: 430, seen: 118 + 2 * polled, lookedAt: null, more: 0, found: [{ id: crypto.randomUUID(), date: "2025-11-22", precision: "day", says: "A first one, while it is still looking", details: [] }] } }); });
await page.goto(`${base}/tag/leaks`, { waitUntil: "networkidle" });
say("while it is at it, the page says how far", await seen("Clio is looking through your older entries: 12"));
await shot("older-looking");
const first = polled;
say("and looks again by itself", await until(() => polled > first, 60) && await has("A first one, while it is still looking"));
await page.unroute("**/api/tags/leaks/older");

// ── Many ───────────────────────────────────────────────────────────────────
for (let at = 1; at <= 11; at++) await byHand(`2025-10-${String(at).padStart(2, "0")}`, { title: `Balcony, part ${at}` });
await api("PUT", "/api/tags/outside", { about: "whatever we do on our balcony" });
await until(async () => (await api("GET", "/api/tags/outside/older")).json.found.length === 11);
await page.goto(`${base}/tag/outside`, { waitUntil: "networkidle" });
say("of many it shows the first ones", await seen("Show all 11") && (await lines().count()) === 8 && (await button("Put #outside on 11 entries").count()) === 1);
await button("Show all 11").click();
say("and all of them when asked", (await lines().count()) === 11 && await has("Show fewer"));
await page.emulateMedia({ colorScheme: "dark" });
await shot("older-dark");
await page.emulateMedia({ colorScheme: "light" });

say("no errors in the page", errors.length === 0, errors.join(" | "));
console.log(failed === 0 ? "all ok" : `${failed} failed`);
await browser.close();
process.exit(failed === 0 ? 0 : 1);
