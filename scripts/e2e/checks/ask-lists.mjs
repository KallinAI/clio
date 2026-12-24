// Asking about lists, in a real browser. The stand-in model only finds the names.
//   node ask-lists.mjs <base> <email> <stack log> <shots folder>
import { randomUUID } from "node:crypto";
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, context, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
const shot = (name, on = page) => on.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
let failed = 0;
const say = (what, ok) => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}`); };
const visible = (text, exact = true) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = true) => (await visible(text, exact).count()) > 0;
const button = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
const link = (name, exact = false) => page.getByRole("link", { name, exact }).filter({ visible: true });
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.json().catch(() => null);
}, { method, path, body });

const things = await api("GET", "/api/things");
const id = (name) => things.find((t) => t.name === name)?.id;
const sam = id("Sam Rivera");
const make = async (save, items) => {
  const list = await api("PUT", `/api/lists/${randomUUID()}`, save);
  for (const { name, kind, data = {}, ...more } of items) {
    const thing = { id: id(name) ?? randomUUID(), kind, name, data };
    await api("PUT", `/api/lists/${list.id}/items/${randomUUID()}`, { thingId: thing.id, newThings: id(name) ? [] : [thing], ...more });
  }
  return list.id;
};
await make({ name: "To watch", ticksOff: true, suggests: { kind: "work", medium: "movie" } }, [
  { name: "Slow Horses", kind: "work", data: { medium: "tv" } },
  { name: "Dune", kind: "work", data: { medium: "movie", year: 2021 }, suggestedBy: sam },
]);
await make({ name: "To read", ticksOff: true, suggests: { kind: "work", medium: "book" } }, [
  { name: "Piranesi", kind: "work", data: { medium: "book", creators: ["Susanna Clarke"] } },
  { name: "Babel", kind: "work", data: { medium: "book", creators: ["R. F. Kuang"], year: 2022 }, suggestedBy: sam, note: "Start after the holidays" },
]);
await make({ name: "Restaurants to try", ticksOff: true, suggests: { kind: "place", category: "restaurant" } }, [
  { name: "Uchi", kind: "place", data: { category: "restaurant", city: "Austin" } },
  { name: "Kasama", kind: "place", data: { category: "restaurant", city: "Chicago" } },
]);
await make({ name: "Favorite restaurants", ranked: true, suggests: { kind: "place", category: "restaurant" } }, [
  { name: "Lula Cafe", kind: "place", data: { category: "restaurant", city: "Chicago" } },
  { name: "Via 313", kind: "place", data: { category: "restaurant", city: "Austin" } },
  { name: "Joe's Diner", kind: "place" },
]);

await page.goto(`${base}/log`, { waitUntil: "networkidle" });
const box = page.getByRole("textbox", { name: "Search your log" }).filter({ visible: true }).last();
const ask = async (question, answer) => {
  await box.fill(question);
  await button(`Ask your log: ${question}`).click();
  await visible(answer).first().waitFor({ timeout: 8000 }).catch(() => {});
};

await ask("my reading list", "2 books");
say("\"my reading list\" can be asked, and says what is on it", (await has("2 books")) && (await has("On “To read”")) && (await link("Open Babel. ").count()) === 1 && (await link("Open Piranesi. ").count()) === 1);
say("how it was understood", await has("Looked on: “To read” · not done yet"));
await shot("180-reading-list");

await ask("What's on my reading list that Sam recommended?", "1 book");
say("only what Sam recommended", (await has("Suggested by Sam Rivera")) && (await link("Open Babel. ").count()) === 1 && (await link("Open Piranesi. ").count()) === 0);
say("with its note and who wrote it", (await has("Start after the holidays")) && (await has("R. F. Kuang", false)));
await shot("181-sam");

await ask("What did Sam recommend?", "2 things");
say("what Sam recommended, on any list", (await has("2 things")) && (await link("Open the list To read").count()) === 1 && (await link("Open the list To watch").count()) === 1);
await shot("182-any-list");

await ask("Which restaurants do I still want to try in Chicago?", "1 restaurant");
say("by city", (await has("1 restaurant")) && (await link("Open Kasama. ").count()) === 1 && (await link("Open Uchi. ").count()) === 0);
await ask("Which restaurants do I want to try in Paris?", "Nothing on “Restaurants to try” fits that");
say("none in Paris, and it says so", await has("Nothing on “Restaurants to try” fits that"));

await ask("What's my favorite restaurant?", "Lula Cafe");
say("the favorite", (await has("First on “Favorite restaurants”")) && (await link("Open Lula Cafe. Number 1").count()) === 1 && (await link("Open Via 313").count()) === 0);
await ask("What are my favorite restaurants?", "3 places");
await shot("183-favorites");
say("all of them, with their places", (await link("Open Via 313. Number 2").count()) === 1 && (await link("Open Joe's Diner. Number 3").count()) === 1);
await ask("What is my best restaurant in Austin?", "Via 313");
say("the best in Austin, with its place on the whole list", (await has("Highest on “Favorite restaurants”")) && (await has("Number 2 on the list")));

await ask("Is Dune on my watch list?", "Yes");
say("yes", (await has("Yes")) && (await has("Dune is on “To watch”. Sam Rivera suggested it.")));
await shot("184-yes");
await ask("Is Catan on my watch list?", "No");
say("no", (await has("No")) && (await has("“catan” is not on “To watch”.")));
await ask("When did I put Dune on my watch list?", "today");
say("when it got there", (await has("Dune, put on “To watch”")) && (await has("today")));
await ask("Who recommended Dune?", "Sam Rivera");
say("who recommended it", (await has("Suggested Dune")) && (await has("Sam Rivera")));
await ask("Which list is Kasama on?", "“Restaurants to try”");
say("which list it is on", (await has("“Restaurants to try”")) && (await has("Kasama")));

await ask("What's on my bucket list?", "You have no list called “bucket”");
say("a list there is none of", await has("You have no list called “bucket”"));
await shot("185-no-list");
await button("See your lists").click();
await page.waitForURL(/\/lists/);
say("and the way to the ones there are", true);
await page.goBack();

await ask("my reading list", "2 books");
await link("Open the list To read").click();
await page.waitForURL(/\/list\//);
await page.getByRole("checkbox", { name: "Tick off Babel" }).filter({ visible: true }).click();
await page.getByRole("checkbox", { name: "Put Babel back" }).filter({ visible: true }).waitFor();
await page.goBack();
await visible("1 book").first().waitFor({ timeout: 8000 }).catch(() => {});
say("ticking one off changes the answer", (await has("1 book")) && (await link("Open Babel. ").count()) === 0);
await ask("What have I ticked off my reading list?", "1 book");
say("and it is what was ticked off", (await has("Ticked off “To read”")) && (await link("Open Babel. ").count()) === 1);
await shot("186-ticked");

say(`no page errors${errors.length ? `: ${errors.join(" | ")}` : ""}`, errors.length === 0);
const phone = await context.newPage();
await phone.setViewportSize({ width: 390, height: 844 });
await phone.goto(`${base}/log?ask=${encodeURIComponent("What did Sam recommend?")}`, { waitUntil: "networkidle" });
await phone.getByText("2 things").waitFor();
await shot("187-phone", phone);
say("nothing sticks out on a phone", await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
console.log(failed === 0 ? "all ok" : `${failed} failed`);
await browser.close();
process.exit(failed === 0 ? 0 : 1);
