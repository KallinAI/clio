import { copyFile } from "node:fs/promises";
import { build } from "esbuild";

// One self-contained file per entry point. Packages from npm stay external and
// are installed in the image; the shared record definitions are bundled in.
await build({
  entryPoints: {
    index: "src/index.ts",
    "cli/migrate": "src/cli/migrate.ts",
    "cli/create-user": "src/cli/create-user.ts",
    "cli/load-fixture": "src/cli/load-fixture.ts",
    "cli/export-log": "src/cli/export-log.ts",
    "cli/go-over": "src/cli/go-over.ts",
    "cli/try-model": "src/cli/try-model.ts",
  },
  outdir: "dist",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  packages: "external",
  alias: { "@forget-me-not/schema": "../../packages/schema/src/index.ts" },
  sourcemap: true,
  logLevel: "info",
});

// The list of towns is no code. It is looked for next to the file that needs it.
await copyFile("src/connect/towns.txt.gz", "dist/towns.txt.gz");
