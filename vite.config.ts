import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: "src/web",
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src/web", import.meta.url)) } },
  build: {
    outDir: "../../dist/web",
    // This directory holds the web build only. The server build stays in dist.
    emptyOutDir: true,
    // The page's content security policy allows no data: fonts.
    assetsInlineLimit: 0,
    // The page loads from this computer, so one file is enough.
    chunkSizeWarningLimit: 1000,
    license: { fileName: "licenses.json" },
  },
  // `npx vite` serves the web app and sends API calls to a running atry-backlog.
  server: { host: "127.0.0.1", proxy: { "/api": "http://127.0.0.1:4747" } },
});
