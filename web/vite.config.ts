import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  // Only the worker uses it, so Vite would find it at the first file, and reload the page.
  optimizeDeps: { include: ['@loaders.gl/las'] },
  // Empty, or a developer's .env file would change what the tests do.
  test: { include: ['src/**/*.test.{ts,tsx}'], env: { VITE_API_URL: '' } },
})
