import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

/**
 * Component tests (jsdom) for src/components/**. Platform/server tests use the node config.
 * The integrator can merge this into a root vitest.config.ts as a `projects` entry:
 *   projects: ['vitest.config.ts', 'vitest.ui.config.ts']  (or inline this object with name "ui").
 */
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    name: "ui",
    environment: "jsdom",
    globals: false,
    include: ["src/components/**/*.test.{ts,tsx}", "src/app/dev/**/*.test.{ts,tsx}"],
    setupFiles: ["./src/components/test/setup.ts"],
    css: false,
    restoreMocks: true,
  },
});
