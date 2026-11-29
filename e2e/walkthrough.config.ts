import { defineConfig, devices } from '@playwright/test';

// Počasen posnetek glavnih funkcionalnosti za predstavitev (ni del vrat kakovosti): teče proti predstavitvenemu
// sistemu s podatki (compose.demo.yaml in storitev seed). Zagon: npx playwright test -c walkthrough.config.ts
export default defineConfig({
  testDir: './screenshots',
  testMatch: /walkthrough\.spec\.ts/,
  workers: 1,
  retries: 0,
  timeout: 900_000,
  outputDir: './test-results/walkthrough',
  reporter: [['line']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.BASE_URL ?? 'http://localhost:8080',
    viewport: { width: 1280, height: 800 },
    contextOptions: { reducedMotion: 'reduce' },
    locale: 'sl-SI',
    video: { mode: 'on', size: { width: 1280, height: 800 } },
    launchOptions: { slowMo: 120 },
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
});
