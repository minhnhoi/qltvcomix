import { defineConfig } from 'vitest/config';
export default defineConfig({test:{include:['src/**/*.test.ts'],setupFiles:['./src/test-env.ts'],pool:'forks',maxWorkers:1,testTimeout:60000,hookTimeout:120000}});
