import { defineConfig } from 'vitest/config';

// Pure-logic tests only (src/core): no React Native runtime is loaded.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
