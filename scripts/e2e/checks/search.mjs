// Searching and looking through the log, in a real browser.
//   node search.mjs <base> <email> <stack log> <shots folder>
import { randomUUID } from "node:crypto";
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, context, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
const shot = (name, opts = {}) => page.screenshot({ path: `${shots}/${name}.png`, fullPage: true, ...opts });
let failed = 0;
const say = (what, ok) => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}`); };
const visible = (text, exact = true) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const button = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
const link = (name, exact = false) => page.getByRole("link", { name, exact }).filter({ visible: true });
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const now = new Date();
const two = (v) => String(v).padStart(2, "0");
const today = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
const daysAgo = (n) => { const d = new Date(now); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };

// A log with something in it: the sample records, plus a few more.
const things = (await api("GET", "/api/things")).json;
const id = (name) => things.find((t) => t.name === name)?.id;
if (!things.some((t) => t.name === "Ramen Bar")) {
  const [bar, ramen, movie] = [randomUUID(), randomUUID(), randomUUID()];
  const save = async (entry) => { const r = await api("PUT", `/api/entries/${randomUUID()}`, entry); if (r.status !== 201) throw new Error(JSON.stringify(r)); };
  await save({ date: `${now.getFullYear() - 3}${today.slice(4)}`, title: "Snowed in", body: "Made soup and played cards all afternoon.", tags: ["cozy"], links: [{ thingId: id("Home"), role: "at" }] });
  await save({ date: daysAgo(9), title: "Ramen with Sam", tags: ["cozy", "birthday"], newThings: [{ id: bar, kind: "place", name: "Ramen Bar" }, { id: ramen, kind: "dish", name: "Tonkotsu ramen", placeId: bar }], links: [{ thingId: bar, role: "at" }, { thingId: id("Sam Rivera"), role: "with", detail: { medium: "in_person" } }, { thingId: ramen, role: "ate", detail: { reaction: "liked" } }] });
  await save({ date: daysAgo(40), title: "Movie night", newThings: [{ id: movie, kind: "work", name: "Tampopo", data: { medium: "movie" } }], links: [{ thingId: movie, role: "watched", detail: { reaction: "loved" } }, { thingId: id("Sam Rivera"), role: "with", detail: { medium: "in_person" } }] });
  for (let i = 0; i < 33; i++) await save({ date: `2021-${two((i % 12) + 1)}-${two((i % 27) + 1)}`, title: `Morning walk ${i + 1}` });
  await api("PUT", `/api/days/${daysAgo(4)}/journal`, { text: "Long day at work. Thought about getting ramen on the way home but it was too cold." });
}

await page.goto(base, { waitUntil: "networkidle" });
await visible("On this day").waitFor();
say("the start page says what happened on this day, three years ago", (await has("3 years ago", true)) && (await has("Snowed in", true)));
say("it lists only the last few entries, and links by kind", (await has("Your whole log ›", true)) && (await link("People, 2", true).count()) === 1 && (await link("Places, 3", true).count()) === 1);
say("it no longer lists everyone and everything", !(await has("Medium Raw", true)));
await shot("120-start");

const from = Date.now();
await link("Search your log").click();
const box = page.getByRole("textbox", { name: "Search your log" }).filter({ visible: true }).last();
await box.waitFor();
say("the search box is ready to type in", await box.evaluate((el) => el === document.activeElement));
await page.keyboard.type("grandma");
await visible("Last seen in person May 2019").waitFor();
say(`"when did I last see Grandma" is answered in ${((Date.now() - from) / 1000).toFixed(1)} seconds, by typing her name`, Date.now() - from < 10_000);
say("the call this month is in the list, and is not the last time you saw her", await has("Called Grandma", true));
await shot("121-grandma");
say("the words are in the address", page.url().includes("q=grandma"));

await box.fill("joe");
await visible("Last had May 2019 · loved it").waitFor();
say("\"where and what did I eat\": Joe's Diner and its short rib, loved", (await link("Open Joe's Diner. Last there May 2019").count()) === 1 && (await link("Open Short rib. Last had May 2019 · loved it").count()) === 1);
await shot("122-joe");

await box.fill("ramen");
await visible("In your notes, not in an entry").waitFor();
say("a word only told about a day is found there, in bold", (await has("Thought about getting", false)) && (await page.locator("text=ramen").filter({ visible: true }).count()) > 1);
await shot("123-ramen");
await link("Open ").filter({ hasText: "what you told" }).first().click();
await page.waitForURL(/\/day\//);
say("and opens that day", page.url().includes(daysAgo(4)));
await page.goBack();
await visible("In your notes, not in an entry").waitFor();
say("going back finds the search as it was", (await page.getByRole("textbox", { name: "Search your log" }).filter({ visible: true }).last().inputValue()) === "ramen");

await button("Clear the search").click();
await visible("Morning walk 1", true).first().waitFor().catch(() => {});
await button("People").click();
await page.getByRole("link", { name: /^Open Sam Rivera\. / }).waitFor();
const order = await page.getByRole("link", { name: /^Open (Sam Rivera|Grandma Jo)\./ }).filter({ visible: true }).evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));
say(`people, the last seen first: ${order.join(" / ")}`, order[0]?.startsWith("Open Sam Rivera") && order[1]?.startsWith("Open Grandma Jo"));
say("the address follows", page.url().includes("kind=person") && !page.url().includes("q="));
await button("People").click();
await page.waitForTimeout(500);

await button("Dates and tags").click();
await button("2021").click();
await visible("December 2021").waitFor();
await shot("124-year", { fullPage: false });
const walks = () => page.getByText(/^Morning walk \d+$/).filter({ visible: true }).count();
const atFirst = await walks();
await button("Show more").click();
await page.waitForFunction(() => [...document.querySelectorAll("*")].filter((el) => el.children.length === 0 && /^Morning walk \d+$/.test(el.textContent ?? "")).length === 33).catch(() => {});
say(`a year, page by page: ${atFirst} and then all ${await walks()}`, atFirst === 30 && (await walks()) === 33 && !(await button("Show more").count()));
await button("Any day, not only 2021").click();
await button("Only the tag cozy", false).first().click();
await visible("Ramen with Sam", true).waitFor();
await page.waitForTimeout(500);
say("a tag shows only what has it", (await has("Snowed in", true)) && !(await has("Called Grandma", true)) && page.url().includes("tag=cozy"));
await shot("125-tag");

await page.reload({ waitUntil: "networkidle" });
await visible("Snowed in", true).waitFor();
say("reloading the page keeps what you had chosen", !(await has("Called Grandma", true)));
say("and offers a way to the start page", (await button("Start page").count()) === 1);

await page.getByRole("textbox", { name: "Search your log" }).filter({ visible: true }).last().fill("zebra");
await visible("Nothing found for “zebra”. Try it without the filters.").waitFor();
say("nothing found says so", true);

await page.goto(`${base}/thing/${id("Joe's Diner")}`, { waitUntil: "networkidle" });
await visible("Dishes here").waitFor();
say("Joe's page shows the short rib, and that you loved it", (await link("Open Short rib. Last had May 2019 · loved it").count()) === 1);
await shot("126-joes-page");
await link("Everything with the tag birthday").first().click();
await page.waitForURL(/\/tag\/birthday/);
await visible("Ramen with Sam", true).waitFor();
say("a tag on an entry opens everything with that tag", true);

await page.setViewportSize({ width: 412, height: 900 });
await page.goto(`${base}/log?q=ramen`, { waitUntil: "networkidle" });
await visible("In your notes, not in an entry").waitFor();
await shot("127-phone");
await page.emulateMedia({ colorScheme: "dark" });
await page.goto(base, { waitUntil: "networkidle" });
await visible("On this day").waitFor();
await shot("128-phone-dark");
say("nothing sticks out sideways on a narrow screen", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
say(`no errors in the browser${errors.length ? ": " + errors[0] : ""}`, errors.length === 0);
await browser.close();
console.log(failed ? `${failed} failed` : "all ok");
