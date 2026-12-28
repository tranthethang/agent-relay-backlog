import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: "src/web",
  plugins: [react()],
  build: {
    outDir: "../../dist/web",
    // This directory holds the web build only. The server build stays in dist.
    emptyOutDir: true,
  },
});
