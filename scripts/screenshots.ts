import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { chromium, type Page } from '@playwright/test';
import config from '../playwright.config';
import type { ZoneId } from '../shared/world/types';
import { LIBRARY, UNION } from '../tests/support/places';
import { createPlayer, enterWorld, onCampus, ORIGIN, place } from '../tests/e2e/support/game';

/** Takes the pictures in docs/images from the test build. `npm run screenshots [name...]` */
const OUT = process.env.SCREENSHOT_DIR ?? 'docs/images';
const wanted = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });

const server = spawn(process.execPath, ['--import', 'tsx', 'tests/e2e/support/server.ts'], {
  stdio: 'inherit',
});
const browser = await chromium.launch(config.projects?.[0].use?.launchOptions);
const open = async (): Promise<Page> => {
  const context = await browser.newContext({
    baseURL: ORIGIN,
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 2,
  });
  return context.newPage();
};
const shoot = async (page: Page, name: string): Promise<void> => {
  if (wanted.length > 0 && !wanted.includes(name)) return;
  await page.waitForTimeout(1500);
  await page.screenshot({
    path: `${OUT}/${name}.jpg`,
    type: 'jpeg',
    quality: 72,
    timeout: 90_000,
  });
  console.log(name);
};
/** Full quality, whatever this machine would choose for itself. */
const best = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    const store = window.__owlworld!.store();
    store.applyPreset('high');
    store.updateSettings({ dynamicResolution: false });
  });
  await onCampus(page);
  await page.waitForFunction(() => (window.__owlworld!.stats().props ?? 0) > 0);
};
const scene = async (
  page: Page,
  zone: ZoneId,
  position: [number, number, number],
  look: [number, number],
  hour?: number,
): Promise<void> => {
  if (hour !== undefined) await page.evaluate((h) => window.__owlworld!.hour(h), hour);
  await place(page, zone, position, look[0]);
  await page.evaluate(([yaw, pitch]) => window.__owlworld!.look(yaw, pitch), look);
};
const panel = async (page: Page, name: 'map' | 'journal' | 'social' | null): Promise<void> => {
  await page.evaluate((which) => window.__owlworld!.store().openPanel(which), name);
};

try {
  for (;;) {
    if (
      await fetch(`${ORIGIN}/readyz`).then(
        ({ ok }) => ok,
        () => false,
      )
    )
      break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  const page = await open();
  await page.goto(ORIGIN);
  await page.getByRole('button', { name: 'Create an account' }).waitFor();
  await shoot(page, 'menu');
  await page.getByRole('button', { name: 'Play solo' }).click();
  await page.getByLabel('Character name').fill('Juniper');
  await page.getByRole('button', { name: 'Surprise me' }).click();
  await shoot(page, 'creator');

  const { name } = await createPlayer(page, 'Marlow');
  await enterWorld(page, 'Maple');
  await best(page);
  await page.evaluate(() => window.__owlworld!.weather('clear'));
  await scene(page, 'kennesaw', [44, 0, -4], [1.35, 0.12], 10);
  await shoot(page, 'campus');
  await scene(page, 'marietta', [47.5, 0, -236], [0.2, 0.1], 18.7);
  await shoot(page, 'sunset');
  await scene(page, LIBRARY, [0, 0, -3], [0.25, 0.2], 14);
  await shoot(page, 'library');
  await scene(page, UNION, [0, 0, -3], [0.35, 0.2]);
  await shoot(page, 'union');
  await scene(page, 'kennesaw', [36, 0, -0.6], [0, 0.2], 10);
  await panel(page, 'map');
  await shoot(page, 'map');
  await panel(page, null);
  await page.keyboard.press('KeyE');
  await page.getByRole('dialog').waitFor();
  await shoot(page, 'dialogue');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await page.keyboard.press('Escape');
  await shoot(page, 'pause');
  await page.keyboard.press('Escape');
  // Two full-quality pages at once are more than a machine without a graphics card can draw.
  await page.evaluate(() => window.__owlworld!.store().applyPreset('low'));
  await onCampus(page);
  const guest = await open();
  await createPlayer(guest, 'Wren');
  await enterWorld(guest, 'Maple');
  await place(guest, 'kennesaw', [38, 0, -1.5]);
  await panel(page, 'social');
  await page.getByRole('dialog').getByText('Wren').first().waitFor();
  await shoot(page, 'social');
  await guest.context().close();
  await fetch(`${ORIGIN}/__test/role`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: name, role: 'admin' }),
  });
  await page.goto(ORIGIN);
  await page.getByRole('button', { name: 'Campus office' }).click();
  await page.getByText('Up for').waitFor();
  await shoot(page, 'admin');
} finally {
  await browser.close();
  server.kill('SIGTERM');
}
