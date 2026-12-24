import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

// No React Native runtime is loaded: tests cover src/core, the sync engine and,
// with '@/offline' swapped for an in-memory copy, the writes in src/api.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
