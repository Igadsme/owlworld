import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { DEFAULT_APPEARANCE } from '../../shared/core/appearance';
import { PASSWORD, uniqueName } from './support/game';

/** Against the production bundles of both client and server, running with NODE_ENV=production. */
const ORIGIN = 'http://localhost:4174';

test('the shipped files contain no test controls', () => {
  const files = ['dist', 'server/dist'].flatMap((directory) =>
    (fs.readdirSync(directory, { recursive: true }) as string[])
      .filter((file) => /\.(js|html|css)$/.test(file))
      .map((file) => path.join(directory, file)),
  );
  expect(files.length).toBeGreaterThan(3);
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    for (const marker of ['__owlworld', '__test', 'player-state', 'render-ready', '__TEST_HOOKS__'])
      expect(source.includes(marker), `${file} contains ${marker}`).toBe(false);
  }
});

test('production serves a playable game with no test routes and strict headers', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  const home = await page.goto('/');
  const headers = home?.headers() ?? {};
  expect(headers['content-security-policy']).toContain("script-src 'self' 'wasm-unsafe-eval'");
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['x-content-type-options']).toBe('nosniff');

  const name = uniqueName('Prod');
  const post = (url: string, data: object) =>
    page.request.post(ORIGIN + url, { headers: { origin: ORIGIN }, data });
  const account = {
    email: `${name.toLowerCase()}@example.test`,
    username: name,
    password: PASSWORD,
  };
  expect((await post('/api/auth/register', account)).status()).toBe(201);
  expect((await post('/api/characters', { name, appearance: DEFAULT_APPEARANCE })).status()).toBe(
    201,
  );
  const place = { id: 'x', zone: 'kennesaw', position: [0, 0, 0] };
  expect((await post('/__test/place', place)).status()).toBe(404);

  await page.goto('/');
  await page.getByRole('button', { name: 'Enter campus' }).click();
  await page.getByRole('button', { name: /^Maple/ }).click();
  await expect(page.getByTestId('game-phase')).toHaveAttribute('data-phase', 'PLAYING', {
    timeout: 30_000,
  });
  await expect(page.getByTestId('place')).toBeVisible();
  expect(await page.evaluate(() => Object.keys(window).filter((key) => /owl/i.test(key)))).toEqual(
    [],
  );
  await page.keyboard.press('F3');
  await expect(page.locator('.debug')).toHaveCount(0);
  expect(errors).toEqual([]);
});
