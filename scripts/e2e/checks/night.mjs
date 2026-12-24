// Once a day is over, the assistant goes over it: three notes about one dinner are one entry. In a real browser.
//   node night.mjs <base> <email> <stack log> <shots folder>
import { execFileSync } from "node:child_process";
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const REPO = new URL("../../..", import.meta.url).pathname.replace(/\/$/, "");
const { browser, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
let shotAt = 0;
await page.setViewportSize({ width: 430, height: 1300 });
const shot = async (name) => { await page.waitForTimeout(150); await page.screenshot({ path: `${shots}/${540 + shotAt++}-${name}.png` }); };
let failed = 0;
const say = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !more ? "" : `: ${more}`}`); };
const visible = (text, exact = false) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const until = async (test, times = 80) => { for (let i = 0; i < times; i++) { if (await test()) return true; await page.waitForTimeout(100); } return false; };
const seen = (text, exact = false, times = 80) => until(() => has(text, exact), times);
const gone = (text, exact = false) => until(async () => !(await has(text, exact)));
const button = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const uuid = () => crypto.randomUUID();
const day = async (date) => (await api("GET", `/api/days/${date}`)).json;
const said = (entry) => (entry?.links ?? []).map(({ role, thing }) => `${role} ${thing.name}`).sort().join(", ");
const write = (date, time, text) => api("PUT", `/api/notes/${uuid()}`, { capturedAt: `${date}T${time}:00-06:00`, timezone: "America/Chicago", text });
const read = (date, count) => until(async () => { const { notes } = await day(date); return notes.length === count && notes.every(({ reading }) => reading === "done"); });
/** The night, right now: the same command that can be run on the server. */
const night = () => execFileSync("npx", ["tsx", "src/cli/go-over.ts", email], { cwd: `${REPO}/apps/server`, encoding: "utf8", env: process.env });

const dinner = async (date) => {
  await write(date, "19:05", "At Joe's with Priya");
  await write(date, "19:48", "short rib is unreal");
  await write(date, "20:10", "Bought a lamp online");
  await write(date, "22:10", "Dinner was so good. Priya paid, I owe her one");
};
const first = "2025-12-03";
await dinner(first);
say("four notes are read", await read(first, 4));
await page.goto(`${base}/day/${first}`, { waitUntil: "networkidle" });
say("and are four entries at first", await seen("At Joe's with Priya", true) && await has("short rib is unreal", true) && (await day(first)).entries.length === 4);
await shot("night-before");
console.log(`     ${night().trim()}`);
await page.reload({ waitUntil: "networkidle" });
const after = (await day(first)).entries;
say("after the night the dinner is one entry", after.length === 2 && await seen("Put together from 3 notes and filled in for you.", true), JSON.stringify(after.map(({ title }) => title)));
say("with all your words", await has("short rib is unreal", false) && await has("Dinner was so good. Priya paid, I owe her one", false));
say("and everyone and everything in them", said(after[0]) === "at Joe's Diner, ate Short rib, with Priya", said(after[0]));
say("the lamp stays by itself", after[1]?.title === "Bought a lamp online");
await shot("night-after");

await button("Take At Joe's with Priya apart").click();
say("it can be taken apart", await until(async () => (await day(first)).entries.length === 4) && await gone("Put together from 3 notes"));
await read(first, 4);
console.log(`     ${night().trim()}`);
say("and stays apart", (await day(first)).entries.length === 4);
await page.reload({ waitUntil: "networkidle" });
await shot("night-apart");

// ── One that is yours ──────────────────────────────────────────────────────
const second = "2025-12-04";
await dinner(second);
await read(second, 4);
await api("POST", `/api/entries/${(await day(second)).entries[0].id}/right`);
console.log(`     ${night().trim()}`);
await page.goto(`${base}/questions`, { waitUntil: "networkidle" });
const question = `Is this about the same thing as "At Joe's with Priya"?`;
say("one you said is right is asked about", await seen(question, true));
await shot("night-question");
await button(`${question} Yes, make it one`).click();
say("a yes makes it one", await gone(question) && await until(async () => (await day(second)).entries.length === 2));
await page.goto(`${base}/day/${second}`, { waitUntil: "networkidle" });
const [one] = (await day(second)).entries;
say("that is still yours", one.filledIn === false && one.sources.notes.length === 3 && said(one) === "at Joe's Diner, ate Short rib, with Priya", said(one));
say("with every word of the three notes", `${one.title} ${one.body}` === "At Joe's with Priya short rib is unreal\n\nDinner was so good. Priya paid, I owe her one", `${one.title} ${one.body}`);
await shot("night-yours");

// ── The day itself gets to answer first ────────────────────────────────────
for (const name of ["Alex Okafor", "Alex Reyes"]) {
  const thing = uuid();
  await api("PUT", `/api/entries/${uuid()}`, { date: "2020-01-01", title: `Met ${name}`, body: null, tags: [], newThings: [{ id: thing, kind: "person", name, data: {} }], links: [{ thingId: thing, role: "with", detail: { medium: "in_person" } }] });
}
const now = new Date();
const two = (v) => String(v).padStart(2, "0");
// Before four in the morning it is still the day before.
const [today, zone] = [`${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`, Intl.DateTimeFormat().resolvedOptions().timeZone];
await api("PUT", `/api/notes/${uuid()}`, { capturedAt: now.toISOString(), timezone: zone, text: "Coffee with Alex" });
await read(today, 1);
await page.goto(`${base}/day/${today}`, { waitUntil: "networkidle" });
say("today's question stands on today", await seen('Is "Alex" Alex Okafor?', true));
await page.goto(base, { waitUntil: "networkidle" });
await page.waitForTimeout(400);
say("and nowhere else before the day is over", !(await has("question for you")) && !(await has("questions for you")) && (await api("GET", "/api/questions")).json.questions.length === 0);

say("no errors on the page", errors.length === 0, errors.join(" | "));
await browser.close();
process.exit(failed ? 1 : 0);
