// A half-written entry survives leaving the day, and a lost answer from the server leaves nothing stuck or doubled.
//   node drafts.mjs <base> <email> <stack log> <shots folder>
import { readFileSync } from "node:fs";
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, context, page } = await open({ base, email, logFile, viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const shot = (name) => page.screenshot({ path: `${shots}/${name}.png` });
let failed = 0;
let since = Date.now();
const say = (what, ok) => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}`, process.env.TIMES ? `(${((Date.now() - since) / 1000).toFixed(1)} s)` : ""); since = Date.now(); };
const has = async (text) => (await page.getByText(text, { exact: false }).count()) > 0;
const button = (name) => page.getByRole("button", { name, exact: true });
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const note = (date, time, text) => api("PUT", `/api/notes/${crypto.randomUUID()}`, { capturedAt: `${date}T${time}.000-06:00`, timezone: "America/Chicago", text });
// The server gets the request and handles it; the page never hears back. (A browser quietly sends a
// request again when its connection is cut, so the cut has to be made on the page's side of the browser.)
const loseNextAnswer = () => page.route("**/api/entries/*", async (route) => { await route.fetch(); await route.abort("connectionreset"); }, { times: 1 });
/** The page looks again every half minute. Its clock is put forward, so nobody has to wait for that. */
const nextDayRead = async (date) => {
  const read = page.waitForResponse((r) => r.url().includes(`/api/days/${date}`) && r.request().method() === "GET", { timeout: 45000 });
  await page.clock.fastForward(31000);
  await read;
};
const home = async () => { await page.getByText("Days", { exact: true }).waitFor({ timeout: 15000 }); await page.waitForTimeout(500); };

await page.clock.install();
await page.goto(base, { waitUntil: "networkidle" });
await page.getByText("Log out").waitFor({ timeout: 15000 });

// ---- Leaving a day with an entry half written ----------------------------------------------
const day = "2026-12-15";
await note(day, "09:30:00", "Walked the long way to work");
await note("2026-12-19", "12:00:00", "Something on another day");
await page.reload({ waitUntil: "networkidle" });
await home();
const row = () => page.getByRole("link", { name: /^Tuesday, December 15, 2026\./ });
await row().click();
await page.getByText("Walked the long way to work").last().waitFor({ timeout: 15000 });
say("a day opened from the start page has the browser's back, so no extra Start page link", (await page.getByText("Start page", { exact: true }).filter({ visible: true }).count()) === 0);
await button("Write an entry by hand").click();
await page.getByLabel("Title").fill("Half-written thought");
await page.getByLabel("More about it").fill("Do not lose me.");
await button("Add: At a place").click();
await page.getByLabel("Where were you?").fill("joe");
await button("Choose Joe's Diner").click();
await page.goBack();
await home();
say("left the day with the back button", !(await page.getByLabel("Title").isVisible().catch(() => false)));
await page.getByRole("link", { name: /^Saturday, December 19, 2026\./ }).click();
await page.getByText("Saturday, December 19, 2026").last().waitFor({ timeout: 15000 });
await page.waitForTimeout(500);
say("another day does not show that half-written entry", (await page.getByLabel("Title").count()) === 0);
await page.goBack();
await home();
await row().click();
await page.getByLabel("Title").waitFor({ timeout: 15000 });
say("back on the day, the entry is there as it was left",
  (await page.getByLabel("Title").inputValue()) === "Half-written thought" &&
  (await page.getByLabel("More about it").inputValue()) === "Do not lose me." &&
  (await has("at Joe's Diner")));
await shot("30-draft-kept");
say("and nothing was saved meanwhile", (await api("GET", `/api/days/${day}`)).json.entries.length === 1);
await button("Save").click();
await button("Edit Half-written thought").waitFor({ timeout: 15000 });
await page.waitForTimeout(800);

// ---- The server saved, but its answer never came ------------------------------------------
const lost = "2026-12-14";
await page.goto(`${base}/day/${lost}`, { waitUntil: "networkidle" });
await button("Write an entry by hand").waitFor({ timeout: 15000 });
say("a day opened by its address offers a Start page link", (await page.getByText("Start page", { exact: true }).filter({ visible: true }).count()) === 1);
await button("Write an entry by hand").click();
await page.getByLabel("Title").fill("Lost reply");
await loseNextAnswer();
await button("Save").click();
await page.getByText("Could not reach the server.").waitFor({ timeout: 15000 });
say("a save whose answer was lost says it could not reach the server", true);
say("the server did save it", (await api("GET", `/api/days/${lost}`)).json.entries.length === 1);
await nextDayRead(lost);
await page.waitForTimeout(600);
say("when the page catches up, the entry is shown once, still open for editing",
  (await page.getByLabel("Title").count()) === 1 && (await button("Edit Lost reply").count()) === 0);
await shot("32-lost-save");
await button("Save").click();
await button("Edit Lost reply").waitFor({ timeout: 15000 });
say("saving again goes through and makes nothing twice", (await api("GET", `/api/days/${lost}`)).json.entries.length === 1);

await button("Edit Lost reply").click();
await button("Delete").click();
await loseNextAnswer();
await button("Yes, delete it").click();
await page.getByText("Could not reach the server.").waitFor({ timeout: 15000 });
say("the server did delete it", (await api("GET", `/api/days/${lost}`)).json.entries.length === 0);
await nextDayRead(lost);
await page.waitForTimeout(600);
say("the card stays on screen when the page catches up", (await page.getByLabel("Title").count()) === 1);
await shot("33-lost-delete");
await button("Yes, delete it").click();
await button("Write an entry by hand").waitFor({ timeout: 15000 });
say("deleting again counts as done, and the day is usable", (await page.getByLabel("Title").count()) === 0 && !(await has("No such entry")));

// ---- Closing the tab from another screen while an entry is half written ---------------------
const second = await context.newPage();
await second.goto(base, { waitUntil: "networkidle" });
await second.getByText("Days", { exact: true }).waitFor({ timeout: 15000 });
await second.getByRole("link", { name: /^Tuesday, December 15, 2026\./ }).click();
await second.getByRole("button", { name: "Write an entry by hand", exact: true }).click();
await second.getByLabel("Title").fill("Typed, then wandered off");
await second.goBack();
await second.getByText("Log out").last().waitFor({ timeout: 15000 });
await second.waitForTimeout(500);
let asked = false;
second.once("dialog", async (dialog) => { asked = dialog.type() === "beforeunload"; await dialog.dismiss(); });
await second.close({ runBeforeUnload: true });
await new Promise((resolve) => setTimeout(resolve, 1500));
say("closing the tab from the start page with an entry half written asks first", asked);
if (!second.isClosed()) await second.close();

// ---- Logging out takes half-written entries with it -----------------------------------------
await page.goto(base, { waitUntil: "networkidle" });
await home();
await row().click();
await button("Write an entry by hand").click();
await page.getByLabel("Title").fill("Private thought");
await page.goBack();
await home();
await page.getByText("Log out").click();
await page.getByPlaceholder("you@example.com").waitFor({ timeout: 15000 });
await page.getByPlaceholder("you@example.com").fill(email);
const codes = () => [...readFileSync(logFile, "utf8").matchAll(/login code is (\d{6})/g)].map((m) => m[1]);
const sentBefore = codes().length;
await page.getByText("Email me a code").click();
await page.getByPlaceholder("000000").waitFor({ timeout: 15000 });
for (let i = 0; i < 40 && codes().length === sentBefore; i++) await page.waitForTimeout(250);
await page.getByPlaceholder("000000").fill(codes().at(-1) ?? "");
await page.getByText("Log in", { exact: true }).click();
await page.getByText("Log out").waitFor({ timeout: 15000 });
await context.storageState({ path: `${shots}/../state.json` });
await home();
await row().click();
await button("Write an entry by hand").waitFor({ timeout: 15000 });
say("after logging out and in again, the half-written entry is gone", (await page.getByLabel("Title").count()) === 0);

console.log(errors.length ? `page errors:\n${errors.join("\n")}` : "no page errors");
say("nothing went wrong in the page", errors.length === 0);
await browser.close();
process.exit(failed ? 1 : 0);
