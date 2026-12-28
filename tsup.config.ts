import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/cli.ts"],
  format: ["esm"],
  target: "node22",
  outDir: "dist",
  // dist/web belongs to the web build. Do not remove it.
  clean: ["!web", "!web/**"],
});
