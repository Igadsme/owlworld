import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: [
        'src/game/math/**/*.ts',
        'src/game/input/**/*.ts',
        'src/game/rendering.ts',
        'src/stores/**/*.ts',
      ],
      thresholds: { statements: 80, functions: 80, lines: 80, branches: 70 },
    },
  },
});
