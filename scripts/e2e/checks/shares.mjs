// Sharing in a real browser: choosing what goes on a page, the page for somebody without a login, changing it, taking it down, and a restart.
//   node shares.mjs <base> <email> <stack log> <shots folder>
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, openSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { open } from "./session.mjs";
const REPO = new URL("../../..", import.meta.url).pathname.replace(/\/$/, "");
const sharp = createRequire(`${REPO}/apps/server/package.json`)("sharp");
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, context, page } = await open({ base, email, logFile });
await context.grantPermissions(["clipboard-read", "clipboard-write"]);
const errors = [];
const listen = (on, who) => { on.on("pageerror", (e) => errors.push(`${who}: ${e}`)); on.on("console", (m) => { if (m.type() === "error") errors.push(`${who}: ${m.text()}`); }); };
listen(page, "app");
const shot = (name, on = page) => on.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
let failed = 0;
const say = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !more ? "" : `: ${more}`}`); };
const visible = (text, exact = false) => page.getByText(text, { exact }).filter({ visible: true });
const has = async (text, exact = false) => (await visible(text, exact).count()) > 0;
const until = async (test, times = 100) => { for (let i = 0; i < times; i++) { if (await test()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
const seen = (text, exact = false) => until(() => has(text, exact));
const gone = (text, exact = false) => until(async () => !(await has(text, exact)));
const button = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
const link = (name, exact = true) => page.getByRole("link", { name, exact }).filter({ visible: true });
const box = (name) => page.getByLabel(name, { exact: true }).filter({ visible: true });
const isOn = async (name) => (await button(name).first().getAttribute("aria-pressed")) === "true";
const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}, { method, path, body });
const sql = (text) => execFileSync("docker", ["exec", "-i", "lml-dev-db-1", "psql", "-U", "lml", "-d", process.env.DB_NAME, "-At", "-c", text], { encoding: "utf8" }).trim();
const status = async (url) => (await fetch(url, { redirect: "manual" })).status;

// ── Something to share: a trip with a tag, a photo from the phone, and photos in Immich ──
await page.goto(`${base}/`, { waitUntil: "networkidle" });
say("the start page does not speak of shared pages before there are any", !(await has("Shared pages", true)));
await api("PUT", "/api/connections/immich", { key: "stand-in-key" });
const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; });
const inImmich = (await api("GET", `/api/days/${today}/photos`)).json.stops.flatMap(({ photos }) => photos);
const stills = inImmich.filter(({ kind }) => kind === "photo");
const [cabin, grill, dana, omar] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
const save = (its) => ({ title: null, body: null, newThings: [], links: [], tags: ["lake trip"], noteIds: [], mediaIds: [], ...its });
const ids = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
const made = [];
made.push(await api("PUT", `/api/entries/${ids[0]}`, save({
  date: "2018-11-03", title: "Drove up with Dana",
  newThings: [{ id: cabin, kind: "place", name: "Dana's cabin", data: { city: "Duluth" } }, { id: dana, kind: "person", name: "Dana Lee", data: {}, allowSameName: true }, { id: omar, kind: "person", name: "Omar Haddad", data: {}, allowSameName: true }],
  links: [{ thingId: cabin, role: "at" }, { thingId: dana, role: "with", detail: { medium: "in_person" } }, { thingId: omar, role: "with", detail: { medium: "in_person" } }],
  photos: inImmich,
})));
made.push(await api("PUT", `/api/entries/${ids[1]}`, save({ date: "2018-11-05", title: "Fish fry", body: "Best walleye <b>ever</b>. Omar had two.", newThings: [{ id: grill, kind: "place", name: "Lakeside Grill", data: { category: "restaurant", city: "Duluth" } }], links: [{ thingId: grill, role: "at" }] })));
made.push(await api("PUT", `/api/entries/${ids[2]}`, save({ date: "2018-11-06", title: "Lost the car key in the lake" })));
// The one with a photo from the phone, with where it was taken written into it.
const jpeg = await sharp({ create: { width: 1600, height: 1200, channels: 3, background: "#884422" } }).withExif({ IFD0: { Make: "Secret phone" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "46/1 47/1 1212/100" } }).jpeg().toBuffer();
const [note, file] = [randomUUID(), randomUUID()];
const uploaded = await api("PUT", `/api/notes/${note}`, { capturedAt: "2018-11-04T20:00:00.000-06:00", timezone: "America/Chicago", text: "Campfire", attachments: [{ clientId: file, kind: "photo", mimeType: "image/jpeg", byteSize: jpeg.length, sha256: createHash("sha256").update(jpeg).digest("hex") }] });
await page.evaluate(async ({ file, bytes }) => { await fetch(`/api/media/${file}`, { method: "PUT", credentials: "include", headers: { "content-type": "application/octet-stream" }, body: Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0)) }); }, { file, bytes: jpeg.toString("base64") });
await until(async () => (await api("GET", "/api/days/2018-11-04")).json.notes.every(({ readState }) => readState !== "waiting"));
const campfire = (await api("GET", "/api/days/2018-11-04")).json.entries[0];
made.push(await api("PUT", `/api/entries/${campfire.id}`, save({ date: "2018-11-04", title: "Campfire", noteIds: [uploaded.json.note.id] })));
say("there is a trip to share", made.every(({ status }) => status < 300) && stills.length > 0, JSON.stringify(made.map(({ status, json }) => [status, json?.error])));

// ── From its tag ──
await page.goto(`${base}/tag/${encodeURIComponent("lake trip")}`, { waitUntil: "networkidle" });
await link("Make a page to share from the tag lake trip").click();
say("a tag leads to a page made of it", await seen("Anyone with the link can open it, without a login.") && (await box("Title").inputValue()) === "Lake trip");
say("with every entry on it, by date", (await Promise.all(["Drove up with Dana", "Campfire", "Fish fry", "Lost the car key in the lake"].map((t) => seen(`In your log: ${t}`)))).every(Boolean));
say("it says where it was, and names nobody by itself", (await isOn("Where it was")) && !(await isOn("Who was there")) && (await has("It names nobody you have in your log.")) && (await has("Of a place that is somebody’s, it says only the town.")) && (await has("Duluth", true)));
say("none of your words are on it yet", (await box("What it says about “Fish fry”").inputValue()) === "" && (await has("Your own words are not on it until you put them there.")));
say("what would leave nothing on the page says so", (await visible("There is nothing of this one on the page yet.").count()) === 1);
const photosOf = (at) => page.getByRole("checkbox", { name: new RegExp(`^Photo ${at} of`) }).filter({ visible: true });
say("its photos can be picked, and clips are not among them", (await page.getByRole("checkbox").filter({ visible: true }).count()) === stills.length + 1, String(await page.getByRole("checkbox").count()));
await shot("share-choose");

await button("Who was there").click();
say("with who was there it says whom it names", await seen("It names Dana Lee and Omar Haddad.") && (await has("Dana's cabin, Duluth · With Dana Lee and Omar Haddad")));
await button("Who was there").click();
await button("Use my words for all").click();
say("all of your words can be put on it at once", await until(async () => (await box("What it says about “Fish fry”").inputValue()) === "Best walleye <b>ever</b>. Omar had two.") && (await box("What it says about “Campfire”").inputValue()) === "Campfire");
say("and it says whom they name", (await has("That names Omar.")) && (await has("That names Dana.")) && (await has("It names Dana and Omar.")));
await box("What it says about “Drove up with Dana”").fill("Six hours in the car, and then this.");
await box("What it says about “Fish fry”").fill("Best walleye <b>ever</b>.");
say("until you write it another way", await seen("It names nobody you have in your log."));
await button("Leave out “Lost the car key in the lake”").click();
say("an entry can be left out", await gone("In your log: Lost the car key in the lake") && (await has("On it: 3 entries")));
await button("Put “Lost the car key in the lake” on the page").click();
say("and comes back with what it said", await until(async () => (await box("What it says about “Lost the car key in the lake”").inputValue().catch(() => "")) === "Lost the car key in the lake"));
await button("Leave out “Lost the car key in the lake”").click();
await photosOf(1).first().click();
say("a photo can be left out", (await photosOf(1).first().getAttribute("aria-checked")) === "false" && (await seen(`${stills.length - 1} of ${stills.length} photos on the page.`)));
await box("A few words at the top, if you like").fill("Five days, two of them dry.");
await shot("share-chosen");

// ── How it looks, and leaving in between ──
await button("See how it looks").click();
say("how it looks can be seen first", await seen("This is all that will be on it.") && (await has("November 3 to 5, 2018")) && (await has("Saturday, November 3")) && (await has("Best walleye <b>ever</b>.")) && !(await has("Lost the car key")) && !(await has("In your log:")));
const shownPhotos = () => page.evaluate(() => [...document.querySelectorAll('[aria-label="Photo. Tap to see it larger."] img')].filter((img) => img.getBoundingClientRect().width > 0).map((img) => [img.naturalWidth, Math.round(img.getBoundingClientRect().width)]));
say("with its photos", await until(async () => { const its = await shownPhotos(); return its.length >= stills.length && its.every(([width]) => width > 100); }), JSON.stringify(await shownPhotos()));
await page.waitForTimeout(300);
await shot("share-preview");
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(300);
await shot("share-preview-phone");
await button("Back to choosing").click();
await page.waitForTimeout(300);
await shot("share-chosen-phone");
await page.mouse.move(200, 400);
await page.mouse.wheel(0, 20_000);
await page.waitForTimeout(400);
await page.screenshot({ path: `${shots}/share-chosen-phone-end.png` });
await button("See how it looks").click();
await page.setViewportSize({ width: 1280, height: 1000 });
await seen("This is all that will be on it.");
await page.getByRole("img", { name: /^Photo/ }).or(page.getByLabel("Photo. Tap to see it larger.")).first().click();
say("with a photo as large as the screen", await until(async () => (await button("Close photo").count()) === 1));
await button("Close photo").click();
await button("Back to choosing").click();
await page.goBack();
await seen("Share as a page ›");
await link("Make a page to share from the tag lake trip").click();
say("leaving it does not lose what you chose", await seen("On it: 3 entries") && (await box("A few words at the top, if you like").inputValue()) === "Five days, two of them dry.");

// ── Sharing it ──
await button("Share it").click();
await seen("until you take it down");
await until(async () => (await page.getByText(/^http:\/\/127\.0\.0\.1:\d+\/[a-z2-9]{26}\/$/).count()) === 1);
const url = await page.getByText(/^http:\/\/127\.0\.0\.1:\d+\/[a-z2-9]{26}\/$/).first().innerText();
say("it is up, and says so", (await has(`3 entries, ${plural(stills.length, "photo")}. Up since`)) && /\/[a-z2-9]{26}\/$/.test(url), url);
await shot("share-up");
await button("Copy the link").click();
say("its link can be copied", await seen("Copied", true) && (await page.evaluate(() => navigator.clipboard.readText())) === url);
function plural(n, one) { return `${n} ${n === 1 ? one : `${one}s`}`; }

// ── Somebody without a login ──
const guest = await browser.newContext({ viewport: { width: 390, height: 844 } });
const theirs = await guest.newPage();
listen(theirs, "page");
const asked = [];
theirs.on("request", (r) => asked.push(r.url()));
await theirs.goto(url, { waitUntil: "networkidle" });
const words = await theirs.locator("main").innerText();
say("somebody without a login reads it", /^Lake trip/.test(words) && words.includes("Five days, two of them dry.") && words.includes("Six hours in the car, and then this.") && words.includes("Best walleye <b>ever</b>.") && words.includes("Lakeside Grill, Duluth"), words);
const source = await theirs.content();
say("and nothing that was not put there is in it", !/Dana|Omar|cabin|key in the lake|Campfire\. |Secret|example\.test/.test(source) && !/<script/.test(source));
say("its title says nothing about it", (await theirs.title()) === "Something was shared with you");
await theirs.evaluate(() => { for (const img of document.images) img.loading = "eager"; });
await theirs.waitForLoadState("networkidle");
const drawn = await theirs.evaluate(() => [...document.querySelectorAll(".photos img")].map((img) => [img.complete, img.naturalWidth, Math.round(img.getBoundingClientRect().width)]));
say("all photos are there", drawn.length === stills.length && drawn.every(([ready, width, shown]) => ready && width > 100 && shown > 50), JSON.stringify(drawn));
say("it asks for nothing but its own files", asked.every((one) => one.startsWith(url) || one.startsWith("data:")), asked.filter((one) => !one.startsWith(url)).join(" "));
await shot("shared-phone", theirs);
await theirs.locator(".photos a").first().click();
say("a photo opens as large as the screen", await theirs.locator("#photo-1").isVisible() && (await theirs.locator("#photo-1 img").evaluate((img) => img.getBoundingClientRect().height)) > 800);
await theirs.locator("#photo-1 .next").click();
say("and leads to the next one", (await theirs.locator("#photo-2").isVisible()) && !(await theirs.locator("#photo-1").isVisible()));
await theirs.locator("#photo-2 .close").click();
say("and back", !(await theirs.locator("#photo-2").isVisible()) && (await theirs.locator("h1").isVisible()));
const head = await fetch(url);
say("it is not to be kept, listed or put into another page", head.headers.get("cache-control") === "private, no-cache" && /noindex/.test(head.headers.get("x-robots-tag") ?? "") && /frame-ancestors 'none'/.test(head.headers.get("content-security-policy") ?? "") && head.headers.get("server") === null);
const pictures = await Promise.all([1, 2, 3].slice(0, stills.length).flatMap((n) => [`${n}.jpg`, `${n}-large.jpg`]).map(async (name) => sharp(Buffer.from(await (await fetch(url + name)).arrayBuffer())).metadata()));
say("no photo says where it was taken, or with what", pictures.every(({ exif, xmp, iptc, icc }) => !exif && !xmp && !iptc && !icc));
say("nobody can list what is there", (await status(new URL("/", url).href)) === 404);

// ── In the app it is where it belongs ──
await page.goto(`${base}/`, { waitUntil: "networkidle" });
await link("Shared pages, 1").click();
say("the start page leads to it", await seen("Up right now") && (await has("Up until you take it down")));
await shot("share-list");
await link("Open Lake trip. Up until you take it down").click();
await page.goto(`${base}/tag/${encodeURIComponent("lake trip")}`, { waitUntil: "networkidle" });
say("and so does the tag", (await link("Open the shared page Lake trip").count()) === 1);
await link("Open the shared page Lake trip").click();
await seen("Up since");

// ── Changing it ──
await button("Change it").click();
say("everything is there again to change it", await until(async () => (await box("Title").inputValue().catch(() => "")) === "Lake trip") && (await box("What it says about “Fish fry”").inputValue()) === "Best walleye <b>ever</b>." && (await button("Put “Lost the car key in the lake” on the page").count()) === 1);
await box("Title").fill("Our week at the lake");
await button("The title and the first photo").click();
await button("A week").click();
await button("Put this up instead").click();
say("the new one is up in its place", await seen("Our week at the lake", true) && (await until(async () => (await (await fetch(url)).text()).includes("Our week at the lake"))) && (await has(url, true)) && (await seen(/until [A-Z][a-z]{2} \d+, \d{4}\./)));
const told = await (await fetch(url)).text();
say("and now a link to it shows the title and a photo", told.includes(`<meta property="og:title" content="Our week at the lake">`) && told.includes(`<meta property="og:image" content="${url}link.jpg">`) && (await status(`${url}link.jpg`)) === 200);

// ── Taking it down ──
await button("Take it down").click();
say("taking it down is asked about", await seen("The link stops working right away, for everyone who has it."));
await button("Yes, take it down").click();
say("then the app says so", await seen("You took it down, and its link does not work any more.") && !(await has(url, true)));
say("the page and its photos are gone", await until(async () => (await status(url)) === 404 && (await status(`${url}1.jpg`)) === 404 && (await status(`${url}1-large.jpg`)) === 404 && (await status(`${url}link.jpg`)) === 404));
await theirs.goto(url, { waitUntil: "networkidle" });
say("and whoever has the link is told in plain words", /There is nothing here/.test(await theirs.locator("main").innerText()));
await shot("shared-gone", theirs);

// ── A restart, a restored database, and a page whose time is over ──
await button("Change it or share it again").click();
await until(async () => (await box("Title").count()) === 1);
await button("Share it").click();
await until(async () => (await page.getByText(/^http:\/\/127\.0\.0\.1:\d+\/[a-z2-9]{26}\/$/).count()) === 1);
const second = await page.getByText(/^http:\/\/127\.0\.0\.1:\d+\/[a-z2-9]{26}\/$/).first().innerText();
say("shared again it has another link", second !== url && (await until(async () => (await status(second)) === 200)) && (await status(url)) === 404);
// Another page, from a day and with little on it.
await page.goto(`${base}/day/2018-11-05`, { waitUntil: "networkidle" });
await link("Make a page to share from this day").click();
await until(async () => (await box("Title").count()) === 1);
say("a day can be shared too", (await box("Title").inputValue()) === "Monday, November 5, 2018" && (await has("On it: 1 entry.")));
await button("Share it").click();
await until(async () => (await page.getByText(/^http:\/\/127\.0\.0\.1:\d+\/[a-z2-9]{26}\/$/).count()) === 1);
const third = await page.getByText(/^http:\/\/127\.0\.0\.1:\d+\/[a-z2-9]{26}\/$/).first().innerText();
await button("Take it down").click();
await button("Yes, take it down").click();
await seen("You took it down");

const port = Number(process.env.PORT);
const pids = () => execFileSync("bash", ["-c", `lsof -nP -iTCP:${port} -sTCP:LISTEN -t || true`], { encoding: "utf8" }).split("\n").filter(Boolean);
for (const pid of pids()) process.kill(Number(pid), "SIGTERM");
await until(async () => pids().length === 0);
// What a backup from before would say: that the page you took down is up. And the time of the other is over by now.
sql(`update shares set token = '${third.split("/").at(-2)}', ended = null where choices->>'title' = 'Monday, November 5, 2018'`);
sql("update shares set ends_at = now() - interval '1 minute' where choices->>'title' = 'Our week at the lake'");
appendFileSync(logFile, "--- started again ---\n");
const out = openSync(logFile, "a");
spawn(...(process.env.SERVER ? ["bash", ["-c", `exec ${process.env.SERVER}`]] : ["npx", ["tsx", "src/index.ts"]]), { cwd: `${REPO}/apps/server`, env: process.env, stdio: ["ignore", out, out], detached: true }).unref();
await until(async () => (await status(`http://127.0.0.1:${port}/health`).catch(() => 0)) === 200, 200);
say("after a restart, what was taken down is still down", (await until(async () => (await status(third)) === 404)) && (await status(url)) === 404);
say("and what is over is too, with its photos", (await until(async () => (await status(second)) === 404)) && (await status(`${second}1.jpg`)) === 404 && readdirSync(`${process.env.SHARES_DIR}/pages`).length === 0);
await page.goto(`${base}/shared`, { waitUntil: "networkidle" });
say("the app knows what became of them", await seen("Its time was over") && (await has("Not up any more")) && !(await has("Up right now")));
await shot("share-list-after");
await link("Open Monday, November 5, 2018. Not up any more").click();
await button("Delete it").click();
await button("Yes, delete it").click();
say("one can be deleted for good", await seen("Not up", true) && (await gone("Monday, November 5, 2018")) && (await api("GET", "/api/shares")).json.shares.length === 1);

