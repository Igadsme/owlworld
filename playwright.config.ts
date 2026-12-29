import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';

/**
 * `PLAYWRIGHT_BROWSER` picks chromium (default), firefox, webkit, or all. Every engine plays the
 * whole game. Only two things stay out: the memory spec reads Chromium's own heap counters, and
 * WebKit on Linux has neither WebRTC nor a pretend microphone for `@microphone` tests.
 * Each project launches its own engine: the Chromium path and flags below never reach the others.
 */
const selection = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
const systemChromium = ['/usr/bin/chromium', '/opt/pw-browsers/chromium'].find((path) =>
  fs.existsSync(path),
);
const chromiumPath = process.env.PLAYWRIGHT_EXECUTABLE_PATH ?? systemChromium;
const release = /release\.spec\.ts/;
const chromiumOnly = [release, /memory\.spec\.ts/];
const chromium = {
  ...devices['Desktop Chrome'],
  launchOptions: {
    ...(chromiumPath ? { executablePath: chromiumPath } : {}),
    args: [
      '--no-sandbox',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
    ],
  },
};

/**
 * Headless Firefox on Linux has no WebGL without a graphics card. With a window on a virtual
 * display (`xvfb-run`) it draws in software, which is how CI runs it.
 */
const firefox = {
  ...devices['Desktop Firefox'],
  launchOptions: {
    headless: !(process.platform === 'linux' && process.env.DISPLAY),
    firefoxUserPrefs: {
      // A tone instead of a microphone, no permission prompt, and calls within one machine.
      'media.navigator.streams.fake': true,
      'media.navigator.permission.disabled': true,
      'media.peerconnection.ice.loopback': true,
      'media.peerconnection.ice.obfuscate_host_addresses': false,
      'media.autoplay.default': 0,
      'webgl.force-enabled': true,
    },
  },
};

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  expect: { timeout: 12_000 },
  // Every page draws 3D on the CPU here, so more workers would only starve each other.
  workers: process.env.CI ? 1 : 2,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node --import tsx tests/e2e/support/server.ts',
      url: 'http://127.0.0.1:4173/healthz',
      reuseExistingServer: !process.env.CI,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 8_000 },
    },
    {
      command: 'node --import tsx tests/e2e/support/releaseServer.ts',
      url: 'http://127.0.0.1:4174/healthz',
      reuseExistingServer: !process.env.CI,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 8_000 },
    },
  ],
  projects: [
    { name: 'chromium', use: chromium, testIgnore: release },
    {
      name: 'release',
      testMatch: release,
      use: { ...chromium, baseURL: 'http://localhost:4174' },
    },
    { name: 'firefox', use: firefox, testIgnore: chromiumOnly },
    {
      name: 'webkit',
      use: devices['Desktop Safari'],
      testIgnore: chromiumOnly,
      grepInvert: /@microphone/,
    },
  ].filter(
    ({ name }) =>
      selection === 'all' || name === selection || (selection === 'chromium' && name === 'release'),
  ),
});
