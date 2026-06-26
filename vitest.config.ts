import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    // PostgreSQL migration: all test files share one database (synapse_test).
    // The SQLite version used `pool: 'forks'` to give each test file its own
    // DB file, but that pool option in vitest 2.1.9 doesn't propagate
    // setupFiles into the fork (the setup file is silently skipped). With PG
    // we don't need fork isolation, so we use the default pool (threads) and
    // run files SEQUENTIALLY (fileParallelism: false). Each file's setup.ts
    // truncates all tables before its suite runs, so no cross-file data
    // leakage. This is slower (~10s vs ~3s) but correct.
    fileParallelism: false,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/server.ts'],
    },
  },
});
