// The calendar in a real browser: connect, see the day's events, make an entry from one, add another to it, and take the calendar away.
//   node calendar.mjs <base> <email> <stack log> <shots folder>
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
const [base, email, logFile, shots] = process.argv.slice(2);
/** The stand-in calendar listens six ports above the server. */
const feeds = `http://127.0.0.1:${Number(new URL(base).port) + 6}`;
const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1500 }, timezoneId: Intl.DateTimeFormat().resolvedOptions().timeZone });
const page = await context.newPage();
page.setDefaultTimeout(12000);
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
const shot = (name, opts = {}) => page.screenshot({ path: `${shots}/${name}.png`, fullPage: true, ...opts });
let failed = 0;
const say = (what, ok) => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}`); };
const visible = (text, exact = true) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const button = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const now = new Date();
const two = (v) => String(v).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const today = iso(now);

await page.goto(base, { waitUntil: "networkidle" });
await page.getByPlaceholder("you@example.com").fill(email);
const codes = () => [...readFileSync(logFile, "utf8").matchAll(/login code is (\d{6})/g)].map((m) => m[1]);
const sentBefore = codes().length;
await page.getByText("Email me a code").click();
await page.getByPlaceholder("000000").waitFor();
for (let i = 0; i < 40 && codes().length === sentBefore; i++) await page.waitForTimeout(250);
await page.getByPlaceholder("000000").fill(codes().at(-1) ?? "");
await page.getByText("Log in", { exact: true }).click();
await page.getByText("Log out").waitFor();

// ---- Connecting
await page.goto(`${base}/connections`, { waitUntil: "networkidle" });
await visible("Calendar").waitFor();
await shot("100-connect");
const field = page.getByLabel("Secret address of your calendar");
await field.fill("https://192.168.1.1/calendar.ics");
await page.getByRole("button", { name: "Connect", exact: true }).last().click();
await visible("private network", false).waitFor();
say("an address inside the home network is refused", true);
await field.fill(`${feeds}/wrong.ics`);
await page.getByRole("button", { name: "Connect", exact: true }).last().click();
await visible("There is no calendar at that address", false).waitFor();
say("a wrong address says which one to copy", await has('Copy the one Google calls "Secret address in iCal format"'));
await field.fill(`${feeds}/private-stand-in/basic.ics`);
await page.getByRole("button", { name: "Connect", exact: true }).last().click();
// The sidebar always shows the account email. Wait for the calendar itself.
await button("Remove tester@example.test").waitFor();
say("the right one connects, and the address is off the page", !(await page.content()).includes("private-stand-in"));
await shot("101-connected");

// ---- The day
await page.goto(`${base}/day/${today}`, { waitUntil: "networkidle" });
await visible("Lunch with Sam").waitFor();
const order = await page.evaluate(() => {
  const wanted = ["Dana's birthday", "Morning swim", "Lunch with Sam", "Call Grandma", "Concert"];
  return [...document.querySelectorAll("div")].filter((d) => d.children.length === 0 && wanted.includes(d.textContent ?? "")).map((d) => d.textContent);
});
say(`events in the order of the day, all day first: ${order.join(" | ")}`, order.join("|") === "Dana's birthday|Morning swim|Lunch with Sam|Call Grandma|Concert");
say("times read as on the clock", (await has("All day", true)) && (await has("12:30 PM to 1:30 PM", true)));
say("what was called off is not there, and no link to a call", !(await has("Called off")) && !(await has("meet.example.test")));
await shot("102-day-events");

// ---- An entry from an event
await button("Make an entry from Lunch with Sam").click();
await visible("New entry").waitFor();
say("the card starts with the title, the place and the person", (await page.getByLabel("Title").inputValue()) === "Lunch with Sam" && (await has("at Joe's Diner", true)) && (await has("with Sam Rivera · in person", true)));
await button("Add to the entry").first().click();
const fromCalendar = async () => (await button("Take Dana's birthday out of the entry").count()) === 1;
say("another event can be added to it", await fromCalendar());
await shot("103-draft");
await button("Take Dana's birthday out of the entry").click();
await button("Save").click();
await visible("Used in: Lunch with Sam").waitFor();
say("once saved, the event says where it is used", true);
await button("Make an entry from Concert").click();
await visible("New entry").waitFor();
say("a place that is not in the log yet is offered as a new one", await has("at The Blue Door", false));
await shot("104-new-place");
await button("Cancel").click();
await button("Make an entry from Call Grandma").click();
await visible("New entry").waitFor();
await button("Save").click();
say("a call without a place asks how you were with her", await has("Say how you were with Grandma Jo"));
await button("Cancel").click();

// ---- Phone size
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(400);
await shot("105-phone");
await page.setViewportSize({ width: 1440, height: 1500 });

// ---- Taking it away
await page.goto(`${base}/connections`, { waitUntil: "networkidle" });
await button("Remove tester@example.test").click();
await shot("106-removing");
await button("Yes, remove").click();
await page.getByLabel("Secret address of your calendar").waitFor();
await page.goto(`${base}/day/${today}`, { waitUntil: "networkidle" });
say("after removing it the day is as before, and the entry stays", (await has("What happened", true)) && !(await has("Concert")) && (await has("Lunch with Sam")));
const entry = (await api("GET", `/api/days/${today}`)).json.entries[0];
say("the entry still knows the event it came from", entry.sources.events[0]?.title === "Lunch with Sam");
say(`no errors in the browser (${errors.length})`, errors.filter((e) => !/status of 400/.test(e)).length === 0);
if (errors.length) console.log(errors.slice(0, 6).join("\n"));
await browser.close();
process.exit(failed ? 1 : 0);
