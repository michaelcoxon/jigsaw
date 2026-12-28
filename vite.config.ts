import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // A separate cache lets the browser tests run next to an open dev server.
  cacheDir: process.env.E2E ? 'node_modules/.vite-e2e' : undefined,
})
