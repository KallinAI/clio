// Everybody a note names: an author, somebody who only comes up, and which of two an "Alex" is. In a real browser.
//   node people.mjs <base> <email> <stack log> <shots folder>
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
let shotAt = 0;
await page.setViewportSize({ width: 430, height: 1100 });
const shot = async (name) => { await page.waitForTimeout(150); await page.screenshot({ path: `${shots}/${990 + shotAt++}-${name}.png` }); };
let failed = 0;
const say = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !more ? "" : `: ${more}`}`); };
const visible = (text, exact = false) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const until = async (test, times = 80) => { for (let i = 0; i < times; i++) { if (await test()) return true; await page.waitForTimeout(100); } return false; };
const seen = (text, exact = false) => until(() => has(text, exact));
const gone = (text, exact = false) => until(async () => !(await has(text, exact)));
const link = (name, exact = true) => page.getByRole("link", { name, exact }).filter({ visible: true });
const button = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
const box = (name) => page.getByLabel(name, { exact: true }).filter({ visible: true });
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const day = async (date) => (await api("GET", `/api/days/${date}`)).json;
const said = (entry) => (entry?.links ?? []).map(({ role, thing }) => `${role} ${thing.name}`).sort().join(", ");
const write = async (date, text) => {
  await api("PUT", `/api/notes/${crypto.randomUUID()}`, { capturedAt: `${date}T19:05:00-06:00`, timezone: "America/Chicago", text });
  await until(async () => (await day(date)).notes.every(({ reading }) => reading === "done"));
};
async function met(name, date) {
  const id = crypto.randomUUID();
  await api("PUT", `/api/entries/${crypto.randomUUID()}`, { date, title: `Lunch with ${name}`, newThings: [{ id, kind: "person", name }], links: [{ thingId: id, role: "with", detail: { medium: "in_person" } }] });
  return id;
}

// ── An author, and somebody with a first name only ─────────────────────────
const first = "2025-11-03";
await write(first, "Reading Kindred by Octavia Butler. Mirela lent me her copy");
await page.goto(`${base}/day/${first}`, { waitUntil: "networkidle" });
say("everybody a note names is on its entry", await seen("mentioned Octavia Butler") && await has("mentioned Mirela"), said((await day(first)).entries[0]));
const who = "Who is Mirela?";
say("a first name by itself is asked about on the day, and an author is not", await seen(who, true) && !(await has("Who is Octavia")) && await button(`${who} Just Mirela`).count() === 1 && await button(`${who} Leave out "Mirela" from now on`).count() === 1);
await shot("people-who");
const answer = page.getByPlaceholder("Their whole name, or who they are").filter({ visible: true });
await answer.fill("Mirela Sands, my old roommate");
await answer.press("Enter");
say("you can say who that is in your own words", await gone(who, true) && await seen("mentioned Mirela Sands"));
await shot("people-answered");

// ── Their pages ────────────────────────────────────────────────────────────
await link(/Mirela Sands/, false).first().click();
say("they have a page, with who they are to you", await seen("old roommate", true) && await has("Mirela Sands", true));
say("coming up is not being seen", await has("Last seen in person", true) && await has("Your log doesn't say when.", true) && await has("Mentioned Nov 3, 2025", true));
await shot("people-mentioned");
await page.goBack();
await link(/Octavia Butler/, false).first().click();
say("an author is someone famous, and nobody you should have seen", await seen("Someone famous", true) && await has("Mentioned Nov 3, 2025", true) && !(await has("Last seen in person", true)));
await shot("people-famous");
await button("Change what is known about Octavia Butler").click();
await button("Famous, and not someone you know").click();
await button("Save").click();
say("that can be put right", await seen("Person", true) && await seen("Last seen in person", true));
await button("Change what is known about Octavia Butler").click();
await button("Famous, and not someone you know").click();
await box("What they are known for").fill("Author");
await button("Save").click();
say("and back again", await seen("Someone famous", true) && await seen("Author", true));

// ── What you said once is not asked again ──────────────────────────────────
const second = "2025-11-05";
await write(second, "Lunch with Mirela");
await page.goto(`${base}/day/${second}`, { waitUntil: "networkidle" });
say("the next time a first name is enough", await seen("with Mirela Sands") && !(await has("Is \"Mirela\"")) && !(await has("Who is Mirela")), said((await day(second)).entries[0]));

// ── One of two ─────────────────────────────────────────────────────────────
await met("Alex Okafor", "2020-01-01");
await met("Alex Reyes", "2025-10-20");
const third = "2025-11-07";
await write(third, "Coffee with Alex");
await page.goto(`${base}/day/${third}`, { waitUntil: "networkidle" });
const which = 'Is "Alex" Alex Reyes?';
say("of two, the likelier one is on the entry, and you are asked", await seen("with Alex Reyes") && await seen(which, true));
await shot("people-which");
await button(`${which} Alex Okafor`).click();
say("the other one takes their place", await gone(which, true) && await seen("with Alex Okafor") && !(await has("with Alex Reyes")));

// ── All of them ────────────────────────────────────────────────────────────
await page.goto(`${base}/log?kind=person`, { waitUntil: "networkidle" });
await seen("Octavia Butler", true);
const rows = await page.getByRole("link", { name: /^Open / }).filter({ visible: true }).evaluateAll((all) => all.map((one) => one.getAttribute("aria-label").replace("Open ", "")));
// The sample has a Sam Rivera nobody met yet, who is still somebody you know.
say("whoever you saw comes first, and an author last", JSON.stringify(rows.filter((row) => /^(?:Alex|Mirela|Sam|Octavia) /.test(row))) === JSON.stringify(["Alex Okafor. Last seen in person Nov 7, 2025 · 2 times", "Mirela Sands. Last seen in person Nov 5, 2025", "Alex Reyes. Last seen in person Oct 20, 2025", "Sam Rivera. Nothing logged in person yet", "Octavia Butler. Mentioned Nov 3, 2025"]), JSON.stringify(rows));
await shot("people-all");

say("no errors on the page", errors.length === 0, errors.join(" | "));
await browser.close();
process.exit(failed ? 1 : 0);
