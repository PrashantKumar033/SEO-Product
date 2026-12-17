import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: '.', testMatch: '*.spec.ts', fullyParallel: false, workers: 1, timeout: 180000,
  expect: { timeout: 20000 }, reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: process.env.E2E_BASE_URL ?? 'http://audit.expert.test:3111', browserName: 'chromium', headless: true, reducedMotion: 'reduce', trace: 'retain-on-failure', screenshot: 'only-on-failure', launchOptions: { args: ['--host-resolver-rules=MAP *.expert.test 127.0.0.1', '--no-proxy-server'] } }
});
