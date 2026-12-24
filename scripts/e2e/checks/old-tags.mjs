// Tags of old notes that are pasted, with their details: found, shown, put right, and in the log afterwards. In a real browser.
//   node old-tags.mjs <base> <email> <stack log> <shots folder>
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
let shotAt = 0;
await page.setViewportSize({ width: 900, height: 2000 });
const shot = async (name) => { await page.waitForTimeout(150); await page.screenshot({ path: `${shots}/${617 + shotAt++}-${name}.png` }); };
let failed = 0;
const say = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !more ? "" : `: ${more}`}`); };
const visible = (text, exact = false) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const until = async (test, times = 80) => { for (let i = 0; i < times; i++) { if (await test()) return true; await page.waitForTimeout(100); } return false; };
const seen = (text, exact = false, times = 80) => until(() => has(text, exact), times);
const gone = (text, exact = false) => until(async () => !(await has(text, exact)));
const button = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
const box = (label) => page.getByLabel(label, { exact: true }).filter({ visible: true });
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const uuid = () => crypto.randomUUID();
const pageText = () => page.evaluate(() => document.body.innerText.replace(/\s+/g, " "));
const state = async () => JSON.stringify([(await api("GET", "/api/things")).json.map(({ id, name }) => [id, name]).sort(), (await api("GET", "/api/entries?limit=200")).json.length, (await api("GET", "/api/tags")).json]);

// Somebody the log knows, who also goes by another name.
const susan = uuid();
await api("PUT", `/api/entries/${uuid()}`, { date: "2020-01-01", title: "Met Susan", body: null, tags: [], newThings: [{ id: susan, kind: "person", name: "Susan Park", data: {} }], links: [{ thingId: susan, role: "with", detail: { medium: "in_person" } }] });
const before = await state();

const NOTE = `Holidays 2018

