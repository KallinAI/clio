// Tags that come from what a note says: seen, pressed, and taken off for good. In a real browser.
//   node tags.mjs <base> <email> <stack log> <shots folder>
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
let shotAt = 0;
await page.setViewportSize({ width: 430, height: 1100 });
const shot = async (name) => { await page.waitForTimeout(150); await page.screenshot({ path: `${shots}/${550 + shotAt++}-${name}.png` }); };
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
const day = async (date) => (await api("GET", `/api/days/${date}`)).json;
const write = (date, time, text) => api("PUT", `/api/notes/${crypto.randomUUID()}`, { capturedAt: `${date}T${time}:00-06:00`, timezone: "America/Chicago", text });
const read = (date, count) => until(async () => { const { notes } = await day(date); return notes.length === count && notes.every(({ reading }) => reading === "done"); });

const date = "2025-11-20";
await write(date, "09:05", "Dentist at nine, no cavities");
await write(date, "12:40", "Got Dana a teapot for her birthday, the green one #tea");
await write(date, "18:10", "Nothing else, a quiet evening");
say("three notes are read", await read(date, 3));
await page.goto(`${base}/day/${date}`, { waitUntil: "networkidle" });
say("the present is tagged, with no # for it", await seen("#gift", true) && await seen("#tea", true));
say("and so is the dentist", await has("#health", true));
say("the quiet evening is not", (await day(date)).entries.find(({ title }) => title.startsWith("Nothing"))?.tags.length === 0);
await shot("tags-day");

// ── Off, and it stays off ──────────────────────────────────────────────────
await button("Take the tag health off").click();
say("a cross takes a tag off", await gone("#health", true));
const dentist = (await day(date)).entries.find(({ title }) => title.startsWith("Dentist"));
say("and nothing else", dentist?.title === "Dentist at nine, no cavities" && dentist.tags.length === 0, JSON.stringify(dentist));
const { notes } = await day(date);
await api("POST", `/api/notes/${notes.find(({ text }) => text.startsWith("Dentist")).id}/read`);
await read(date, 3);
await page.reload({ waitUntil: "networkidle" });
say("it stays off when the note is read again", await seen("#gift", true) && !(await has("#health", true)) && (await day(date)).entries.find(({ title }) => title.startsWith("Dentist"))?.tags.length === 0);
await shot("tags-off");

// ── Finding them again ─────────────────────────────────────────────────────
await write("2025-11-22", "10:00", "Gave Leo a kite, it lasted ten minutes");
await read("2025-11-22", 1);
await page.getByRole("link", { name: "Everything with the tag gift", exact: true }).filter({ visible: true }).click();
say("a tag opens everything that has it", await seen("Kite", true) && await has("To: Leo") && await has("Teapot", true) && !(await has("Dentist at nine")));
say("without crosses in the log", (await page.getByRole("button", { name: /^Take the tag/ }).filter({ visible: true }).count()) === 0);
await shot("tags-log");

// ── On an entry that is yours, tags are changed where you change the rest ──
const kite = (await day("2025-11-22")).entries[0];
await api("POST", `/api/entries/${kite.id}/right`);
await page.goto(`${base}/day/2025-11-22`, { waitUntil: "networkidle" });
say("one you said is right has the tag and no cross", await seen("#gift", true) && (await button("Take the tag gift off").count()) === 0);
await shot("tags-yours");

say("no errors on the page", errors.length === 0, errors.join(" | "));
await browser.close();
process.exit(failed ? 1 : 0);
