import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: { __TEST_HOOKS__: 'false' },
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          environment: 'jsdom',
          setupFiles: ['./tests/setup.ts'],
          include: ['tests/unit/**/*.test.{ts,tsx}'],
          // Exhaustive sweeps, such as walking every NPC route, run several times slower with coverage.
          testTimeout: 30_000,
        },
      },
      {
        test: {
          name: 'integration',
          environment: 'node',
          env: { NODE_ENV: 'test' },
          globalSetup: ['./tests/integration/globalSetup.ts'],
          include: ['tests/integration/**/*.test.ts'],
          testTimeout: 20_000,
          hookTimeout: 40_000,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      reportOnFailure: true,
      reporter: ['text', 'html', 'json-summary'],
      include: ['shared/**/*.ts', 'server/src/**/*.ts', 'src/**/*.{ts,tsx}'],
      thresholds: { statements: 90, functions: 90, lines: 90, branches: 80 },
    },
  },
});
