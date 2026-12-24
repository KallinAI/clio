// Birthdays: coming up on the start page, on the page of whose it is, what the lists say about them, and one that is changed. In a real browser.
//   node birthdays.mjs <base> <email> <stack log> <shots folder>
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
let shotAt = 0;
await page.setViewportSize({ width: 430, height: 1000 });
const shot = async (name) => { await page.waitForTimeout(150); await page.screenshot({ path: `${shots}/${950 + shotAt++}-${name}.png` }); };
let failed = 0;
const say = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !more ? "" : `: ${more}`}`); };
const visible = (text, exact = false) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const until = async (test, times = 80) => { for (let i = 0; i < times; i++) { if (await test()) return true; await page.waitForTimeout(100); } return false; };
const seen = (text, exact = false) => until(() => has(text, exact));
const link = (name, exact = true) => page.getByRole("link", { name, exact }).filter({ visible: true });
const button = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
const box = (name) => page.getByLabel(name, { exact: true }).filter({ visible: true });
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** A day so many days from today, on this computer's clock, in all the ways it is needed. */
const from = (days) => {
  const now = new Date();
  const it = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  const two = (n) => String(n).padStart(2, "0");
  return { year: it.getFullYear(), monthDay: `${two(it.getMonth() + 1)}-${two(it.getDate())}`, short: `${MONTHS[it.getMonth()]} ${it.getDate()}`, day: `${DAYS[it.getDay()]}, ${MONTHS[it.getMonth()]} ${it.getDate()}` };
};
async function known(name, data, aliases = []) {
  const id = crypto.randomUUID();
  const made = await api("PUT", `/api/entries/${crypto.randomUUID()}`, { date: "2026-11-01", title: `Lunch with ${name}`, newThings: [{ id, kind: "person", name }], links: [{ thingId: id, role: "with", detail: { medium: "in_person" } }] });
  if (made.status > 299) throw new Error(JSON.stringify(made));
  const changed = await api("PUT", `/api/things/${id}`, { name, aliases, tags: [], data });
  if (changed.status > 299) throw new Error(JSON.stringify(changed));
  return id;
}
async function list(name, lines, more = {}) {
  const id = crypto.randomUUID();
  await api("PUT", `/api/lists/${id}`, { name, ...more });
  for (const line of lines) { const put = await api("PUT", `/api/lists/${id}/items/${crypto.randomUUID()}`, { line }); if (put.status > 299) throw new Error(JSON.stringify(put)); }
  return id;
}

// ── Nobody has one yet ─────────────────────────────────────────────────────
await page.goto(base, { waitUntil: "networkidle" });
say("nothing is said to be coming up while there is nothing", !(await has("Coming up")));

const six = from(6);
await known("Henrietta", { birthday: `${six.year - 90}-${six.monthDay}` }, ["Hen"]);
await known("Tobias", { birthday: from(1).monthDay });
await known("Marisol", { birthday: from(0).monthDay });
const late = await known("Late", { birthday: from(20).monthDay });
await list("Presents", ["Blanket for Hen", "Kite for Tobias", "Henrietta's reading lamp", "Hens for the yard"]);
await list("For Marisol", ["Dark chocolate"]);

// ── The start page ─────────────────────────────────────────────────────────
await page.reload({ waitUntil: "networkidle" });
say("the start page says what is coming up", await seen("Coming up", true));
const rows = await page.getByRole("link", { name: /'s birthday (today|tomorrow|in \d+ days)\./ }).filter({ visible: true }).evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")));
say("the nearest first, and only within two weeks", JSON.stringify(rows) === JSON.stringify([`Marisol's birthday today. ${from(0).day}`, `Tobias's birthday tomorrow. ${from(1).day}`, `Henrietta's birthday in 6 days. Turns 90 · ${six.day}`]), JSON.stringify(rows));
say("a browser offers no reminder, since it gives none", !(await has("Remind me a week")) && !(await has("Birthdays and holidays", true)));
await shot("birthdays-start");

