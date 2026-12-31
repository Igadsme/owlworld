import fs from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import config from '../playwright.config';
import type { Figure } from '../tests/studio/studio';

/**
 * Photographs figures against a plain background, to judge people and their movement.
 *
 *   npm run studio -- out.png sheet.json
 *
 * The sheet is `{ "columns": 4, "cell": [320, 480], "figures": [{ "look": {…}, "clip": "walking" }] }`.
 */
const [out, sheet] = process.argv.slice(2);
if (!sheet) throw new Error('Say where the picture goes and which sheet to take.');
const wanted = JSON.parse(fs.readFileSync(sheet, 'utf8')) as {
  figures: Figure[];
  columns: number;
  cell: [number, number];
  still?: boolean;
};
const server = await createServer({
  server: { port: 0 },
  logLevel: 'error',
  optimizeDeps: { entries: [] },
});
await server.listen();
const browser = await chromium.launch(config.projects?.[0].use?.launchOptions);
const width = wanted.columns * wanted.cell[0];
const height = Math.ceil(wanted.figures.length / wanted.columns) * wanted.cell[1];
const page = await browser.newPage({ viewport: { width, height } });
page.on('pageerror', (error) => console.error(error.message));
page.on('console', (message) => {
  if (message.type() === 'error') console.error(message.text());
});
await page.addInitScript(`window.sheet = ${JSON.stringify(wanted)}`);
await page.goto(`${server.resolvedUrls!.local[0]}tests/studio/index.html`);
await page.waitForSelector('body[data-ready=true]', { timeout: 120_000 });
await page.screenshot(out.endsWith('.jpg') ? { path: out, quality: 84 } : { path: out });
await browser.close();
await server.close();
