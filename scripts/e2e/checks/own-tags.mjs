// The page with all your tags: saying what one is for, another name, leaving one to you, and deleting. In a real browser.
//   node own-tags.mjs <base> <email> <stack log> <shots folder>
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
let shotAt = 0;
await page.setViewportSize({ width: 430, height: 1100 });
const shot = async (name) => { await page.waitForTimeout(150); await page.screenshot({ path: `${shots}/${600 + shotAt++}-${name}.png` }); };
let failed = 0;
const say = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !more ? "" : `: ${more}`}`); };
const visible = (text, exact = false) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const until = async (test, times = 80) => { for (let i = 0; i < times; i++) { if (await test()) return true; await page.waitForTimeout(100); } return false; };
const seen = (text, exact = false, times = 80) => until(() => has(text, exact), times);
const gone = (text, exact = false) => until(async () => !(await has(text, exact)));
const button = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
const link = (name, exact = true) => page.getByRole("link", { name, exact }).filter({ visible: true });
const box = (name) => page.getByLabel(name, { exact: true }).filter({ visible: true });
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const day = async (date) => (await api("GET", `/api/days/${date}`)).json;
const write = (date, time, text) => api("PUT", `/api/notes/${crypto.randomUUID()}`, { capturedAt: `${date}T${time}:00-06:00`, timezone: "America/Chicago", text });
const read = (date, count) => until(async () => { const { notes } = await day(date); return notes.length === count && notes.every(({ reading }) => reading === "done"); });
const tagsOf = async (date) => (await day(date)).entries.map(({ tags }) => tags.join(",")).join("|");
const path = () => decodeURIComponent(new URL(page.url()).pathname);

await write("2025-11-20", "12:40", "Got Dana a teapot for her birthday, the green one");
await read("2025-11-20", 1);

// ── The page, from the start page ──────────────────────────────────────────
await page.goto(base, { waitUntil: "networkidle" });
await seen("In your log", true);
await shot("tags-start-page");
await link("Your tags", false).click();
say("the start page leads to the tags", await seen("These go on what you write by themselves") && path() === "/tags");
say("the one in use is there, with what it is taken to be for", await seen("#gift", true) && await has("A present that was given, received, made or bought for someone."));
say("and the others there are from the start are named", await seen("There are also #work, #health"));
await shot("tags-page");

// ── One of your own ────────────────────────────────────────────────────────
await button("Make a tag").click();
await box("Name").fill("Gift");
say("one that is there already is not made twice", await seen("You have #gift already.") && await button("Make the tag").isDisabled());
await box("Name").fill("concert");
say("one that is there from the start comes with its details", await seen("This one comes with “Who played”, “Seats”."));
await box("Name").fill("one, two");
say("one at a time", await seen("One tag at a time, without a comma."));
await box("Name").fill("#garden");
await box("What it is for").fill("whatever grows on our balcony");
await shot("tags-new");
await button("Make the tag").click();
say("it has a page of its own", await until(() => path() === "/tag/garden") && await seen("#garden", true) && await has("Whatever grows on our balcony.") && await has("0 entries"));
await shot("tags-made");
await write("2025-11-21", "08:10", "First tomato on the balcony, tiny but red");
await write("2025-11-21", "19:10", "Watched the rain");
await read("2025-11-21", 2);
say("it goes on what it is for by itself, though the word is not there", (await tagsOf("2025-11-21")).split("|").sort().join("|") === "|garden", await tagsOf("2025-11-21"));
await page.reload({ waitUntil: "networkidle" });
say("and its page shows that", await seen("1 entry") && await has("First tomato on the balcony"));

// ── Another name, and other words for what it is for ───────────────────────
await button("Make a list that fills itself from the tag garden").click();
await box("Name").fill("Balcony");
await button("Make the list").click();
await seen("Fills itself from #garden");
await page.goBack();
await button("Change the tag garden").click();
await box("Name").fill("gift");
say("not the name of another", await seen("You have #gift already.") && await button("Save").isDisabled());
await box("Name").fill("Balcony garden");
await box("What it is for").fill("whatever grows on our balcony, and what we do for it");
await shot("tags-change");
await button("Save").click();
say("another name is there at once, in the address too", await seen("#Balcony garden", true) && await until(() => path() === "/tag/Balcony garden") && await has("and what we do for it."));
say("and nothing asked for the old one", errors.length === 0, errors.join(" | "));
say("on the entry as well", (await tagsOf("2025-11-21")).includes("Balcony garden"), await tagsOf("2025-11-21"));
say("and its list still fills itself", await link("Open the list Balcony").count() === 1);
await shot("tags-renamed");

// ── Left to you ────────────────────────────────────────────────────────────
await page.goto(`${base}/tags`, { waitUntil: "networkidle" });
await link("Open the tag gift", false).click();
await button("Change the tag gift").click();
await button("Only me").click();
await button("Save").click();
say("a tag can be left to you", await seen("Only you put it on."));
await write("2025-11-23", "12:40", "Got Theo a lamp for his birthday");
await read("2025-11-23", 1);
say("and it does not go on anything by itself any more", !(await tagsOf("2025-11-23")).includes("gift"), await tagsOf("2025-11-23"));
await page.goBack();
say("which the page with all of them says", await seen("Only you put it on.") && path() === "/tags");
await shot("tags-by-hand");

// ── Gone ───────────────────────────────────────────────────────────────────
await link("Open the tag Balcony garden", false).click();
await button("Change the tag Balcony garden").click();
await button("Delete the tag Balcony garden").click();
say("deleting says what comes with it", await seen("It comes off 1 entry, which stays in your log.") && await has("Your list “Balcony” goes too."));
await shot("tags-delete");
await button("Keep it").click();
say("and can be called off", await until(async () => (await button("Save").count()) === 1));
await button("Delete the tag Balcony garden").click();
await button("Yes, delete it").click();
say("it is gone, and you are back where you came from", await until(() => path() === "/tags") && await gone("#Balcony garden", true) && await has("#gift", true));
say("its list too, and the entry is still there", (await api("GET", "/api/lists")).json.every(({ name }) => name !== "Balcony") && (await day("2025-11-21")).entries.length === 2 && (await tagsOf("2025-11-21")) === "|");
await page.goto(`${base}/tag/gift`, { waitUntil: "networkidle" });
await button("Change the tag gift").click();
await button("The app, when something fits").click();
await button("Delete the tag gift").click();
say("one that is there from the start is said to come back", await seen("It comes off 1 entry, which stays in your log.") && await has("This tag is there from the start, and is used again when something fits. If you do not want that, keep it."));
await shot("tags-delete-known");
await button("Yes, delete it").click();
say("it goes too", await until(() => path() === "/tags" || path() === "/") && (await api("GET", "/api/tags")).json.every(({ name }) => name !== "gift"));
await page.goto(`${base}/tags`, { waitUntil: "networkidle" });
await shot("tags-none");
say("no errors on the page", errors.length === 0, errors.join(" | "));
await browser.close();
process.exit(failed ? 1 : 0);
