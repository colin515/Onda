import { defineConfig } from "vite";
export default defineConfig({
  base: "./",
  build: {
    outDir: "build/ui",
    target: "chrome130",
    chunkSizeWarningLimit: 1100,
  },
});
