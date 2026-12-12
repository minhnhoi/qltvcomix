import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';
export default defineConfig({testDir:'e2e',outputDir:'test-results',workers:1,timeout:60000,use:{baseURL:'http://127.0.0.1:4010',headless:true,trace:'retain-on-failure',screenshot:'only-on-failure'},webServer:{cwd:fileURLToPath(new URL('../',import.meta.url)),command:'node backend/scripts/e2e-stack.mjs',url:'http://127.0.0.1:4010/api/health',timeout:300000,reuseExistingServer:false}});
