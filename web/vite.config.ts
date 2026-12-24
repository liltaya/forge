import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// The API only answers same-origin requests, so the dev server forwards them and
// keeps the Host header as it is.
const api = { target: 'http://127.0.0.1:8000', changeOrigin: false, ws: true };

export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5173, proxy: { '/api': api, '/health': api } },
  test: { environment: 'jsdom', include: ['tests/**/*.test.ts'] },
  build: {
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
});