12/24 - gave Tessa a blanket for Christmas. Dentist in the morning.
12/25 - gave Omar a kettle for Christmas
12/27 - long walk with Tessa`;

await page.goto(`${base}/import`, { waitUntil: "networkidle" });
say("the page says that notes get tags", await seen("which tags they get"));
await box("Your note").fill(NOTE);
await button("Read it").click();
await seen("Reading", false, 20);
say("no tags jump about while it reads", !(await has("Tags. Press one to leave it off everywhere.")));
say("then it shows them all", await seen("Tags. Press one to leave it off everywhere.", true, 150));
const chips = () => page.evaluate(() => [...document.querySelectorAll('[role="button"]')].map((one) => one.innerText).filter((text) => text.startsWith("#")));
say("each with how often it is there, the most frequent first", JSON.stringify(await chips()) === JSON.stringify(["#holidays 2018 ×3", "#gift ×2", "#holiday ×2", "#health"]), JSON.stringify(await chips()));
say("a present says what it is, who from and who for", await has("What it is: blanket · From: me · To: Tessa · Occasion: Christmas") && await has("What it is: kettle · From: me · To: Omar · Occasion: Christmas"), (await pageText()).slice(300, 1500));
say("somebody a present was for is among the names", await button("Correct Omar").count() === 1 && await visible("Tessa ×2", true).count() === 1);
await shot("old-tags-read");

// ── All at once ────────────────────────────────────────────────────────────
await button("#gift").click();
say("one is off everywhere with a press", await gone("What it is: blanket") && (await visible("#gift", true).count()) === 1);
say("and it goes to the end", (await chips()).at(-1) === "#gift", JSON.stringify(await chips()));
await shot("old-tags-off");
await button("#gift").click();
say("and back with another", await seen("What it is: blanket · From: me · To: Tessa · Occasion: Christmas") && (await chips()).includes("#gift ×2"));
await button("#holidays 2018").click();
await button("Correct Omar").click();
await box("Name of this person").fill("Susan Park");
await button("Change it everywhere").click();
say("a name put right is right on a present too", await seen("What it is: kettle · From: me · To: Susan Park · Occasion: Christmas"));

// ── One of them ────────────────────────────────────────────────────────────
await page.getByRole("button", { name: /^Change / }).filter({ visible: true }).first().click();
say("the form has the tags and their details", (await box("Tags, with commas between").inputValue()).startsWith("gift, h") && (await box("What it is, for gift").inputValue()) === "blanket" && (await box("To, for gift").inputValue()) === "Tessa", await box("Tags, with commas between").inputValue());
await box("What it is, for gift").fill("wool blanket, the green one");
await box("From, for gift").fill("Me, Susan Park");
await box("Occasion, for gift").fill("");
await box("Tags, with commas between").fill("gift, health, wrapped");
await shot("old-tags-editing");
await button("Done").click();
say("what is typed is there", await seen("What it is: wool blanket, the green one · From: me, Susan Park · To: Tessa") && await has("#wrapped", true), (await pageText()).slice(300, 1500));
await page.getByRole("button", { name: /^Change / }).filter({ visible: true }).last().click();
await box("Tags, with commas between").fill("car");
say("another tag brings its own details", await seen("What was done", true) && await box("Cost, for car").count() === 1);
await box("Cost, for car").fill("$64");
await box("Tags, with commas between").fill("walk");
say("and takes them along when it goes", await gone("What was done", true));
await button("Done").click();
say("only what belongs to a tag is shown", await seen("#walk", true) && !(await has("Cost")));
await shot("old-tags-changed");

// ── In the log ─────────────────────────────────────────────────────────────
say("it says what would come in", await seen("What would come in", true, 100));
// Susan is in the log already, and that is asked once.
const same = page.getByRole("button", { name: /is the same as Susan Park/ }).filter({ visible: true });
if (await same.count()) await same.first().click();
await page.waitForTimeout(400);
await shot("old-tags-look");
await button("Import").click();
say("goes in", await seen("It's in", true), (await pageText()).slice(-900));
const gifts = (await api("GET", "/api/tags/gift")).json;
const lines = gifts.items.map(({ date, values }) => `${date} ${values.map(({ name, thing, words }) => `${name}: ${thing ? `[${thing.name}]` : words}`).join(", ")}`);
say("the presents are in the log, and people are people", JSON.stringify(lines) === JSON.stringify(["2018-12-25 What it is: kettle, From: me, To: [Susan Park], Occasion: Christmas", "2018-12-24 What it is: wool blanket, the green one, From: me, From: [Susan Park], To: [Tessa]"]), JSON.stringify(lines));
const tags = (await api("GET", "/api/entries?limit=200")).json.filter(({ date }) => date.startsWith("2018-12")).map(({ tags }) => [...tags].sort().join(" ")).sort();
say("each entry has its tags, and none that was taken off", tags.some((one) => one === "gift health wrapped" || one === "gift wrapped") && tags.includes("walk") && !tags.some((one) => one.includes("holidays")), JSON.stringify(tags));
await page.goto(`${base}/tag/gift`, { waitUntil: "networkidle" });
say("the page of the tag has them", await seen("Kettle", true) && await has("Wool blanket, the green one", true));
await shot("old-tags-page");

// ── Out again ──────────────────────────────────────────────────────────────
await page.goto(`${base}/import`, { waitUntil: "networkidle" });
await page.getByRole("button", { name: /^Undo the import of Your notes/ }).filter({ visible: true }).first().click();
await button("Yes, undo it").click();
say("comes out again", await seen("Taken out:"));
say("and leaves nothing behind", (await state()) === before, `${before} | ${await state()}`);

await page.setViewportSize({ width: 390, height: 1500 });
await box("Your note").fill(NOTE);
await button("Read it").click();
await seen("Tags. Press one to leave it off everywhere.", true, 150);
await page.getByRole("button", { name: /^Change / }).filter({ visible: true }).first().click();
say("nothing sticks out on a narrow page", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
await shot("old-tags-narrow");
const real = errors.filter((e) => !/502|409|Bad Gateway|Conflict/.test(e));
say("no errors in the page", real.length === 0, real.slice(0, 3).join(" | "));
console.log(failed === 0 ? "all ok" : `${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
