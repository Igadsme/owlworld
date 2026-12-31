import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import config from '../playwright.config';
import type { Front } from '../tests/studio/fronts';

/**
 * Photographs buildings on their own, in a few seconds, to compare them with pictures of the real ones.
 *
 *   npm run fronts -- out.jpg kennesaw/summit-ii:270:60 marietta/crawford-lab:20:45:4:10,-20
 *
 * After the building: the side of the compass to look from, metres away, metres above the ground
 * floor, and an aim east and south of the middle.
 */
const [out, ...wanted] = process.argv.slice(2);
if (wanted.length === 0) throw new Error('Say where the picture goes and which buildings to take.');
const views = wanted.map((text): Front => {
  const [key, from = '180', distance = '50', height, aim] = text.split(':');
  return {
    key,
    from: Number(from),
    distance: Number(distance),
    ...(height ? { height: Number(height) } : {}),
    ...(aim ? { aim: aim.split(',').map(Number) as [number, number] } : {}),
  };
});
const columns = views.length > 1 ? 2 : 1;
const cell: [number, number] = [900, 520];
const server = await createServer({
  server: { port: 0 },
  logLevel: 'error',
  optimizeDeps: { entries: ['tests/studio/fronts.ts'] },
});
await server.listen();
const browser = await chromium.launch(config.projects?.[0].use?.launchOptions);
const page = await browser.newPage({
  viewport: { width: columns * cell[0], height: Math.ceil(views.length / columns) * cell[1] },
});
page.on('pageerror', (error) => console.error(error.message));
page.on('console', (message) => {
  if (message.type() === 'error') console.error(message.text().slice(0, 400));
});
await page.addInitScript(`window.fronts = ${JSON.stringify({ views, columns, cell })}`);
await page.goto(`${server.resolvedUrls!.local[0]}tests/studio/fronts.html`);
await page.waitForSelector('body[data-ready=true]', { timeout: 120_000 });
await page.screenshot(out.endsWith('.jpg') ? { path: out, quality: 86 } : { path: out });
await browser.close();
await server.close();
