// Picking several entries in the log, in a real browser: by dates and one by one, a tag on all of them, taking it back, and sharing them.
//   node pick.mjs <base> <email> <stack log> <shots folder>
import { randomUUID } from "node:crypto";
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
const shot = (name, fullPage = false) => page.screenshot({ path: `${shots}/${name}.png`, fullPage });
let failed = 0;
const say = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !more ? "" : `: ${more}`}`); };
const visible = (text, exact = false) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const until = async (test, times = 100) => { for (let i = 0; i < times; i++) { if (await test()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
const seen = (text, exact = false) => until(() => has(text, exact));
const gone = (text, exact = false) => until(async () => !(await has(text, exact)));
const button = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
const link = (name, exact = true) => page.getByRole("link", { name, exact }).filter({ visible: true });
const box = (name) => page.getByRole("textbox", { name, exact: true }).filter({ visible: true }).last();
const line = (name) => page.getByRole("checkbox", { name }).filter({ visible: true });
const lines = () => page.getByRole("checkbox").filter({ visible: true }).count();
const isIn = async (name) => (await line(name).first().getAttribute("aria-checked")) === "true";
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const tagsOf = async (id) => (await api("GET", `/api/entries/${id}`)).json.tags;

// ── Some days up north in 2018, with others before and after, and many walks ──
await page.goto(`${base}/`, { waitUntil: "networkidle" });
const [cabin, dana] = [randomUUID(), randomUUID()];
const ids = {};
const save = async (name, its) => {
  ids[name] = randomUUID();
  const { status, json } = await api("PUT", `/api/entries/${ids[name]}`, { title: name, body: null, newThings: [], links: [], tags: [], noteIds: [], mediaIds: [], ...its });
  if (status !== 201) throw new Error(`${name}: ${status} ${JSON.stringify(json)}`);
};
await save("Drove up north", { date: "2018-11-03", newThings: [{ id: cabin, kind: "place", name: "The cabin", data: { city: "Duluth" } }, { id: dana, kind: "person", name: "Dana Lee", data: {}, allowSameName: true }], links: [{ thingId: cabin, role: "at" }, { thingId: dana, role: "with", detail: { medium: "in_person" } }] });
await save("Walked around the lake", { date: "2018-11-05", tags: ["outside"] });
await save("Fish fry", { date: "2018-11-09" });
await save("Learned to carve spoons", { date: "2018-11" });
await save("Dentist", { date: "2018-11-20" });
await save("Raked the leaves", { date: "2018-10-28", tags: ["outside"] });
await save("First snow", { date: "2018-12-02", tags: ["outside"] });
for (let i = 0; i < 37; i++) await save(`Evening walk ${i + 1}`, { date: `2020-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 27) + 1).padStart(2, "0")}` });
const count = async () => (await api("GET", "/api/log/all")).json.entries.length;
const everything = await count();

// ── Days, written the way people write them ──
await page.goto(`${base}/log`, { waitUntil: "networkidle" });
await button("Dates and tags").click();
await box("Some days").fill("sometime in fall");
await button("Show these days").click();
say("days that cannot be read say how to write them", (await seen("Write it like Nov 3 to 14, 2018, or Nov 2018, or just 2018.")) && !page.url().includes("from="));
await box("Some days").fill("Nov 3 to 14, 2018");
say("which goes away when you type on", await gone("Write it like"));
await page.keyboard.press("Enter");
say("days typed the way people write them narrow the log down", (await seen("November 3 to 14, 2018 ×", true)) && (await seen("Fish fry", true)) && (await gone("Dentist", true)) && (await has("Drove up north", true)));
say("what may have been on another day of the month is not among them", !(await has("Learned to carve spoons", true)));
say("the days are in the address", page.url().includes("from=2018-11-03") && page.url().includes("to=2018-11-14"), page.url());
say("these days can be shared as they are", (await link("Share these days").count()) === 1);
await shot("pick-days");
await page.reload({ waitUntil: "networkidle" });
say("and are still there after a reload", (await seen("November 3 to 14, 2018 ×", true)) && (await seen("Fish fry", true)) && !(await has("Dentist", true)));
await button("Dates and tags").click();
await button("2018").click();
say("a year is days too", (await seen("2018 ×", true)) && (await seen("Learned to carve spoons", true)) && (await gone("November 3 to 14, 2018 ×", true)) && page.url().includes("from=2018-01-01"));
await box("Some days").fill("Nov 2018");
await button("Show these days").click();
say("a whole month has what is known only by its month", (await seen("November 2018 ×", true)) && (await seen("Dentist", true)) && (await gone("First snow", true)) && (await has("Learned to carve spoons", true)));
await button("Hide dates and tags").click();

// ── Picking ──
await button("Pick several entries").click();
say("picking turns entries into lines to tick", (await until(async () => (await lines()) === 5)) && (await has("Tap what you want to pick.")), String(await lines()));
say("a line says when, who, where and which tags", (await line("Drove up north. Nov 3, 2018. The cabin, Dana Lee").count()) === 1 && (await line("Walked around the lake. Nov 5, 2018. #outside").count()) === 1);
say("with nothing picked there is only a way out", (await button("Stop picking").count()) === 1 && (await button("Pick none").count()) === 0);
await line(/^Fish fry/).click();
await line(/^Dentist/).click();
say("with something picked it can only be cleared, not lost by pressing Done", (await button("Stop picking").count()) === 0 && (await button("Pick none").count()) === 1);
say("each is ticked by itself", (await seen("2 picked", true)) && (await isIn(/^Fish fry/)) && !(await isIn(/^Drove up/)));
await button("Pick all 5 of November 2018").click();
say("a month is one tap", await seen("5 picked", true));
await line(/^Dentist/).click();
say("and one of them can be left out again", (await seen("4 picked", true)) && !(await isIn(/^Dentist/)));
await shot("pick-several");
await button("Any day, not only November 2018").click();
const search = page.getByRole("textbox", { name: "Search your log" }).filter({ visible: true }).last();
await search.fill("raked");
say("what is picked stays picked while you look for more", await seen("4 picked, 4 of them not shown here"));
await line(/^Raked the leaves/).click();
say("across searches", await seen("5 picked, 4 of them not shown here"));

// ── A tag on all of them ──
await button("Put a tag on them").click();
await box("Which tag?").waitFor();
say("the box for the tag is ready to type in, with your tags beside it", (await box("Which tag?").evaluate((el) => el === document.activeElement)) && (await until(async () => (await button("Put the tag outside on").count()) === 1)));
await box("Which tag?").fill("Duluth, 2018");
say("one at a time", await seen("One tag at a time, without a comma."));
await box("Which tag?").fill("#Duluth 2018");
await shot("pick-tag");
await page.keyboard.press("Enter");
say("one press puts it on all of them", await seen("#Duluth 2018 is on all 5 now.", true));
say("with those that did not show", (await Promise.all(["Drove up north", "Fish fry", "Learned to carve spoons", "Walked around the lake", "Raked the leaves"].map((name) => tagsOf(ids[name])))).every((tags) => tags.includes("Duluth 2018")) && !(await tagsOf(ids.Dentist)).includes("Duluth 2018"));
await shot("pick-tagged");
await button("Take the tag Duluth 2018 off again").click();
say("one tap takes it back, and they are picked again", (await seen("5 picked, 4 of them not shown here")) && (await tagsOf(ids["Raked the leaves"])).join() === "outside" && (await tagsOf(ids["Fish fry"])).length === 0);
await line(/^Raked the leaves/).click();
await button("Put a tag on them").click();
await box("Which tag?").fill("Duluth 2018");
await button("Put it on").click();
await seen("#Duluth 2018 is on all 4 now.", true);
await link("Open the tag Duluth 2018").click();
await page.waitForURL(/\/tag\/Duluth/);
say("and its page has them", (await seen("4 entries")) && (await has("Drove up north", true)) && (await has("Learned to carve spoons", true)) && !(await has("Raked the leaves", true)));
await shot("pick-tag-page");

// ── More for a tag, from its page ──
await link("Pick entries from your log for the tag Duluth 2018").click();
await page.waitForURL(/\/log\?for=/);
say("from the page of a tag, picking has begun", (await seen("Tap what you want to pick.")) && (await until(async () => (await lines()) > 5)));
const again = page.getByRole("textbox", { name: "Search your log" }).filter({ visible: true }).last();
await again.fill("lake");
await line(/^Walked around the lake/).waitFor();
await line(/^Walked around the lake/).click();
await again.fill("first snow");
await line(/^First snow/).waitFor();
await line(/^First snow/).click();
await shot("pick-for-tag");
await button("Put #Duluth 2018 on them").click();
say("one press is enough there, and it says who had it", await seen("#Duluth 2018 is on all 2 now. 1 had it already.", true));
await link("Open the tag Duluth 2018").click();
await page.waitForURL(/\/tag\/Duluth/);
say("which goes back to the tag, with one more", await seen("5 entries"));
await page.goBack();
say("and not to a second page of it", await until(() => /\/log/.test(page.url()) && !page.url().includes("for=")), page.url());

// ── All that fits, also what is not on the page yet ──
await page.goto(`${base}/log?q=evening`, { waitUntil: "networkidle" });
await button("Pick several entries").click();
await button("Pick all 37").waitFor();
say("the page has only the first of them", (await lines()) === 30);
await button("Pick all 37").click();
say("but all are picked", (await seen("37 picked", true)) && (await button("Pick none of these").count()) === 1);
await button("Put a tag on them").click();
await box("Which tag?").fill("walks");
await button("Put it on").click();
await seen("#walks is on all 37 now.", true);
say("and get the tag", (await api("GET", "/api/tags/walks")).json.entries === 37 && (await count()) === everything);
await button("Stop picking").click();
say("done, and the log is as it was", (await until(async () => (await lines()) === 0)) && (await gone("is on all 37 now")) && (await has("Evening walk 12", true)) && (await button("Pick several entries").count()) === 1);

// ── Or a page to share ──
await page.goto(`${base}/log?from=2018-11-03&to=2018-11-30`, { waitUntil: "networkidle" });
await button("Pick several entries").click();
await line(/^Drove up north/).click();
await line(/^Fish fry/).click();
await link("Make a page to share from what is picked").click();
say("what is picked can be shared as a page", (await seen("Anyone with the link can open it, without a login.")) && (await box("Title").inputValue()) === "November 3 to 9, 2018" && (await has("In your log: Fish fry")) && !(await has("In your log: Dentist")));
await page.goBack();
say("and is still picked when you come back", await seen("2 picked", true));
await button("Pick none").click();
say("until it is cleared", (await seen("Tap what you want to pick.")) && !(await isIn(/^Fish fry/)));
await line(/^Drove up north/).click();
await line(/^Fish fry/).click();

// ── On a phone, light and dark ──
await page.setViewportSize({ width: 380, height: 800 });
await shot("pick-phone");
await page.emulateMedia({ colorScheme: "dark" });
await button("Put a tag on them").click();
await seen("Which tag?");
await shot("pick-phone-dark");
say("nothing sticks out sideways on a narrow screen", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
await page.goto(`${base}/log?from=2018-11-40&to=whenever`, { waitUntil: "networkidle" });
say("an address with days that do not exist shows the log", (await seen("Evening walk 12", true)) || (await seen("Evening walk 36", true)));
say(`no errors in the browser${errors.length ? ": " + errors[0] : ""}`, errors.length === 0);
await browser.close();
console.log(failed ? `${failed} failed` : "all ok");