// ── One entry from another year ──
const [year, month, dayOfMonth] = today.split("-");
await api("PUT", `/api/entries/${ids[3]}`, save({ date: `${Number(year) - 3}-${month}-${dayOfMonth}`, title: "Snow until noon", tags: [] }));
await page.goto(`${base}/`, { waitUntil: "networkidle" });
await link("Make a page to share from Snow until noon").click();
say("something from this day in another year can be shared", await seen("In your log: Snow until noon") && (await has("There is nothing on it yet.")) && (await button("Share it").getAttribute("aria-disabled")) === "true");
await button("Use my words for “Snow until noon”").click();
say("once it says something", await seen("On it: 1 entry.") && (await button("Share it").getAttribute("aria-disabled")) !== "true");
await button("Cancel").click();
await page.goto(`${base}/shared/new?tag=nothing-has-this`, { waitUntil: "networkidle" });
say("a tag that nothing has says so", await seen("There is nothing in your log to put on this page."));
await page.goto(`${base}/shared/new?from=yesterday`, { waitUntil: "networkidle" });
say("and an address with nonsense in it too", await seen("There is nothing to share here."));

// ── Your log changes while you choose, or after you shared ──
const mill = randomUUID();
await api("PUT", `/api/entries/${randomUUID()}`, save({ date: "2017-06-03", title: "Lunch by the water", tags: ["picnic"], newThings: [{ id: mill, kind: "place", name: "Old Mill", data: { city: "Stillwater" } }], links: [{ thingId: mill, role: "at" }] }));
const rename = async (name) => (await api("PUT", `/api/things/${mill}`, { name, data: { city: "Stillwater" } })).status === 200;
const CHANGED = "Something in your log changed, and with it this page. This is how it is now. If that is right, share it.";
await page.goto(`${base}/tag/picnic`, { waitUntil: "networkidle" });
await link("Make a page to share from the tag picnic").click();
await button("See how it looks").click();
say("a page as it was looked at", await seen("Old Mill, Stillwater") && !(await has(CHANGED)));
const pages = async () => (await api("GET", "/api/shares")).json.shares.length;
const pagesBefore = await pages();
await rename("Red Mill");
await button("Share it").click();
say("when your log says something else by then, you see that before anybody else does", await seen(CHANGED) && await seen("Red Mill, Stillwater") && !(await has("Old Mill")) && (await pages()) === pagesBefore, String(await pages()));
await shot("share-changed");
await button("Share it").click();
await until(async () => (await page.getByText(/^http:\/\/127\.0\.0\.1:\d+\/[a-z2-9]{26}\/$/).count()) === 1);
const fifth = await page.getByText(/^http:\/\/127\.0\.0\.1:\d+\/[a-z2-9]{26}\/$/).first().innerText();
const onIt = async (words) => (await (await fetch(fifth)).text()).includes(words);
say("then it is shared the way you saw it", await until(async () => onIt("Red Mill, Stillwater")) && !(await onIt("Old Mill")));
await rename("Green Mill");
await page.reload({ waitUntil: "networkidle" });
say("a page that is up does not follow your log", await onIt("Red Mill, Stillwater"));
await button("Change it").click();
await button("See how it looks").click();
await seen("Green Mill, Stillwater");
await rename("Blue Mill");
await button("Put this up instead").click();
say("nor does changing it put up what you did not see", await seen(CHANGED) && await seen("Blue Mill, Stillwater") && await onIt("Red Mill, Stillwater"));
await button("Put this up instead").click();
say("until you have", await until(async () => onIt("Blue Mill, Stillwater")));
await button("Take it down").click();
await button("Yes, take it down").click();
await seen("You took it down");

