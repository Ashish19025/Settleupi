import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Inside the monorepo the dashboard consumes @settleupi/react straight from source, so
// `npm run dev` and the tests never depend on a stale `dist/`. @settleupi/core comes from
// its built output (`npm run build -w @settleupi/core` once).
const reactSrc = fileURLToPath(new URL('../../packages/react/src', import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      { find: '@settleupi/react/styles.css', replacement: `${reactSrc}/styles.css` },
      { find: /^@settleupi\/react$/, replacement: `${reactSrc}/index.ts` },
    ],
  },
  server: {
    port: 5173,
    proxy: {
      // /api/payments -> http://localhost:4000/payments (prefix stripped), like nginx does in Docker.
      '/api': {
        target: process.env.SETTLEUPI_API_URL ?? 'http://localhost:4000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
  build: { sourcemap: true },
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
    setupFiles: ['test/setup.ts'],
    restoreMocks: true,
  },
});
