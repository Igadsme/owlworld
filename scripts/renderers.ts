import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import config from '../playwright.config';

/**
 * Compares the script time of WebGL and WebGPU in three.js on this computer.
 *
 *   npm run renderers
 */
const server = await createServer({
  server: { port: 0 },
  logLevel: 'error',
  optimizeDeps: { entries: ['tests/studio/renderers.ts'] },
});
await server.listen();
const options = config.projects?.[0].use?.launchOptions;
const browser = await chromium.launch({
  ...options,
  args: [
    ...(options?.args ?? []),
    '--enable-unsafe-webgpu',
    '--enable-features=Vulkan',
    '--use-webgpu-adapter=swiftshader',
  ],
});
const page = await browser.newPage();
page.on('console', (message) => {
  if (message.type() !== 'debug') console.error(message.text().slice(0, 300));
});
page.on('pageerror', (error) => console.error(error.message));
await page.goto(`${server.resolvedUrls!.local[0]}tests/studio/renderers.html`);
const result = await page.waitForFunction(() => window.renderers, undefined, { timeout: 100_000 });
console.log(JSON.stringify(await result.jsonValue(), null, 2));
await browser.close();
await server.close();
