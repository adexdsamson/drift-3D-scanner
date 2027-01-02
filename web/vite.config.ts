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
  build: {
    rolldownOptions: {
      output: {
        // The page loads these parts side by side at the start. The browser keeps the libraries when
        // only our own code changes. Each stays under 500 kB, so three.js is in two.
        codeSplitting: {
          groups: [
            { name: 'three-core', test: /node_modules\/three\/build\/three\.core/ },
            { name: 'three', test: /node_modules\/three\// },
            { name: 'react', test: /node_modules\/(react|react-dom|react-router|scheduler)\// },
            { name: 'react-three', test: /node_modules\/(@react-three|three-stdlib|camera-controls)\// },
            { name: 'libraries', test: /node_modules/ },
          ],
        },
      },
    },
  },
  // Empty, or a developer's .env file would change what the tests do.
  test: { include: ['src/**/*.test.{ts,tsx}'], env: { VITE_API_URL: '' } },
})