// ── The page of whose it is ────────────────────────────────────────────────
await link(/^Henrietta's birthday/, false).click();
say("it leads to her page, which says how old she turns, and when", await seen(`Birthday ${six.short}, ${six.year - 90} · turns 90 in 6 days`));
const named = await page.getByRole("link", { name: /Open the list/ }).filter({ visible: true }).evaluateAll((all) => all.map((one) => one.innerText.replace(/\n/g, " / ")));
say("and what is on the lists for her, by any of her names, and no hens", JSON.stringify([...named].sort()) === JSON.stringify(["Blanket for Hen / Presents", "Henrietta's reading lamp / Presents"]), JSON.stringify(named));
await shot("birthdays-person");
await link(/^Blanket for Hen/, false).click();
say("a line opens its list", await until(async () => new URL(page.url()).pathname.startsWith("/list/")) && await seen("Kite for Tobias"));
await page.goBack();

// ── Put right by hand ──────────────────────────────────────────────────────
await seen("turns 90 in 6 days");
await button("Change what is known about Henrietta").click();
await box("Birthday").fill(`${from(3).short}, ${from(3).year - 90}`);
await button("Save").click();
say("a birthday that is changed is right on her page", await seen("turns 90 in 3 days"));
await page.goBack();
say("and on the start page", await until(async () => (await link(/^Henrietta's birthday in 3 days\./, false).count()) === 1));

await link(/^Marisol's birthday/, false).click();
say("without a year there is no age", await seen(`Birthday ${from(0).short} · today`));
say("a list that is called after someone is there as a whole", await until(async () => (await link("For Marisol. The whole list. Open the list For Marisol").count()) === 1) && !(await has("Dark chocolate")));
await page.goBack();
await seen("Coming up", true);
await page.goto(`${base}/thing/${late}`, { waitUntil: "networkidle" });
say("one that is further off is on the page, and not at the start", await seen(`Birthday ${from(20).short} · in 20 days`));

// ── From a note ────────────────────────────────────────────────────────────
const two = (v) => String(v).padStart(2, "0");
const now = new Date();
const today = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
const gone = (text, exact = false) => until(async () => !(await has(text, exact)));
const add = async (words) => { await page.getByRole("textbox").filter({ visible: true }).first().fill(words); await button("Add to this day").click(); };
const wendell = await known("Wendell", {});
const bornOf = async (id) => (await api("GET", `/api/things/${id}`)).json.thing.data.birthday ?? null;

await page.goto(`${base}/day/${today}`, { waitUntil: "networkidle" });
await seen("What happened?", true);
await add("Wendell's birthday is March 14, 1950");
say("a birthday that a note says is put down, and the day says so", await seen("Birthdays from your notes", true) && await seen("Wendell: March 14, 1950", true) && (await bornOf(wendell)) === "1950-03-14");
const [entry] = (await api("GET", `/api/days/${today}`)).json.entries;
// This log has a tag "birthday" of its own, and that one does fit.
say("nobody was there because of that, and it is no party", entry.links.length === 0 && JSON.stringify(entry.tags) === '["birthday"]', JSON.stringify([entry.links.map(({ thing }) => thing.name), entry.tags]));
await shot("birthdays-put-down");
await link("Wendell").click();
say("the name leads to his page, where it stands", await seen("Birthday Mar 14, 1950"));
await page.goBack();
await seen("Birthdays from your notes", true);
await button("Take the birthday off Wendell's page").click();
say("and it can be taken off again", await gone("Birthdays from your notes", true) && (await bornOf(wendell)) === null);

await add("Bowling for Wendell's birthday");
say("where a note does not say when it is, you are asked", await seen("When is Wendell's birthday?") && await has(`That day, ${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][now.getMonth()]} ${now.getDate()}`));
await shot("birthdays-asks-when");
const answer = page.getByPlaceholder("Like March 14, or March 14, 1990").filter({ visible: true });
await answer.fill("some time in summer");
await answer.press("Enter");
say("what is no date is not taken for one", await seen("Write the date like March 14, or March 14, 1990."));
// The browser writes down that the server refused it.
errors.splice(0, errors.length, ...errors.filter((one) => !/status of 400/.test(one)));
await answer.fill("the 3rd of June");
await answer.press("Enter");
say("a date can be typed the way you would say it", await gone("When is Wendell's birthday?") && await seen("Wendell: June 3", true) && (await bornOf(wendell)) === "06-03");

await add("Wendell's birthday is June 5");
say("another day than the one there is asked about", await seen("Wendell's birthday is June 3 in your log. Is it June 5?"));
await shot("birthdays-differs");
await button("Wendell's birthday is June 3 in your log. Is it June 5? No, June 3").click();
say("and a no leaves it", await gone("Is it June 5?") && (await bornOf(wendell)) === "06-03");

await add("Quincy's birthday is July 1");
say("somebody new is asked about first", await seen("Quincy is not in your log yet. Add Quincy, with the birthday July 1?"));
await button("Quincy is not in your log yet. Add Quincy, with the birthday July 1? Add Quincy").click();
say("and then there with the birthday", await seen("Quincy: July 1", true));
await shot("birthdays-all-down");

say("no errors on the page", errors.length === 0, errors.join(" | "));
console.log(failed === 0 ? "all ok" : `${failed} failed`);
await browser.close();
process.exit(failed === 0 ? 0 : 1);
