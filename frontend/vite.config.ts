import { fileURLToPath, URL } from "node:url"

import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vitest/config"

// A API (FastAPI) roda em :8000; em desenvolvimento o Vite repassa /api para ela.
const api = process.env.GBENGER_API ?? "http://127.0.0.1:8000"

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // O Word carrega este módulo sob demanda. Pré-otimize para o Vite não recarregar as telas abertas no primeiro uso.
  // O motor de desenho 3D carrega o `.wasm` ao lado dele: pré-otimizado, perderia o caminho.
  optimizeDeps: { include: ["react-dom/server"], exclude: ["occt-wasm"] },
  worker: { format: "es" },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: { port: 5173, proxy: { "/api": { target: api, changeOrigin: true } } },
  preview: { port: 4173, proxy: { "/api": { target: api, changeOrigin: true } } },
  test: {
    environment: "jsdom",
    include: ["tests/unit/**/*.test.ts", "tests/unit/**/*.test.tsx"],
  },
})
