// The assistant cannot fill notes in, because the key or the credit is not right: it says why, how many wait, and goes on by itself. In a real browser.
//   node held-up.mjs <base> <email> <stack log> <shots folder>
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
let shotAt = 0;
await page.setViewportSize({ width: 430, height: 1300 });
const shot = async (name) => { await page.waitForTimeout(150); await page.screenshot({ path: `${shots}/${590 + shotAt++}-${name}.png` }); };
let failed = 0;
const say = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !more ? "" : `: ${more}`}`); };
const visible = (text, exact = false) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const until = async (test, times = 80) => { for (let i = 0; i < times; i++) { if (await test()) return true; await page.waitForTimeout(100); } return false; };
const seen = (text, exact = false, times = 80) => until(() => has(text, exact), times);
const gone = (text, exact = false, times = 80) => until(async () => !(await has(text, exact)), times);
const button = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
const box = (label) => page.getByLabel(label, { exact: true }).filter({ visible: true });
const api = (path) => page.evaluate(async (path) => (await fetch(path, { credentials: "include" })).json(), path);
const write = async (words) => { await box("Journal entry").fill(words); await button("Save entry").click(); await until(async () => (await box("Journal entry").inputValue()) === ""); };
/** How the model answers from now on: 401 for a key that is turned down, 402 for no credit, 200 for as always. */
const model = (status) => fetch(`http://127.0.0.1:${Number(new URL(base).port) + 4}/__status/${status}`);

const KEY = "The key for the model was turned down. Put one that works into the settings on the server.";
const CREDIT = "The account that pays for the model has no credit left, or has reached its spending limit. Add credit or raise the limit there.";
const now = new Date();
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

// ── A key that is turned down ──────────────────────────────────────────────
await page.goto(base, { waitUntil: "networkidle" });
say("as long as all is well there is nothing about it", !(await has("waiting to be filled in")));
await model(401);
await write("Dinner at Joe's with Priya, short rib was great");
say("the start page says that a note waits", await seen("1 note is waiting to be filled in", true, 100));
say("why, and what to do about it", await has(KEY));
say("and that nothing is lost", await has("Once that works again, the rest goes by itself. Until then it is in your log the way you wrote it.") && await seen("Dinner at Joe's with Priya, short rib was great", true));
await shot("held-up-start");
await write("Watched Arrival");
say("it counts all that wait", await seen("2 notes are waiting to be filled in", true, 100) && await has("Until then they are in your log the way you wrote them."));

// ── On the day, and next to your lists ─────────────────────────────────────
await page.goto(`${base}/day/${today}`, { waitUntil: "networkidle" });
say("the day says so too", await seen("2 notes are waiting to be filled in", true) && await has(KEY));
say("and no entry pretends to be nearly done", await until(async () => (await visible("This cannot be filled in just now.", true).count()) === 2) && !(await has("Filling this in…")));
await shot("held-up-day");
await page.goto(`${base}/lists`, { waitUntil: "networkidle" });
await box("Put something on a list, or start a new one").fill("Add Dune to my watch list");
await button("Add it").click();
say("so does the box for your lists", await seen(`It cannot be read just now. ${KEY} Until then it is in your log for today.`, true, 100));
await shot("held-up-lists");

// ── An account without credit ──────────────────────────────────────────────
await model(402);
await page.goto(base, { waitUntil: "networkidle" });
await write("Went for a walk");
say("no credit is told apart from a wrong key", await seen(CREDIT, false, 120) && !(await has(KEY)) && await has("4 notes are waiting to be filled in", true));
await shot("held-up-credit");
say("nothing has been given up", (await api(`/api/days/${today}`)).notes.every(({ reading }) => reading === "waiting"));

// ── And it goes on ─────────────────────────────────────────────────────────
await model(200);
// Those that were turned down are tried again after a minute, which is a long time to look at a browser.
execFileSync("docker", ["exec", "-i", "lml-dev-db-1", "psql", "-U", "lml", "-d", process.env.DB_NAME, "-c", "update notes set read_next_at = now() where read_state = 'waiting'"]);
await write("Called Sam about the tent");
say("the card goes by itself when the model answers again", await gone("waiting to be filled in", false, 120));
say("and says no more about it", !(await has(KEY)) && !(await has(CREDIT)));
say("the notes that waited are filled in after that", await until(async () => (await api(`/api/days/${today}`)).notes.every(({ reading }) => reading !== "waiting"), 300));
const { entries } = await api(`/api/days/${today}`);
say("all of them, the first one too", entries.some(({ links }) => links.some(({ thing }) => thing.name === "Joe's Diner") && links.some(({ thing }) => thing.name === "Priya")), JSON.stringify(entries.map(({ title, links }) => [title, links.map(({ thing }) => thing.name)])));
await page.goto(`${base}/day/${today}`, { waitUntil: "networkidle" });
say("and the day is as if nothing had been", await seen("Filled in for you.") && !(await has("waiting to be filled in")) && !(await has("This cannot be filled in just now.")));
await shot("held-up-after");
const log = readFileSync(logFile, "utf8");
say("the server wrote the reason into its log, and none of your words", /key/i.test(log) && !/short rib was great|the tent/.test(log));
say("no errors on the page", errors.length === 0, errors.slice(0, 3).join(" | "));
console.log(failed === 0 ? "all ok" : `${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
