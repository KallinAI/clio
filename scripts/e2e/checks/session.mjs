// One login for all the browser checks: the server only sends a few codes in a row.
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
export async function open({ base, email, logFile, viewport = { width: 1280, height: 1000 }, timezoneId = "America/Chicago" }) {
  const file = process.env.LOGIN_FILE ?? join(tmpdir(), `clio-login-${new URL(base).port}.json`);
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  let context = await browser.newContext({ viewport, timezoneId, ...(existsSync(file) ? { storageState: file } : {}) });
  let page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(base, { waitUntil: "networkidle" });
  if ((await page.getByText("Log out").count()) === 0) {
    await context.close();
    context = await browser.newContext({ viewport, timezoneId });
    page = await context.newPage();
    page.setDefaultTimeout(8000);
    await page.goto(base, { waitUntil: "networkidle" });
    await page.getByPlaceholder("you@example.com").fill(email);
    const codes = () => [...readFileSync(logFile, "utf8").matchAll(/login code is (\d{6})/g)].map((m) => m[1]);
    const before = codes().length;
    await page.getByText("Email me a code").click();
    await page.getByPlaceholder("000000").waitFor();
    for (let i = 0; i < 40 && codes().length === before; i++) await page.waitForTimeout(250);
    await page.getByPlaceholder("000000").fill(codes().at(-1) ?? "");
    await page.getByText("Log in", { exact: true }).click();
    await page.getByText("Log out").waitFor();
    await context.storageState({ path: file });
  }
  return { browser, context, page };
}
