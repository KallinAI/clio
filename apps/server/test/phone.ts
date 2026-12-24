import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { CaptureQueue } from "../../mobile/src/capture/types.ts";
import { BASE_URL, type TestContext } from "./helpers.ts";

/**
 * A phone with the app's own store of notes on it (apps/mobile/src/capture/queue.native.ts)
 * and this server at the other end. The phone's database, its files, its connection and
 * who is logged in are stand-ins. What the store does with them, and what it sends, is real.
 */

const APP = fileURLToPath(new URL("../../mobile/src/", import.meta.url));

/** The store with everything of the app that it uses, except what only a phone has. */
const code = build({
  entryPoints: [join(APP, "capture/queue.native.ts")],
  bundle: true,
  write: false,
  format: "cjs",
  platform: "node",
  target: "node24",
  plugins: [
    {
      name: "phone",
      setup(its) {
        its.onResolve({ filter: /^(\.|@\/lib)\/(auth|config)$/ }, ({ path }) => ({ path: `@/lib/${path.split("/").at(-1)}`, external: true }));
        its.onResolve({ filter: /^@\// }, ({ path }) => ({ path: join(APP, `${path.slice(2)}.ts`) }));
        its.onResolve({ filter: /^(expo|react-native)/ }, ({ path }) => ({ path, external: true }));
      },
    },
  ],
}).then(({ outputFiles }) => outputFiles[0]?.text ?? "");

interface Kept {
  bytes: Buffer;
  /** What the phone says of its size, for one too large to make up here. */
  size: number;
}

export async function aPhone(ctx: TestContext) {
  const storage = new DatabaseSync(":memory:");
  const files = new Map<string, Kept>();
  const state = {
    online: true,
    cookie: null as string | null,
    /** Everything that was asked of the server, with the answer it gave. */
    asked: [] as { path: string; account: string | null; cookie: string | null; status: number }[],
    /** Happens before a request goes out. What it throws or answers is what the phone gets. */
    before: null as ((path: string) => Promise<Response | void> | Response | void) | null,
  };

  const inOrder = (values: unknown[]) => values as SQLInputValue[];
  const database = {
    execAsync: async (query: string) => storage.exec(query),
    runAsync: async (query: string, ...values: unknown[]) => storage.prepare(query).run(...inOrder(values)),
    getAllAsync: async (query: string, ...values: unknown[]) => storage.prepare(query).all(...inOrder(values)),
    getFirstAsync: async (query: string, ...values: unknown[]) => storage.prepare(query).get(...inOrder(values)) ?? null,
    async withExclusiveTransactionAsync(work: (tx: unknown) => Promise<void>) {
      storage.exec("begin exclusive");
      try {
        await work(database);
        storage.exec("commit");
      } catch (error) {
        storage.exec("rollback");
        throw error;
      }
    },
  };

  const uriOf = (parts: readonly (string | { uri: string })[]) => parts.map((part) => (typeof part === "string" ? part : part.uri)).join("/");
  class Directory {
    readonly uri: string;
    readonly exists = true;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = uriOf(parts);
    }
  }
  class File {
    readonly uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = uriOf(parts);
    }
    get exists() {
      return files.has(this.uri);
    }
    get size() {
      return files.get(this.uri)?.size ?? 0;
    }
    #its() {
      const its = files.get(this.uri);
      if (!its) throw new Error("There is no such file");
      return its;
    }
    async copy(to: File) {
      files.set(to.uri, this.#its());
    }
    async move(to: File) {
      files.set(to.uri, this.#its());
      files.delete(this.uri);
    }
    delete() {
      files.delete(this.uri);
    }
    async digest() {
      return createHash("sha256").update(this.#its().bytes).digest("hex");
    }
    async upload(url: string, { headers }: { headers: Record<string, string> }) {
      const answer = await reach(url, { method: "PUT", headers, body: new Uint8Array(this.#its().bytes) });
      return { status: answer.status, body: await answer.text() };
    }
  }

  async function reach(url: string, init: { method: string; headers: Record<string, string>; body: string | Uint8Array<ArrayBuffer> }): Promise<Response> {
    const path = url.slice(BASE_URL.length);
    const early = await state.before?.(path);
    if (!state.online) throw new TypeError("Network request failed");
    const answer = early ?? (await ctx.app.request(path, { ...init, headers: { ...init.headers, origin: BASE_URL } }));
    state.asked.push({ path, account: init.headers["Clio-Account"] ?? null, cookie: init.headers.Cookie ?? null, status: answer.status });
    return answer;
  }

  const its: Record<string, unknown> = {
    "expo-crypto": { randomUUID },
    "expo-sqlite": { openDatabaseAsync: async () => database },
    "expo-file-system": { File, Directory, Paths: { document: new Directory("file:///documents"), cache: new Directory("file:///cache") }, UploadType: { BINARY_CONTENT: 0 } },
    "react-native": { Platform: { OS: "android" } },
    "@/lib/config": { API_URL: BASE_URL },
    "@/lib/auth": { sessionHeaders: async () => (state.cookie ? { Cookie: state.cookie } : {}) },
  };
  const elsewhere = createRequire(import.meta.url);
  const text = await code;
  /** Starts the app. What the phone keeps is there again, what the app had in mind is not. */
  function start(): { queue: CaptureQueue; ONE_NOTE: { characters: number; files: number; fileBytes: number } } {
    const module = { exports: {} as { queue: CaptureQueue; ONE_NOTE: { characters: number; files: number; fileBytes: number } } };
    // Nothing here waits for the next try, and none may keep the tests from ending.
    const later = (work: () => void, ms: number) => setTimeout(work, ms).unref();
    new Function("require", "module", "exports", "fetch", "setTimeout", text)((name: string) => its[name] ?? elsewhere(name), module, module.exports, reach, later);
    return module.exports;
  }
  let app = start();

  return {
    state,
    storage,
    files,
    get queue() {
      return app.queue;
    },
    limits: app.ONE_NOTE,
    restart() {
      app = start();
    },
    /** A file that another app hands over. */
    file(name: string, bytes = Buffer.from(name), size = bytes.length) {
      const uri = `file:///elsewhere/${name}`;
      files.set(uri, { bytes, size });
      return uri;
    },
    /** What the app does once a login worked. Without a connection it does not find out whose it is. */
    async logIn(email: string, { isKnown = true } = {}) {
      state.cookie = await ctx.login(email);
      if (!isKnown) return;
      const { session } = (await (await ctx.get("/api/auth/get-session", { cookie: state.cookie })).json()) as { session: { token: string; userId: string } };
      await app.queue.loggedInAs(session.userId, session.token);
    },
    async logOut() {
      const cookie = state.cookie;
      state.cookie = null;
      if (cookie && state.online) await ctx.post("/api/auth/sign-out", {}, { cookie });
    },
  };
}
export type Phone = Awaited<ReturnType<typeof aPhone>>;
