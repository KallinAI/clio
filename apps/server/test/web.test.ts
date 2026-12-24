import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestContext, type TestContext } from "./helpers.ts";

/** The server also hands out the browser app. A browser must not keep showing an old one after a deploy. */

let t: TestContext;
let folder: string;

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "log-web-"));
  mkdirSync(join(folder, "_expo/static/js/web"), { recursive: true });
  writeFileSync(join(folder, "index.html"), "<!doctype html><title>Forget Me Not</title>");
  writeFileSync(join(folder, "_expo/static/js/web/app-0123abcd.js"), "console.log('app')");
  writeFileSync(join(folder, "forget-me-not.apk"), "not really an app");
  t = await createTestContext({ WEB_DIR: folder });
});
afterAll(async () => {
  await t.cleanup();
  rmSync(folder, { recursive: true, force: true });
});

describe("the browser app", () => {
  it("makes the browser check the page for a newer copy every time", async () => {
    for (const path of ["/", "/index.html", "/capture", "/some/page/of/the/app"]) {
      const res = await t.app.request(path);
      expect(res.status, path).toBe(200);
      expect(await res.text(), path).toContain("Forget Me Not");
      expect(res.headers.get("cache-control"), path).toBe("no-cache");
    }
  });

  it("lets the browser keep script files, which are named after their contents", async () => {
    const res = await t.app.request("/_expo/static/js/web/app-0123abcd.js");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
  });

  it("hands out the Android app file as a download a phone can install, never a stale one", async () => {
    const res = await t.app.request("/forget-me-not.apk");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/vnd.android.package-archive");
    expect(res.headers.get("content-disposition")).toContain("attachment");
    expect(res.headers.get("cache-control")).toBe("no-cache");
    expect(await res.text()).toBe("not really an app");
  });

  it("knows where that file is by the name it had before", async () => {
    const res = await t.app.request("/clio.apk");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/forget-me-not.apk");
  });

  it("still answers API paths as the API, not with the page", async () => {
    // Without a login the API says so, whatever the path.
    const res = await t.app.request("/api/no-such-thing");
    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.text()).not.toContain("<!doctype html>");
  });
});
