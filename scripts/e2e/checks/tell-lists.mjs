// Lists by saying so: a new one, things on it, plain words, what is not clear, and the way back. In a real browser.
//   node tell-lists.mjs <base> <email> <stack log> <shots folder>
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
let shotAt = 0;
await page.setViewportSize({ width: 430, height: 1200 });
const shot = async (name) => { await page.waitForTimeout(150); await page.screenshot({ path: `${shots}/${560 + shotAt++}-${name}.png` }); };
let failed = 0;
const say = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !more ? "" : `: ${more}`}`); };
const visible = (text, exact = false) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const until = async (test, times = 80) => { for (let i = 0; i < times; i++) { if (await test()) return true; await page.waitForTimeout(100); } return false; };
const seen = (text, exact = false, times = 80) => until(() => has(text, exact), times);
const gone = (text, exact = false) => until(async () => !(await has(text, exact)));
const button = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
const link = (name, exact = false) => page.getByRole("link", { name, exact }).filter({ visible: true });
const box = (label) => page.getByLabel(label, { exact: true }).filter({ visible: true });
const tick = (name) => page.getByRole("checkbox", { name, exact: true }).filter({ visible: true });
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const two = (v) => String(v).padStart(2, "0");
const now = new Date();
const today = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
const day = async () => (await api("GET", `/api/days/${today}`)).json;
const lists = async () => (await api("GET", "/api/lists")).json;
const on = async (name) => { const its = (await lists()).find((list) => list.name === name); return its ? (await api("GET", `/api/lists/${its.id}`)).json : null; };
const names = (list) => (list?.items ?? []).map(({ thing }) => thing.name).join(", ");
const BOX = "Put something on a list, or start a new one";
const tell = async (words) => { await box(BOX).fill(words); await button("Tell Clio").click(); };
const UNDO = "Undo what Clio made of this, and change what I said";

// ── A new list, by saying so ───────────────────────────────────────────────
await page.goto(`${base}/lists`, { waitUntil: "networkidle" });
say("the lists have a box to talk to", await seen("Like “add Dune to my watch list”") && await button("Tell Clio").isDisabled());
await shot("tell-empty");
await box(BOX).fill("Start a list of ramen places to try: Kasama, Wasabi");
await page.reload({ waitUntil: "networkidle" });
say("what you typed is still there after closing the page", (await box(BOX).inputValue()) === "Start a list of ramen places to try: Kasama, Wasabi");
await button("Tell Clio").click();
say("it says that it is being read", await seen("Clio is reading it…", true, 30));
await shot("tell-reading");
say("the list is there, with both on it", await seen("You have a new list, Ramen places to try, with “Kasama” and “Wasabi” on it.", true));
say("among your lists too", await until(async () => (await link("Open the list Ramen places to try. 2 left", true).count()) === 1));
await shot("tell-made");
const ramen = await on("Ramen places to try");
say("a list to tick off, of restaurants", ramen?.ticksOff && !ramen.ranked && ramen.suggests?.kind === "place" && names(ramen) === "Kasama, Wasabi" && ramen.items.every(({ line }) => line === null), JSON.stringify(ramen?.suggests));
say("and nothing about it in the log", (await day()).entries.length === 0);

// ── Taking it back ─────────────────────────────────────────────────────────
await button(UNDO).click();
say("undo gives you your words back", await until(async () => (await box(BOX).inputValue()) === "Start a list of ramen places to try: Kasama, Wasabi"));
say("and takes the list away", await until(async () => (await lists()).length === 0) && (await day()).entries.length === 0 && await gone("You have a new list"));
say("who only was on it is gone too", !(await api("GET", "/api/things")).json.some(({ name }) => name === "Wasabi"));
await tell("Start a list of ramen places to try: Kasama, Wasabi");
await seen("You have a new list, Ramen places to try, with “Kasama” and “Wasabi” on it.", true);

// ── Plain words, on a list there is none of yet ────────────────────────────
await tell("Add milk and eggs to the shopping list");
say("plain words start a list", await seen("You have a new list, Shopping list, with “Milk” and “Eggs” on it.", true), JSON.stringify((await day()).notes.at(-1)?.usedIn));
await tell("Add coffee to the shopping list");
say("and more goes on it", await seen("“Coffee” is on Shopping list.", true));
say("and nobody had a coffee because of it", (await day()).entries.length === 0, JSON.stringify((await day()).entries.map(({ title }) => title)));
await shot("tell-more");
await link("Shopping list", true).last().click();
await visible("Milk", true).waitFor();
say("the newest on top, and nothing to open", (await link("Open Milk", false).count()) === 0 && names(await on("Shopping list")) === "Coffee, Milk, Eggs", names(await on("Shopping list")));
await shot("tell-shopping");
await tick("Tick off Milk").click();
say("it can be ticked off", await until(async () => (await on("Shopping list")).items.find(({ line }) => line === "Milk")?.done !== null));

// ── Plain words by hand ────────────────────────────────────────────────────
await button("Add something").click();
const picker = box("What goes on “Shopping list”?");
await picker.fill("Paper towels");
say("words can go on as they are", await seen("Just the words, for what your log has no use for.", true));
await shot("tell-by-hand");
await button("Add \"Paper towels\"", false).first().click();
say("and are on it", await seen("“Paper towels” is on the list.", true) && (await on("Shopping list")).items[0]?.line === "Paper towels");
await picker.fill("Dish soap");
await picker.press("Enter");
say("Enter is enough", await seen("“Dish soap” is on the list.", true) && (await picker.inputValue()) === "");
await button("Close").click();
await button("Change Dish soap on this list").click();
await box("What it says").fill("Dish soap, the lemon one");
await box("Note").fill("Only if it is on sale");
await shot("tell-change");
await button("Save what you wrote about Dish soap").click();
say("words on a list can be put right", await seen("Dish soap, the lemon one", true) && await seen("Only if it is on sale", true));

// ── What is not clear is asked ─────────────────────────────────────────────
await page.goto(`${base}/lists`, { waitUntil: "networkidle" });
await tell("We should make a list of hikes");
say("only wondering about a list is asked about", await seen("Make a list called \"Hikes\"?", true) && !(await lists()).some(({ name }) => name === "Hikes"));
await shot("tell-ask");
await button("Make a list called \"Hikes\"? Yes, make it").click();
say("a yes makes it", await seen("You have a new list, Hikes.", true) && (await lists()).some(({ name }) => name === "Hikes"));
await tell("Remember to get socks, they go on the camping list");
const which = await seen("on? ", false, 1) || await seen("Which list", false, 30);
console.log(`     (camping: ${which ? "asked" : await visible("You have a new list").first().innerText().catch(() => "nothing")})`);
await shot("tell-camping");

// ── One that fills itself from a tag ───────────────────────────────────────
await tell("Got Priya a kite for her birthday");
await seen("Nothing new went on a list.", false);
await tell("Make a list of all my gifts");
say("a list of what is in the log already fills itself", await seen("You have a new list, Gifts. Everything tagged #gift is on it.", true), (await visible("You have a new list").allInnerTexts()).join(" | "));
const gifts = await on("Gifts");
say("with what was tagged before", gifts?.tag === "gift" && gifts.tagged?.items.length === 1 && gifts.tagged.items[0].title.startsWith("Got Priya a kite"), JSON.stringify(gifts?.tagged?.items.map(({ title }) => title)));
await shot("tell-gifts");
await tell("Add a blanket for Mom to my gifts list");
say("and what goes on it is an entry of today", await seen("“A blanket for Mom” is on Gifts.", true) && await seen("What you wrote is in your log for today, too.", true) && (await on("Gifts")).tagged.items.length === 2, (await visible("Gifts").allInnerTexts()).join(" | "));
await shot("tell-blanket");
const blanket = (await day()).entries.find(({ title }) => title === "A blanket for Mom");
say("with its details, and nobody was seen because of it", blanket?.tags.join() === "gift" && blanket.links.length === 0 && blanket.tagValues.map(({ name, words }) => `${name}: ${words}`).join(", ") === "What it is: blanket, To: Mom", JSON.stringify(blanket?.tagValues));
await link("Gifts", true).last().click();
await visible("Blanket", true).waitFor();
say("the list has both", await has("Kite", true) && await has("Blanket", true));
await shot("tell-gifts-list");
await page.goto(`${base}/lists`, { waitUntil: "networkidle" });
await tell("Add a blanket for Leo to my gifts list");
await seen("“A blanket for Leo” is on Gifts.", true);
await button(UNDO).click();
say("undo takes it out of the log and off the list", await until(async () => !(await day()).entries.some(({ title }) => /blanket for Leo/.test(title))) && (await on("Gifts")).tagged.items.length === 2 && await until(async () => (await box(BOX).inputValue()) === "Add a blanket for Leo to my gifts list"));
await box(BOX).fill("");

// ── Something else altogether ──────────────────────────────────────────────
await tell("Lunch with Priya");
say("what is about your day is in the log, and it says so", await seen("Nothing new went on a list. What you wrote is in your log for today.", true) && (await day()).entries.some(({ title }) => title === "Lunch with Priya"));
await shot("tell-other");
await button(UNDO).click();
say("undo takes that out again", await until(async () => !(await day()).entries.some(({ title }) => title === "Lunch with Priya")) && await until(async () => (await box(BOX).inputValue()) === "Lunch with Priya"));
await tell("Dinner at Joe's with Priya, and put Babel on my reading list");
say("both in one breath goes both ways", await seen("What else you wrote is in your log for today.", true) && ((await has("“Babel” is on To read.", true)) || (await has("with “Babel” on it", false))), (await visible("Babel").allInnerTexts()).join(" | "));
await shot("tell-both");
const both = (await day()).entries.find(({ title }) => title.startsWith("Dinner at Joe's"));
say("and the entry is only about the dinner", both && both.links.map(({ role, thing }) => `${role} ${thing.name}`).sort().join(", ") === "at Joe's Diner, with Priya", JSON.stringify(both?.links.map(({ role, thing }) => `${role} ${thing.name}`)));

// ── The same on the day ────────────────────────────────────────────────────
await link("in your log for today", true).click();
await visible("Put on your lists").waitFor();
await shot("tell-day");
say("a list that fills itself is among them", await has("You have a new list, Gifts. Everything tagged #gift is on it.", true));
say("the day has what went on your lists, one line for each note", await has("You have a new list, Shopping list, with “Milk” and “Eggs” on it.", true) && await has("“Coffee” is on Shopping list.", true) && await has("You have a new list, Ramen places to try, with “Kasama” and “Wasabi” on it.", true));
await button("Take “Babel” off To read").click();
say("something can come off, and the entry stays", await until(async () => (await on("To read"))?.items.length === 0) && (await day()).entries.some(({ title, body }) => `${title} ${body}`.includes("Dinner at Joe's")) && await gone("“Babel” is on"));
await button("Take the new list Ramen places to try back and keep just my words").click();
say("a list that was not meant is an entry again", await until(async () => !(await lists()).some(({ name }) => name === "Ramen places to try")) && await seen("Start a list of ramen places to try: Kasama, Wasabi", true));
await page.getByRole("textbox").filter({ visible: true }).first().fill("Start a packing list for Austin: passport, charger, socks, tent and stove");
await button("Add to this day").click();
say("it can be said in any note", await seen("You have a new list, Packing for Austin, with 5 things on it.", true));
await shot("tell-day-packing");

// ── Deleting a list with words on it ───────────────────────────────────────
await link("Packing for Austin", true).click();
await button("Change this list").click();
await button("Delete").click();
say("deleting says what is gone with it", await seen("What is only words on it is gone.", false));
await shot("tell-delete");
await button("Yes, delete it").click();
await until(async () => !(await lists()).some(({ name }) => name === "Packing for Austin"));
await page.goto(`${base}/day/${today}`, { waitUntil: "networkidle" });
await visible("Put on your lists").waitFor();
const left = (await day()).notes.find(({ text }) => text.startsWith("Start a packing list"));
console.log(`     (the note of the deleted list: ${left.status}, ${JSON.stringify(left.usedIn)})`);
await shot("tell-day-after");

// ── Dark ───────────────────────────────────────────────────────────────────
await page.emulateMedia({ colorScheme: "dark" });
await page.goto(`${base}/lists`, { waitUntil: "networkidle" });
await tell("Add Dune to my watch list");
say("a list you had none of yet, from the starters", await seen("You have a new list, To watch, with “Dune” on it.", true) || await has("“Dune” is on To watch.", true), (await visible("Dune").allInnerTexts()).join(" | "));
await shot("tell-dark");

const noisy = errors.filter((e) => !/favicon|404|409/.test(e));
say("no errors in the page", noisy.length === 0, noisy.slice(0, 3).join(" | "));
await browser.close();
process.exit(failed ? 1 : 0);
