// Questions about what a tag says more about. In a real browser.
//   node tag-questions.mjs <base> <email> <stack log> <shots folder>
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
let shotAt = 0;
await page.setViewportSize({ width: 430, height: 1100 });
const shot = async (name) => { await page.waitForTimeout(150); await page.screenshot({ path: `${shots}/${610 + shotAt++}-${name}.png`, fullPage: true }); };
let failed = 0;
const say = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !more ? "" : `: ${more}`}`); };
const visible = (text, exact = false) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const until = async (test, times = 80) => { for (let i = 0; i < times; i++) { if (await test()) return true; await page.waitForTimeout(100); } return false; };
const seen = (text, exact = false, times = 80) => until(() => has(text, exact), times);
const link = (name, exact = true) => page.getByRole("link", { name, exact }).filter({ visible: true });
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });

const things = (await api("GET", "/api/things")).json;
const ids = Object.fromEntries(things.map(({ name, id }) => [name, id]));
const save = (date, title, tag, said, newThings = []) =>
  api("PUT", `/api/entries/${crypto.randomUUID()}`, { date, title, tags: [tag], links: [], newThings, tagValues: Object.entries(said).map(([detail, name]) => ({ tag, detail, ...(ids[name] ? { thingId: ids[name] } : { words: name }) })) });
ids["Rosalind Vane"] = crypto.randomUUID();
const made = [
  await save("2024-12-25", "A garlic press from Rosalind", "gift", { "What it is": "garlic press", From: "Rosalind Vane", To: "me", Occasion: "Christmas" }, [{ id: ids["Rosalind Vane"], kind: "person", name: "Rosalind Vane", data: {} }]),
  await save("2025-12-14", "Knit Rosalind a scarf", "gift", { "What it is": "wool scarf", From: "me", To: "Rosalind Vane", Occasion: "Christmas" }),
  await save("2026-05-09", "A kettle for Rosalind", "gift", { "What it is": "kettle", From: "me", To: "Rosalind Vane", Occasion: "birthday" }),
  await save("2026-02-01", "Oil change on the way home", "car", { "What was done": "oil change", Cost: "$60" }),
  await save("2026-11-12", "Oil change again", "car", { "What was done": "oil change", Cost: "$64" }),
  await save("2026-06-05", "Dead Reckoners, so loud", "concert", { "Who played": "Dead Reckoners" }),
];
say("what to ask about is in the log", made.every(({ status }) => status === 201), JSON.stringify(made.map(({ status, json }) => [status, json?.error])));

const ask = async (question) => {
  await page.goto(`${base}/log?ask=${encodeURIComponent(question)}`, { waitUntil: "networkidle" });
  return until(async () => (await has("Looked for:")) || (await has("Looked at everything")) || (await has("Try again", true)));
};
const heading = async () => (await page.getByRole("heading").filter({ visible: true }).allInnerTexts()).join(" | ");

await ask("What did I give Rosalind?");
say("what you gave somebody", await has("Kettle and wool scarf", true) && await has("2 entries, the newest first", true), await heading());
say("and how that was understood", await has("Looked for: #gift · From: me · To: Rosalind Vane", true));
say("with a line for each", await has("Kettle", true) && await has("From: me · To: Rosalind Vane · Occasion: birthday", true) && await has("May 9, 2026", true));
await shot("asked-what");
await page.getByRole("button", { name: /^Open Wool scarf/ }).filter({ visible: true }).click();
say("a line opens its entry", await seen("Knit Rosalind a scarf", true));

await ask("What did I give Rosalind for her birthday?");
say("for an occasion", await has("Kettle", true) && !(await has("Wool scarf", true)) && await has("Occasion: birthday"), await heading());
await shot("asked-occasion");
await ask("Who gave me the garlic press?");
say("who it was from, with the whole entry under it", await has("Rosalind Vane", true) && await has("From", true) && await has("Garlic press, Dec 25, 2024", true) && await has("A garlic press from Rosalind", true), await heading());
await shot("asked-who");
await ask("How much was the last oil change?");
say("how much the last one was", await has("$64", true) && await has("Cost", true) && await has("only the last") && !(await has("Oil change on the way home")), await heading());
await shot("asked-cost");
await ask("How much was the oil change?");
say("or each of them", await has("$64 and $60", true), await heading());
await ask("When did I give Rosalind the scarf?");
say("when that was", await has("Sunday, December 14, 2025", true) && await has("Wool scarf", true), await heading());
await shot("asked-when");
await ask("What did I give Rosalind in 2025?");
say("in a year", await has("Wool scarf", true) && !(await has("Kettle", true)) && await has("Jan 1, 2025 to Dec 31, 2025"), await heading());
await ask("How many presents did I give Rosalind?");
say("how many", await has("2", true) && await has("Entries with the tag #gift", true), await heading());
await ask("Did I give Rosalind a kettle?");
say("whether", await has("Yes", true) && await has("Kettle, May 9, 2026", true), await heading());
await ask("Did I ever give Rosalind a lamp?");
say("a word that nothing says is named", await has("Nothing with #gift says “lamp”", true) && await has("These 2 entries fit the rest of the question.", true), await heading());
await shot("asked-unsaid");
await ask("Where did we sit at Dead Reckoners?");
say("so is a detail that is not filled in", await has("Your log doesn't say", true) && await has("Nothing is filled in for “Seats” there.", true) && await has("Dead Reckoners, so loud", true), await heading());
await shot("asked-where");

await link("All about #concert ›").click();
say("the way to all with the tag", await seen("1 entry · Details:"));

// ── Everything else is as it was ───────────────────────────────────────────
await ask("When did I last see Grandma?");
say("a question about somebody is answered from the whole log", await has("Last time", true) && !(await has("Looked for: #")), await heading());
await ask("What did Dana tell me about the car?");
say("so is one that only has a word of a tag in it", !(await has("Looked for: #")), await heading());

say("no errors on the page", errors.length === 0, errors.join(" | "));
await browser.close();
process.exit(failed ? 1 : 0);
