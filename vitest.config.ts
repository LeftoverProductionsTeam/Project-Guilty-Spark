import { defineConfig } from 'vitest/config';
if (!process.env.SPARK_GENERATED_ROOT) throw new Error('Use scripts/frontend-tests.mjs unit for disposable test output.');
const output = process.env.SPARK_GENERATED_ROOT;
export default defineConfig({
  cacheDir: `${output}/vitest-cache`,
  test: {
    // Vitest 5 stores transformed modules separately from Vite's cache.
    fsModuleCachePath: `${output}/vitest-modules`,
    ...(process.platform === 'win32' ? {maxWorkers: 4} : {}),
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
});
