import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: { pool: 'forks', fileParallelism: false, globalSetup: 'tests/global-setup.ts', testTimeout: 12000 },
});
