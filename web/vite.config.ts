import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// The API only answers same-origin requests, so the dev server forwards them and
// keeps the Host header as it is.
const api = { target: 'http://127.0.0.1:8000', changeOrigin: false, ws: true };

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

// `vite build --mode demo` replaces the Python service by the engine in WebAssembly.
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  base: mode === 'demo' ? './' : '/',
  resolve: {
    alias: {
      '@backend': path(mode === 'demo' ? 'src/backend/browser.ts' : 'src/backend/server.ts'),
      '@engine': path('../build/wasm/module'),
    },
  },
  server: { host: '127.0.0.1', port: 5173, proxy: { '/api': api, '/health': api } },
  test: { environment: 'jsdom', include: ['tests/**/*.test.ts'] },
  worker: { format: 'es' },
  build: {
    outDir: mode === 'demo' ? 'dist-demo' : 'dist',
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        // The 3D library loads after the panels, which work without it.
        manualChunks: (id: string) =>
          /node_modules\/(react|react-dom|scheduler|zustand)\//.test(id) ? 'react'
            : /node_modules\/(three|@react-three|postprocessing|n8ao)/.test(id) ? 'three' : undefined,
      },
    },
  },
}));
