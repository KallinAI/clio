// The whole log as one file, in a real browser: downloaded, looked into, picked again to bring back what was deleted.
//   node export.mjs <base> <email> <stack log> <shots folder>
import { randomUUID, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, renameSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, context, page } = await open({ base, email, logFile });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
const shot = (name, on = page) => on.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
let failed = 0;
const say = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !more ? "" : `: ${more}`}`); };
const visible = (text, exact = false) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const until = async (test, times = 80) => { for (let i = 0; i < times; i++) { if (await test()) return true; await page.waitForTimeout(100); } return false; };
const seen = (text, exact = false) => until(() => has(text, exact));
const button = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
const link = (name, exact = false) => page.getByRole("link", { name, exact }).filter({ visible: true });
const text = () => page.evaluate(() => document.body.innerText);
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const isBytes = Array.isArray(body);
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": isBytes ? "application/octet-stream" : "application/json" }, body: isBytes ? new Uint8Array(body) : body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const put = async (path, body) => { const r = await api("PUT", path, body); if (r.status >= 300) throw new Error(`${path}: ${JSON.stringify(r)}`); return r.json; };

// A few things to take along, a quick note with a photo among them.
const [pat, cafe, entry, list, client, shotId, gift, gifts] = Array.from({ length: 8 }, () => randomUUID());
const picture = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]);
await put(`/api/notes/${client}`, { capturedAt: "2026-12-20T19:04:11.000-06:00", timezone: "America/Chicago", text: "Cake with Pat", attachments: [{ clientId: shotId, kind: "photo", mimeType: "image/jpeg", byteSize: picture.length, sha256: createHash("sha256").update(picture).digest("hex") }] });
await put(`/api/media/${shotId}`, [...picture]);
await put(`/api/entries/${entry}`, { date: "2026-12-20", title: "Cake with Pat", body: "The lemon one.", newThings: [{ id: pat, kind: "person", name: "Pat Lindqvist" }, { id: cafe, kind: "place", name: "Floriole", data: { category: "cafe" } }], links: [{ thingId: pat, role: "with", detail: { medium: "in_person" } }, { thingId: cafe, role: "at" }] });
await put(`/api/lists/${list}`, { name: "Cafes to go back to" });
await put(`/api/lists/${list}/items/${randomUUID()}`, { thingId: cafe, note: "Lemon cake" });
await put("/api/days/2026-12-20/journal", { text: "Cake with Pat, then home." });
// A gift that says everything in its details, a list that fills itself with it, and a tag with words of its own.
await put(`/api/entries/${gift}`, { date: "2025-12-25", tags: ["gift"], tagValues: [{ tag: "gift", detail: "What it is", words: "Teapot" }, { tag: "gift", detail: "From", words: "me" }, { tag: "gift", detail: "To", thingId: pat }] });
await put(`/api/lists/${gifts}`, { name: "All my gifts", tag: "gift" });
await put("/api/tags/trail", { about: "Hikes, and where they start", details: [{ id: randomUUID(), name: "Starts at", kind: "place" }] });

// ── The way there, and the download ────────────────────────────
await page.goto(base, { waitUntil: "networkidle" });
await link("Open import and export").click();
await page.waitForURL(/\/import/);
say("the page has both ways", (await seen("Take it with you", true)) && (await has("A Forget Me Not export, or a file like it", true)));
await shot("320-import-export");
const waiting = page.waitForEvent("download");
await button("Download everything").click();
const download = await waiting;
const today = await page.evaluate(() => new Date().toLocaleDateString("en-CA"));
say("the browser downloads one file, named after today", download.suggestedFilename() === `forget-me-not-${today}.zip`, download.suggestedFilename());
const folder = mkdtempSync(`${tmpdir()}/log-export-`);
const zip = `${folder}/${download.suggestedFilename()}`;
await download.saveAs(zip);
say("all of it arrived", (await download.failure()) === null && statSync(zip).size > 500);
say("the page stays and says what to do with it", (await seen("It is with your browser's downloads.")) && page.url().endsWith("/import"));
await shot("321-downloaded");

// ── What other programs make of it ─────────────────────────────
const unzip = (...args) => execFileSync("unzip", args, { encoding: "utf8" });
say("unzip finds nothing wrong", /No errors detected/.test(unzip("-t", zip)));
const names = unzip("-Z1", zip).trim().split("\n");
say("a note about it, the records and the photo are in it", names[0] === "READ ME.txt" && names[1] === "log.jsonl" && names.includes("files/2026-12-20 19.04.11.jpg"), names.join(", "));
const lines = unzip("-p", zip, "log.jsonl").trim().split("\n").map((line) => JSON.parse(line));
say("every line is a record", lines[0].type === "header" && lines.some((l) => l.id === entry && l.body === "The lemon one."));
say("tags are in it with what they are for", lines.some((l) => l.type === "tag" && l.name === "trail" && l.about === "Hikes, and where they start" && l.details[0].name === "Starts at"));
say("and the gift with who it was for", JSON.stringify(lines.find((l) => l.id === gift)?.tagDetails) === JSON.stringify([{ tag: "gift", detail: "What it is", words: "Teapot" }, { tag: "gift", detail: "From", words: "me" }, { tag: "gift", detail: "To", thing: pat }]), JSON.stringify(lines.find((l) => l.id === gift)));
console.log(unzip("-p", zip, "READ ME.txt").replace(/\r/g, ""));

// ── Bringing back what was deleted ─────────────────────────────
await api("DELETE", `/api/entries/${entry}`);
await api("DELETE", `/api/lists/${list}`);
// The tag goes, and its list with it. Another one gets a new name.
await api("DELETE", `/api/entries/${gift}`);
await api("DELETE", "/api/tags/gift");
await put("/api/tags/trail", { name: "walk" });
await put("/api/days/2026-12-20/journal", { text: "Cake with Pat, and then to the movies." });
const pick = async (file) => {
  const chooser = page.waitForEvent("filechooser");
  await button("Pick a file").click();
  await (await chooser).setFiles(file);
};
await pick(zip);
say("the zip file itself can be picked", await seen("What would come in", true), (await text()).slice(0, 900));
say("what is gone would come back", (await has("2 entries, from Dec 25, 2025 to Dec 20, 2026")) && (await has("1 tag", true)) && (await has("A list that fills itself with everything tagged #gift, “All my gifts”", true)) && (await has("1 on a new list, “Cafes to go back to”", true)), (await text()).slice(0, 900));
say("what changed since is said, and stays", (await has("Different in your log now", true)) && (await has("What you told: Cake with Pat, and then to the movies. → Cake with Pat, then home.", true)), (await text()).slice(0, 1600));
say("so is a tag that has another name by now", (await has("#trail", true)) && (await has("Name: walk → trail", true)), (await text()).slice(0, 2000));
say("the day goes by its date in words", (await visible("Dec 20, 2026", true).count()) > 0);
say("it says how the rest stays", await has("came in before, or you wrote them down yourself."));
await shot("322-look");
await button("Import").click();
say("it comes in", await seen("It's in", true));
await shot("323-in");
const back = (await api("GET", `/api/entries/${entry}`)).json;
say("under the same id, with who and where", back?.title === "Cake with Pat" && back.links.length === 2, JSON.stringify(back));
say("the import is listed by what it is", await has("A Forget Me Not export", true));
const values = ((await api("GET", `/api/entries/${gift}`)).json?.tagValues ?? []).map((v) => `${v.name}: ${v.thing?.name ?? v.words}`);
say("the gift is back with who it was for", values.join(", ") === "What it is: Teapot, From: me, To: Pat Lindqvist", values.join(", "));

// ── Packed again by hand, and files that are not it ────────────
await button("Import something else").click();
execFileSync("ditto", ["-x", "-k", zip, `${folder}/log`]);
execFileSync("ditto", ["-c", "-k", "--keepParent", `${folder}/log`, `${folder}/again.zip`]);
await pick(`${folder}/again.zip`);
say("packed again by the Mac it reads the same, and has nothing new", await seen("All of it is in your log already.", true), (await text()).slice(0, 900));
await shot("324-again");
await button("Pick another file").click();
await pick(`${folder}/log/log.jsonl`);
say("the records alone can be picked too", await seen("All of it is in your log already.", true));
await button("Pick another file").click();
writeFileSync(`${folder}/photo.txt`, "nothing");
execFileSync("ditto", ["-c", "-k", `${folder}/photo.txt`, `${folder}/other.zip`]);
await pick(`${folder}/other.zip`);
say("another zip file is refused in words", await seen("There is no log in this zip file. Pick one that you downloaded from Forget Me Not.", true));
renameSync(`${folder}/photo.txt`, `${folder}/broken.zip`);
await pick(`${folder}/broken.zip`);
await page.waitForTimeout(300);
say("and so is what is no zip file", await has("There is no log in this zip file. Pick one that you downloaded from Forget Me Not.", true));
await shot("325-refused");

// ── Undone, and on a small screen ──────────────────────────────
await page.getByRole("button", { name: /Undo the import of A Forget Me Not export/ }).filter({ visible: true }).first().click();
await button("Yes, undo it").click();
say("undoing takes out what it brought back", await seen("Taken out: 2 entries, 1 on lists and 1 tag."), (await text()).slice(-900));
say("and only that", (await api("GET", `/api/entries/${entry}`)).status === 404 && (await api("GET", `/api/things/${pat}`)).status === 200 && (await api("GET", "/api/tags/gift")).status === 404 && (await api("GET", "/api/tags/walk")).status === 200);
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${base}/import`, { waitUntil: "networkidle" });
await seen("Take it with you", true);
await shot("326-small");
say("nothing sticks out on a small screen", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

// ── Not logged in ──────────────────────────────────────────────
const stranger = await browser.newContext();
say("without a login there is no file", (await stranger.request.get(`${base}/api/export`)).status() === 401);
// The two 404s are the entry and the tag this check asks for itself, to see that they are gone.
say("no errors in the browser", errors.filter((e) => !/404/.test(e)).length === 0 && errors.length <= 2, errors.join(" | "));
console.log(failed === 0 ? "all ok" : `${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
