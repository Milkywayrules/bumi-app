import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { projects: ["packages/{contract,messages,cli}", "apps/server"], passWithNoTests: false },
});
