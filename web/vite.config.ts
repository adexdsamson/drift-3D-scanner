import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // Search runs its small model on the processor. The WebGPU build is twice as large.
      'onnxruntime-web/webgpu': 'onnxruntime-web/wasm',
    },
  },
  // Only the workers use them, so Vite would find them at the first use, and reload the page.
  optimizeDeps: { include: ['@loaders.gl/las', '@huggingface/transformers'] },
  // Empty, or a developer's .env file would change what the tests do.
  test: { include: ['src/**/*.test.{ts,tsx}'], env: { VITE_API_URL: '' } },
})
