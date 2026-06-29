import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    // PostgreSQL migration: all test files share one database (synapse_test).
    // Run ALL test files in a single thread to prevent concurrent
    // schema-initialization races (pg_type_typname_nsp_index) when
    // src/db/index.ts top-level await runs in separate worker threads.
    // fileParallelism alone doesn't prevent this because vitest may still
    // spin up multiple threads sequentially, and the pool advisory lock
    // can't serialize across separate Pool instances.
    pool: 'threads',
    poolOptions: { threads: { singleThread: true } },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/server.ts'],
    },
  },
});
