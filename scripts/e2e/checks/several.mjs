// Several presents in one note: each on its own line, on the day, on the page of the tag, on the list, in the form, and in an answer. In a real browser.
//   node several.mjs <base> <email> <stack log> <shots folder>
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
let shotAt = 0;
await page.setViewportSize({ width: 430, height: 1100 });
const shot = async (name) => { await page.waitForTimeout(150); await page.screenshot({ path: `${shots}/${1200 + shotAt++}-several-${name}.png`, fullPage: true }); };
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
/** "scarf: me > Mom", a line for each. */
const told = (entry) => {
  const sets = Map.groupBy(entry?.tagValues ?? [], ({ set = 0 }) => set);
  return [...sets.values()].map((its) => { const of = (name) => its.filter((one) => one.name === name).map(({ thing, words }) => thing?.name ?? words).join(" + "); return `${of("What it is")}: ${of("From") || "?"} > ${of("To") || "?"}${of("Occasion") ? `, ${of("Occasion")}` : ""}`; }).join(" | ");
};

const date = "2025-11-24";
await write(date, "12:40", "Gave Dana a scarf for Christmas, Wendell gave me a mug");
say("a note about two presents is read", await read(date, 1));
const first = (await day(date)).entries[0];
say("each with who gave it to whom", told(first) === "scarf: me > Dana, Christmas | mug: Wendell > me, Christmas", told(first));

await page.goto(`${base}/day/${date}`, { waitUntil: "networkidle" });
say("the day has a line for each", await seen("What it is: scarf · From: me · To: Dana · Occasion: Christmas") && await has("What it is: mug · From: Wendell · To: me · Occasion: Christmas"));
await shot("on-its-day");
await link("Everything with the tag gift").first().click();
say("so does the page of the tag", await seen("Scarf", true) && await has("Mug", true) && await has("From: me · To: Dana · Occasion: Christmas") && await has("From: Wendell · To: me · Occasion: Christmas"));
await shot("tag-page");

// ── In the form ────────────────────────────────────────────────────────────
await page.goto(`${base}/entry/${first.id}`, { waitUntil: "networkidle" });
if (!(await until(async () => (await box("What it is, for gift, 1 of 2").count()) === 1, 30))) await page.getByRole("link", { name: /^Edit/ }).filter({ visible: true }).first().click().catch(() => {});
say("the form has boxes for each", await until(async () => (await box("What it is, for gift, 1 of 2").count()) === 1 && (await box("What it is, for gift, 2 of 2").count()) === 1));
say("filled in for each", (await box("What it is, for gift, 1 of 2").inputValue()) === "scarf" && (await box("What it is, for gift, 2 of 2").inputValue()) === "mug");
await shot("form");
await button("Another one for gift").click();
say("one more can be added", await until(async () => (await box("What it is, for gift, 3 of 3").count()) === 1));
await box("What it is, for gift, 3 of 3").fill("Kite");
await button("From, for gift, 3 of 3: me").click();
await button("To, for gift, 3 of 3: add").click();
await page.getByLabel("Who?").fill("Grandma Jo");
await button("Choose Grandma Jo").click();
await shot("form-of-three");
await button("Save").click();
await until(async () => told((await day(date)).entries[0]).includes("Kite"));
const second = (await day(date)).entries[0];
say("and is one of three after saving", told(second) === "scarf: me > Dana, Christmas | mug: Wendell > me, Christmas | Kite: me > Grandma Jo", told(second));

await page.goto(`${base}/entry/${first.id}`, { waitUntil: "networkidle" });
if (!(await until(async () => (await box("What it is, for gift, 1 of 3").count()) === 1, 30))) await page.getByRole("link", { name: /^Edit/ }).filter({ visible: true }).first().click().catch(() => {});
await until(async () => (await box("What it is, for gift, 1 of 3").count()) === 1);
await button("Take this one out of gift, 2 of 3").click();
say("the middle one can be taken out", await until(async () => (await box("What it is, for gift, 2 of 2").count()) === 1) && (await box("What it is, for gift, 2 of 2").inputValue()) === "Kite");
await button("Save").click();
await until(async () => !told((await day(date)).entries[0]).includes("mug"));
const third = (await day(date)).entries[0];
say("and the others stay as they were", told(third) === "scarf: me > Dana, Christmas | Kite: me > Grandma Jo", told(third));

// ── On a list, and in an answer ────────────────────────────────────────────
await page.goto(`${base}/tag/gift`, { waitUntil: "networkidle" });
await seen("Scarf", true);
await button("Make a list that fills itself from the tag gift").click();
await until(async () => (await box("Name").inputValue().catch(() => "")) === "Gifts");
await button("Make the list").click();
say("a list has a line for each and counts them", await seen("Fills itself from #gift") && await seen("2 things") && await has("Scarf", true) && await has("Kite", true));
await shot("list");
await page.goto(`${base}/lists`, { waitUntil: "networkidle" });
say("the page of all lists counts them too", await seen("Gifts") && await seen("2 things"));
await page.goto(`${base}/log?ask=${encodeURIComponent("What did I give Dana?")}`, { waitUntil: "networkidle" });
say("asked about one, that one is the answer", await seen("Scarf", true) && !(await has("Kite", true)));
await shot("answer");

// ── An older app says nothing of which is which ────────────────────────────
const { json: entry } = await api("GET", `/api/entries/${first.id}`);
const flat = entry?.tagValues?.map(({ set: _, ...value }) => value);
say("the entry can be asked for by itself", Array.isArray(flat) && flat.length > 0, JSON.stringify(entry)?.slice(0, 200));

say("no errors on the page", errors.length === 0, errors.join(" | "));
await browser.close();
process.exit(failed ? 1 : 0);
