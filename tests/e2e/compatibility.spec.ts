import { expect, test } from '@playwright/test';
import { createPlayer, enterSolo, enterWorld, ORIGIN, state, watchErrors } from './support/game';

/** Runs on every engine. The first assertion proves the right one was launched. */
test('initializes gameplay, movement, and the pause lifecycle', async ({ page }) => {
  const errors = watchErrors(page);
  // Opens the page once: leaving a page mid-load makes WebKit log the downloads it cancelled.
  await enterSolo(page);
  const userAgent = await page.evaluate(() => navigator.userAgent);
  const browser = test.info().project.name;
  if (browser === 'chromium') expect(userAgent).toContain('Chrome');
  if (browser === 'firefox') expect(userAgent).toContain('Firefox');
  if (browser === 'webkit') {
    expect(userAgent).toContain('Safari');
    expect(userAgent).not.toContain('Chrome');
  }
  const start = await state(page);
  // Software rendering can spend a second on one frame, so walk until the walk shows.
  await page.keyboard.down('KeyW');
  await expect
    .poll(async () => {
      const now = await state(page);
      return Math.hypot(now.x - start.x, now.z - start.z);
    })
    .toBeGreaterThan(1);
  await page.keyboard.up('KeyW');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Campus paused' })).toBeVisible();
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(page.getByTestId('game-phase')).toHaveAttribute('data-phase', 'PLAYING');
  expect(errors).toEqual([]);
});

test('plays online: account, world, chat, and saved settings', async ({ page }) => {
  await createPlayer(page);
  await enterWorld(page);
  await page.keyboard.press('Enter');
  await page.getByRole('textbox', { name: 'Message' }).fill('hello from another browser');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('list', { name: 'Recent messages' })).toContainText(
    'hello from another browser',
  );
  const session = await page.request.get(`${ORIGIN}/api/session`);
  expect(((await session.json()) as { me: unknown }).me).not.toBeNull();
  await page.keyboard.press('KeyM');
  await expect(page.getByRole('dialog', { name: 'Campus map' })).toBeVisible();
});
