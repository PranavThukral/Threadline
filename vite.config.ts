import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Node 25+ exposes a global localStorage that shadows jsdom's in tests.
// Vitest reads this key; spreading keeps Vite 8's config type satisfied.
const vitest = {
  test: { poolOptions: { forks: { execArgv: ['--no-experimental-webstorage'] } } },
};

export default defineConfig({
  ...vitest,
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:3000' },
  },
  build: {
    outDir: 'dist/web',
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 450,
  },
});
