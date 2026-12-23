import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';

const systemChromium = fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined;
const requestedBrowser = process.env.PLAYWRIGHT_BROWSER;
const browserSelection = requestedBrowser ?? 'chromium';
const chromiumExecutable = process.env.PLAYWRIGHT_EXECUTABLE_PATH ?? systemChromium;
const chromiumUse = {
  ...devices['Desktop Chrome'],
  launchOptions: {
    ...(chromiumExecutable ? { executablePath: chromiumExecutable } : {}),
    args: ['--no-sandbox', '--use-angle=swiftshader'],
  },
};

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: true,
  },
  projects: [
    { name: 'chromium', use: chromiumUse },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ].filter((project) => browserSelection === 'all' || project.name === browserSelection),
});
