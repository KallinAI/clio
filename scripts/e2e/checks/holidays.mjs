// Holidays that are coming, with what the log has of the last one. In a real browser whose clock is put to another day.
//   node holidays.mjs <base> <email> <stack log> <shots folder>
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
let shotAt = 0;
await page.setViewportSize({ width: 430, height: 1000 });
const shot = async (name) => { await page.waitForTimeout(150); await page.screenshot({ path: `${shots}/${970 + shotAt++}-${name}.png` }); };
let failed = 0;
const say = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !more ? "" : `: ${more}`}`); };
const visible = (text, exact = false) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const until = async (test, times = 80) => { for (let i = 0; i < times; i++) { if (await test()) return true; await page.waitForTimeout(100); } return false; };
const seen = (text, exact = false) => until(() => has(text, exact));
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
async function was(date, title, met = []) {
  const people = met.map((name) => ({ id: crypto.randomUUID(), kind: "person", name }));
  const made = await api("PUT", `/api/entries/${crypto.randomUUID()}`, { date, title, newThings: people, links: people.map(({ id }) => ({ thingId: id, role: "with", detail: { medium: "in_person" } })) });
  if (made.status > 299) throw new Error(JSON.stringify(made));
  return people.map(({ id }) => id);
}
const rows = () => page.getByRole("link", { name: /(?:birthday|Day|Easter|July|Halloween|Thanksgiving|Christmas|Eve) (?:today|tomorrow|in \d+ days)\./ }).filter({ visible: true }).evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")));
const at = async (day) => { await page.clock.setFixedTime(new Date(`${day}T10:00:00`)); await page.goto(base, { waitUntil: "networkidle" }); await seen("Recent", true); await page.waitForTimeout(300); };

await was("2025-11-27", "Raked the leaves");
const [nonna] = await was("2025-11-27", "Dinner at Nonna's", ["Nonna"]);
await was("2025-11-27", "Board games until late");
await was("2019-04-21", "Egg hunt in the yard");
await was("2026-01-01", "Pancakes at noon");
await api("PUT", `/api/things/${nonna}`, { name: "Nonna", aliases: [], tags: [], data: { birthday: "1937-11-20" } });

await at("2026-10-20");
say("a holiday the log has nothing of is not there, and one that is far off is not yet", (await rows()).length === 0 && !(await has("Coming up")), JSON.stringify(await rows()));

await at("2026-11-16");
const coming = await rows();
say("birthdays and holidays stand together, the nearest first", JSON.stringify(coming) === JSON.stringify(["Nonna's birthday in 4 days. Turns 89 · Fri, Nov 20", "Thanksgiving in 10 days. Thu, Nov 26. Last year: Dinner at Nonna's · Raked the leaves · 1 more"]), JSON.stringify(coming));
say("a browser offers no reminder", !(await has("Remind me a week")) && !(await has("Birthdays and holidays", true)));
await shot("holidays-start");
await page.getByRole("link", { name: /^Thanksgiving in 10 days/ }).filter({ visible: true }).click();
say("it leads to the last one", await until(async () => new URL(page.url()).pathname === "/day/2025-11-27") && await seen("Board games until late") && await seen("Dinner at Nonna's"));
await shot("holidays-last-one");

await at("2026-11-26");
say("on the day it says today", (await rows()).join() === "Thanksgiving today. Thu, Nov 26. Last year: Dinner at Nonna's · Raked the leaves · 1 more", JSON.stringify(await rows()));
await at("2026-11-27");
say("and the day after it is gone", (await rows()).length === 0, JSON.stringify(await rows()));

await at("2027-03-20");
say("the last one may be many years ago, on another date", (await rows()).join() === "Easter in 8 days. Sun, Mar 28. In 2019: Egg hunt in the yard", JSON.stringify(await rows()));
await at("2026-12-24");
say("New Year's Eve goes on into the next year", (await rows()).join() === "New Year's Eve in 7 days. Thu, Dec 31. Last year: Pancakes at noon", JSON.stringify(await rows()));
await page.getByRole("link", { name: /^New Year's Eve/ }).filter({ visible: true }).click();
say("and leads to the day that has something", await until(async () => new URL(page.url()).pathname === "/day/2026-01-01") && await seen("Pancakes at noon"));

say("no errors on the page", errors.length === 0, errors.join(" | "));
console.log(failed === 0 ? "all ok" : `${failed} failed`);
await browser.close();
process.exit(failed === 0 ? 0 : 1);
