import { defineConfig } from 'vitest/config';

// Benchmarks del motor: se ejecutan aparte de las pruebas (npm run bench).
export default defineConfig({
  test: { include: ['bench/**/*.bench.ts'], environment: 'node', testTimeout: 600_000, fileParallelism: false },
});
