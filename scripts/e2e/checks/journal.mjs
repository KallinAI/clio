// Writing, search and lists share a home on both sides of the desktop breakpoint.
import { open } from "./session.mjs";
const [base, email, logFile, shots] = process.argv.slice(2);
const { browser, page } = await open({ base, email, logFile, viewport: { width: 1440, height: 980 } });
const errors = [];
page.on("pageerror", error => errors.push(error.message));
const button = name => page.getByRole("button", { name, exact: true }).filter({ visible: true });
const link = name => page.getByRole("link", { name, exact: true }).filter({ visible: true });
const editor = () => page.getByRole("textbox", { name: "Journal entry" }).filter({ visible: true });
const shot = async name => {
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${shots}/${name}.png` });
};
let failed = 0;
function say(what, ok) {
  if (!ok) failed++;
  console.log(ok ? "ok  " : "FAIL", what);
}
try {
  const guest = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  await guest.goto(base, { waitUntil: "networkidle" });
  await guest.getByPlaceholder("you@example.com").waitFor();
  await guest.screenshot({ path: `${shots}/sign-in.png` });
  await guest.setViewportSize({ width: 390, height: 844 });
  await guest.waitForTimeout(250);
  await guest.screenshot({ path: `${shots}/sign-in-phone.png` });
  await guest.close();
  await page.getByText(/^Films to see, books to read/).filter({ visible: true }).first().waitFor();
  const squeezed = await page.evaluate(() => [...document.querySelectorAll("svg[width]")].filter(icon => {
    const { width } = icon.getBoundingClientRect();
    return width > 0 && width < Number(icon.getAttribute("width")) - 0.5;
  }).length);
  say("an icon beside a long text keeps its size", squeezed === 0);
  await page.evaluate(async () => {
    for (const [name, line] of [["To watch", "The documentary"], ["To do", "Pick up the prints"], ["Places to go", "The arboretum"]]) {
      const url = "/api/lists/" + crypto.randomUUID();
      const put = async (path, body) => {
        const response = await fetch(path, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
        if (!response.ok) throw new Error("Could not add a test list or item");
      };
      await put(url, { name, ticksOff: true });
      await put(url + "/items/" + crypto.randomUUID(), { line });
    }
  });
  await page.reload({ waitUntil: "networkidle" });
  await page.emulateMedia({ colorScheme: "light" });
  await editor().waitFor();
  say("lists open directly from the desk", (await page.getByRole("link", { name: /^Open the list/ }).count()) === 3);
  await shot("journal");
  const paragraphs = "I missed the train by a minute. I spent the next half hour looking at the old maps in the bookshop window.\n\nOn my way home I stopped to look again. I bought the one with the islands and the little silver compass.";
  await editor().fill(paragraphs);
  await editor().press("Home");
  const before = await editor().evaluate(el => el.selectionStart);
  await button("Expand writing area").click();
  say("the larger writing area keeps both paragraphs", await editor().inputValue() === paragraphs);
  say("the cursor stays in place", await editor().evaluate(el => el.selectionStart) === before);
  await shot("writing");
  await button("Return to journal").click();
  await button("Dark mode").click();
  await button("Light mode").waitFor();
  await page.reload({ waitUntil: "networkidle" });
  say("the draft and reading light survive reloading", (await editor().inputValue()) === paragraphs && await button("Light mode").isVisible());
  await shot("journal-dark");
  await page.setViewportSize({ width: 390, height: 844 });
  say("the draft survives switching to the phone layout", await editor().inputValue() === paragraphs);
  await shot("journal-phone-dark");
  await button("Light mode").click();
  await button("Dark mode").waitFor();
  await button("Save entry").click();
  await page.getByText("Saved", { exact: true }).first().waitFor();
  say("saving clears the writing area", await editor().inputValue() === "");
  await shot("journal-phone");
  await link("Search your log").click();
  const search = page.getByRole("textbox", { name: "Search your log" }).filter({ visible: true });
  await search.waitFor();
  await search.fill("silver compass");
  const result = page.getByText(/I missed the train by a minute/).filter({ visible: true }).first();
  await result.waitFor();
  say("the new entry can be found by words from its second paragraph", await search.inputValue() === "silver compass" && !(await result.textContent()).includes("silver compass"));
  await button("Read full entry").first().click();
  say("the whole result opens in place", await result.textContent() === paragraphs && await button("Show less").first().getAttribute("aria-expanded") === "true");
  await shot("search-phone");
  await button("Show less").first().click();
  say("the result folds back up without losing the search", await search.inputValue() === "silver compass" && (await result.textContent()) === paragraphs.split("\n")[0]);
  await link("Lists").click();
  await page.waitForURL(/\/lists$/);
  await shot("lists-phone");
  await link("Journal").click();
  await editor().waitFor();
  say("the journal opens from Lists with no saved text left in the editor", await editor().inputValue() === "");
  for (const width of [320, 600, 1024, 1040, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(160);
    const fits = await editor().evaluate(el => el.clientWidth > 160 && el.getBoundingClientRect().right <= window.innerWidth);
    say(`the writing area fits at ${width}px`, fits);
    if ([320, 1040, 1280].includes(width)) await shot(`journal-${width}`);
  }
  say("nothing went wrong on the page", !errors.length);
} catch (error) {
  await shot("failure");
  throw error;
} finally {
  await browser.close();
}
process.exitCode = failed ? 1 : 0;