// ── More photos of those days, besides the ones the entries have ──
const ago = (days) => { const [y, m, d] = today.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d - days)).toISOString().slice(0, 10); };
const trip = [ago(200), ago(199), ago(198)];
const inWords = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
const all = (await api("POST", "/api/shares/photos", { days: trip })).json.photos;
const on = (date) => all.filter((photo) => photo.date === date);
const [, noon] = on(trip[0]);
const theirsToo = (await api("GET", `/api/days/${trip[0]}/photos`)).json.stops.flatMap(({ photos }) => photos).find(({ id }) => id === noon.id);
await api("PUT", `/api/entries/${randomUUID()}`, save({ date: trip[0], title: "Up the tower", tags: ["big city"], photos: [theirsToo] }));
await api("PUT", `/api/entries/${randomUUID()}`, save({ date: trip[2], title: "Rained all day", tags: ["big city"] }));
await page.goto(`${base}/tag/${encodeURIComponent("big city")}`, { waitUntil: "networkidle" });
await link("Make a page to share from the tag big city").click();
const others = on(trip[0]).length - 1;
say("a trip offers the other photos of its days, also of one without an entry", await until(async () => (await button(`${others} more photos of ${inWords(trip[0])}`, false).count()) === 1) && (await button(`${on(trip[1]).length} photos of ${inWords(trip[1])}`, false).count()) === 1 && (await button(`${on(trip[2]).length} more photos of ${inWords(trip[2])}`, false).count()) === 1, JSON.stringify(trip.map((date) => on(date).length)));
say("none of them is on the page by itself", await has("On it: 1 entry, 1 photo."));
await page.setViewportSize({ width: 390, height: 844 });
await shot("share-more-closed-phone");
const boxes = () => page.getByRole("checkbox").filter({ visible: true });
await button(`${on(trip[1]).length} photos of ${inWords(trip[1])}`, false).click();
say("they are there to pick from once you ask for them", (await boxes().count()) === 1 + on(trip[1]).length && (await has("Tap the ones you want on the page.")) && (await boxes().nth(1).getAttribute("aria-checked")) === "false");
await boxes().nth(2).click();
say("one of them can be put on it", await seen("On it: 1 entry, 2 photos.") && (await has(`1 of ${on(trip[1]).length} photos on the page.`)));
await button(`All of the photos of ${inWords(trip[1])}`, false).click();
say("or all at once", await seen(`On it: 1 entry, ${1 + on(trip[1]).length} photos.`));
await button(`None of the photos of ${inWords(trip[1])}`, false).click();
say("and none again", await seen("On it: 1 entry, 1 photo."));
await boxes().nth(2).click();
await button(`${others} more photos of ${inWords(trip[0])}`, false).click();
await button(`All of the photos of ${inWords(trip[0])}`, false).last().click();
await seen(`On it: 1 entry, ${2 + others} photos.`);
await page.waitForTimeout(500);
await shot("share-more-phone");
await button("See how it looks").click();
await seen("This is all that will be on it.");
const order = await page.evaluate(() => [...document.querySelectorAll('[aria-label="Photo. Tap to see it larger."]')].filter((it) => it.getBoundingClientRect().width > 0).length);
say("how it looks has them too, on a day of their own when nothing else is there", order === 2 + others && (await has(inWords(trip[1]))) && !(await has(inWords(trip[2]))), String(order));
await page.waitForTimeout(500);
await shot("share-more-preview-phone");
await button("Back to choosing").click();
say("coming back finds them the way you left them", await until(async () => (await boxes().count()) === on(trip[0]).length + on(trip[1]).length) && (await has(`1 of ${on(trip[1]).length} photos on the page.`)));
await page.setViewportSize({ width: 1280, height: 1000 });
await shot("share-more");
await button("Share it").click();
await until(async () => (await page.getByText(/^http:\/\/127\.0\.0\.1:\d+\/[a-z2-9]{26}\/$/).count()) === 1);
const fourth = await page.getByText(/^http:\/\/127\.0\.0\.1:\d+\/[a-z2-9]{26}\/$/).first().innerText();
say("they count as photos, not as entries", await has(`1 entry, ${2 + others} photos. Up since`));
// The stand-in draws every photo in one colour of its own, so it can be told which is where.
const colourOf = async (bytes) => (await sharp(Buffer.from(bytes)).stats()).channels.slice(0, 3).map(({ mean }) => Math.round(mean));
const drawnThere = await Promise.all(Array.from({ length: 2 + others }, async (_, at) => colourOf(await (await fetch(`${fourth}${at + 1}.jpg`)).arrayBuffer())));
const wanted = await Promise.all([...on(trip[0]), on(trip[1])[1]].map(async ({ id }) => colourOf(await page.evaluate(async (path) => Array.from(new Uint8Array(await (await fetch(path, { credentials: "include" })).arrayBuffer())), `/api/photos/${id}/image?size=large`))));
say("the page has them where they were taken, before and after the entry of that day", drawnThere.every((one, at) => one.every((value, channel) => Math.abs(value - wanted[at][channel]) <= 4)), JSON.stringify([drawnThere, wanted]));
await theirs.goto(fourth, { waitUntil: "networkidle" });
const theirWords = await theirs.locator("main").innerText();
say("and says no more about them than the day", theirWords.includes(inWords(trip[1])) && !/Chicago|Grandma|Sam|13:00|09:30|1:00/.test(await theirs.content()), theirWords);
await shot("shared-more-phone", theirs);
// A day with a great many, which the stand-in does not have: sixty more, each with a picture.
const sixty = Array.from({ length: 60 }, (_, at) => ({ id: randomUUID(), date: trip[1], at: `${trip[1]}T${String(15 + Math.floor(at / 30)).padStart(2, "0")}:${String((at % 30) * 2).padStart(2, "0")}:00.000Z` }));
const drawing = Object.fromEntries(await Promise.all(sixty.map(async ({ id }, at) => [id, await sharp({ create: { width: 320, height: at % 3 ? 240 : 420, channels: 3, background: `hsl(${at * 6}, 45%, ${35 + (at % 5) * 10}%)` } }).jpeg().toBuffer()])));
await page.route("**/api/shares/photos", async (route) => { const answer = await route.fetch(); const json = await answer.json(); await route.fulfill({ response: answer, json: { ...json, photos: [...json.photos, ...sixty] } }); });
await page.route(/\/api\/photos\/[0-9a-f-]+\/image/, (route) => { const [, id] = /photos\/([0-9a-f-]+)\/image/.exec(route.request().url()); return drawing[id] ? route.fulfill({ contentType: "image/jpeg", body: drawing[id] }) : route.continue(); });
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${base}/shared/new?tag=${encodeURIComponent("big city")}`, { waitUntil: "networkidle" });
const many = on(trip[1]).length + 60;
await button(`${many} photos of ${inWords(trip[1])}`, false).click();
say("of a great many it shows the first ones", await until(async () => (await boxes().count()) === 1 + 23) && (await button(`Show ${many - 23} more photos`).count()) === 1);
await button(`Show ${many - 23} more photos`).scrollIntoViewIfNeeded();
await page.waitForTimeout(400);
await shot("share-many-phone");
await button(`All of the photos of ${inWords(trip[1])}`, false).click();
say("and all of them once all are on it", await until(async () => (await boxes().count()) === 1 + many) && (await has(`On it: 1 entry, ${1 + many} photos.`)));
await button("See how it looks").click();
await seen("This is all that will be on it.");
await page.waitForTimeout(500);
await shot("share-many-preview-phone");
await button("Back to choosing").click();
say("and still when you come back", await until(async () => (await boxes().count()) === 1 + many));
await button("Cancel").click();
await page.unroute("**/api/shares/photos");
await page.unroute(/\/api\/photos\/[0-9a-f-]+\/image/);
await page.setViewportSize({ width: 1280, height: 1000 });
await page.goto(`${base}/shared`, { waitUntil: "networkidle" });
await link("Open Big city. Up until you take it down").click();
await seen("Up since");
const itsImmich = new URL(process.env.IMMICH_URL).port;
execFileSync("bash", ["-c", `lsof -nP -iTCP:${itsImmich} -sTCP:LISTEN -t | xargs kill`]);
await page.reload({ waitUntil: "networkidle" });
await button("Change it").click();
say("without an answer from Immich it says so, and keeps what is on it", await seen("Your other photos of those days are missing here. Immich did not answer.") && (await boxes().count()) === on(trip[0]).length + 1 && (await has(`On it: 1 entry, ${2 + others} photos.`)) && (await button("Try to read your other photos again").count()) === 1);
await shot("share-more-away");
await button("Cancel").click();

const expected = /status of 404|Failed to load resource/;
// Twice the server turned a page down, since your log had changed.
const [turnedDown, besides] = [errors.filter((e) => /^app: .*status of 409/.test(e)), errors.filter((e) => !/status of 409/.test(e))];
// Without Immich, its pictures cannot be loaded in the app either.
say("no errors on the way", turnedDown.length === 2 && besides.filter((e) => !(e.startsWith("page:") && expected.test(e)) && !/status of 502/.test(e)).length === 0, errors.join(" | "));
console.log(failed === 0 ? "all fine" : `${failed} failed`);
await browser.close();
process.exit(failed === 0 ? 0 : 1);
