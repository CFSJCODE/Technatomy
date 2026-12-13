import { defineConfig } from "vitest/config";
import path from "node:path";
// Testes de integração usam um Postgres real (banco technatomy_test). Não há mock de banco:
// se o Postgres não estiver de pé, os testes falham — de propósito.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    include: ["tests/integration/**/*.test.ts"], environment: "node", testTimeout: 30000,
    fileParallelism: false, setupFiles: ["tests/integration/setup.ts"],
  },
});
