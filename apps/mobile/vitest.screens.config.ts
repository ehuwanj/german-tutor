import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "screens-unit",
    include: ["test/screens/**/*.test.tsx"],
    setupFiles: ["test/screens/setup.ts"],
  },
});
