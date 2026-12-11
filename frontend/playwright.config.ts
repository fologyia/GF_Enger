import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  expect: { timeout: 20_000 },
  workers: 1,
  use: { locale: "pt-BR", baseURL: "http://127.0.0.1:15173", viewport: { width: 1600, height: 1000 } },
  webServer: [
    {
      command: "uv run python ../scripts/servidor_e2e.py",
      cwd: "../backend",
      url: "http://127.0.0.1:18080/api/openapi.json",
      timeout: 120_000,
      reuseExistingServer: false,
    },
    {
      command: "node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 15173 --strictPort",
      env: { GBENGER_API: "http://127.0.0.1:18080" },
      url: "http://127.0.0.1:15173",
      timeout: 120_000,
      reuseExistingServer: false,
    },
  ],
})
