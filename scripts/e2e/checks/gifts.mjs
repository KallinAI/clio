// Tags with details, and a list that fills itself from one. In a real browser.
//   node gifts.mjs <base> <email> <stack log> <shots folder>
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
let shotAt = 0;
await page.setViewportSize({ width: 430, height: 1100 });
const shot = async (name) => { await page.waitForTimeout(150); await page.screenshot({ path: `${shots}/${586 + shotAt++}-${name}.png`, fullPage: true }); };
let failed = 0;
const say = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !more ? "" : `: ${more}`}`); };
const visible = (text, exact = false) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const until = async (test, times = 80) => { for (let i = 0; i < times; i++) { if (await test()) return true; await page.waitForTimeout(100); } return false; };
const seen = (text, exact = false, times = 80) => until(() => has(text, exact), times);
const gone = (text, exact = false) => until(async () => !(await has(text, exact)));
const button = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
const link = (name, exact = true) => page.getByRole("link", { name, exact }).filter({ visible: true });
const box = (label) => page.getByLabel(label, { exact: true }).filter({ visible: true });
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const day = async (date) => (await api("GET", `/api/days/${date}`)).json;
const write = (date, time, text) => api("PUT", `/api/notes/${crypto.randomUUID()}`, { capturedAt: `${date}T${time}:00-06:00`, timezone: "America/Chicago", text });
const read = (date, count) => until(async () => { const { notes } = await day(date); return notes.length === count && notes.every(({ reading }) => reading === "done"); });
const lines = async () => page.getByRole("button", { name: /^(Open|Close) .*\. / }).filter({ visible: true }).evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")));

const date = "2025-11-20";
await write(date, "12:40", "Got Dana a teapot for her birthday, the green one");
say("a note about a present is read", await read(date, 1));
const [present] = (await day(date)).entries;
say("with what it is, from whom, to whom and for what", (present?.tagValues ?? []).map(({ name, thing, words }) => `${name}: ${thing?.name ?? words}`).join(" · ") === "What it is: teapot · From: me · To: Dana · Occasion: birthday", JSON.stringify(present?.tagValues));
await page.goto(`${base}/day/${date}`, { waitUntil: "networkidle" });
say("the day shows that", await seen("What it is: teapot"));
await shot("gift-on-its-day");
await link("Everything with the tag gift").click();
say("its tag opens a page of its own", await seen("1 entry · Details: What it is, From, To, Occasion") && await has("Teapot", true) && await has("From: me · To: Dana · Occasion: birthday"));
await shot("tag-page");

// ── A present by hand, right there ─────────────────────────────────────────
await button("Add something").click();
say("adding there starts with the tag and asks for its details first", await until(async () => (await box("Tags").inputValue().catch(() => "")) === "gift") && await until(async () => (await box("What it is, for gift").count()) === 1));
await box("What it is, for gift").fill("wool blanket");
await button("From, for gift: me").click();
await button("To, for gift: add").click();
await page.getByLabel("Who?").fill("grandma");
await button("Save").click();
say("a name that is typed and not picked is not passed over", await seen("“grandma” is typed but not picked yet."));
await button("Choose Grandma Jo").click();
await box("Occasion, for gift").fill("Christmas");
await box("When").fill("Dec 25, 2025");
await shot("tag-adding");
await button("Save").click();
say("it is there, with who it was from and for", await seen("Wool blanket", true) && await has("From: me · To: Grandma Jo · Occasion: Christmas"));
const [blanket] = (await day("2025-12-25")).entries;
say("on its day too, and with nobody seen", blanket?.tagValues.length === 4 && blanket.links.length === 0 && blanket.title === null, JSON.stringify(blanket));

await button("Add something").click();
await box("What it is, for gift").fill("Garlic press");
await button("From, for gift: add").click();
await page.getByLabel("Who?").fill("Rosalind");
await page.getByText('Add "Rosalind" as a new person').click();
await button("To, for gift: me").click();
await box("When").fill("2024");
await button("Save").click();
say("someone new can be named", await seen("Garlic press", true) && await has("From: Rosalind · To: me") && (await api("GET", "/api/things")).json.some(({ name, kind }) => name === "Rosalind" && kind === "person"));
say("the latest is first", (await lines()).map((line) => line.split(/[ .]+/).slice(1, 3).join(" ")).join("|") === "Wool blanket|Teapot From:|Garlic press", (await lines()).join("|"));

// ── A list that fills itself ───────────────────────────────────────────────
await button("Make a list that fills itself from the tag gift").click();
say("a list of it is called Gifts to begin with", await until(async () => (await box("Name").inputValue().catch(() => "")) === "Gifts") && await has("Whatever has the tag #gift is on this list by itself"));
await shot("tag-list-form");
await button("Make the list").click();
say("the list is there with all three on it", await seen("Fills itself from #gift") && await has("3 things") && await has("Wool blanket", true) && await has("Garlic press", true));
await shot("tag-list");
await button("Narrow it down").click();
await button("Only Christmas, 1").click();
say("it can be narrowed down by a detail", await gone("Garlic press", true) && await has("Wool blanket", true));
await button("Not only Christmas").click();
await button("Only 2024, 1").click();
say("and by the year", await gone("Wool blanket", true) && await has("Garlic press", true));
await button("Not only 2024").click();
await box("Find on this list").fill("rosalind");
say("and by a word", await gone("Wool blanket", true) && await has("Garlic press", true));
await box("Find on this list").fill("");
await button("Hide the choices").click();

// ── What Clio filled in is yours to change ─────────────────────────────────
await page.getByRole("button", { name: /^Open Teapot/ }).filter({ visible: true }).click();
await link("Edit Got Dana a teapot for her birthday, the green one", false).click().catch(() => {});
if (!(await until(async () => (await box("What it is, for gift").count()) === 1, 30))) await page.getByRole("link", { name: /^Edit/ }).filter({ visible: true }).first().click();
await until(async () => (await box("What it is, for gift").count()) === 1);
say("what Clio filled in is there to change", (await box("What it is, for gift").inputValue()) === "teapot" && (await box("Occasion, for gift").inputValue()) === "birthday");
await box("What it is, for gift").fill("Green teapot");
await shot("tag-editing");
await button("Save").click();
say("putting it right names its line", await seen("Green teapot", true) && !(await has("Teapot", true)), (await lines()).join("|"));
await shot("tag-list-opened");

// ── The details are yours ──────────────────────────────────────────────────
await link("Fills itself from #gift ›").click();
await button("Change the tag gift").click();
await box("Detail 4").fill("Holiday");
await button("Add a detail").click();
await box("Detail 5").fill("Cost");
await button("Take out detail 2").click();
await shot("tag-details");
await button("Save").click();
say("taking one out says what goes with it", await seen("“From” is filled in on 3 entries. That goes with it."));
await button("Yes, take it out").click();
say("the details are changed", await seen("Details: What it is, To, Holiday, Cost") && await has("To: Grandma Jo · Holiday: Christmas"));
say("a list of it is one tap away", await link("Open the list Gifts").count() === 1);

// ── Elsewhere ──────────────────────────────────────────────────────────────
const jo = (await api("GET", "/api/things")).json.find(({ name }) => name === "Grandma Jo");
await page.goto(`${base}/thing/${jo.id}`, { waitUntil: "networkidle" });
say("what she was given is on her page", await seen("What it is: Wool blanket", false) || await seen("wool blanket", false));
await shot("tag-person");
await page.goto(`${base}/log?ask=${encodeURIComponent("What's on my gifts list?")}`, { waitUntil: "networkidle" });
say("a question about the list is answered with what is on it", await seen("3 things", true) && await has("Green teapot", true) && await has("To: Grandma Jo · Holiday: Christmas"));
await shot("tag-question");

await page.goto(`${base}/lists`, { waitUntil: "networkidle" });
await seen("Gifts");
await button("Make a list by hand").click();
await box("Name").fill("Concerts");
await button("Fills itself from a tag").click();
say("one that fills itself has nothing to tick off", (await button("Tick things off").count()) === 0 && (await button("Best first").count()) === 0);
say("the tags you use are offered", await seen("#gift", true));
await box("The tag it fills itself from").fill("concert");
await shot("tag-list-by-hand");
await button("Make the list").click();
say("one with nothing on it yet says how it fills", await seen("Nothing has the tag #concert yet. Whatever gets it is here by itself."));

say("no errors on the page", errors.length === 0, errors.join(" | "));
await browser.close();
process.exit(failed ? 1 : 0);
