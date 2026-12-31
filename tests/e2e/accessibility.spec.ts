import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createPlayer, enterSolo, enterWorld, read, visitRowan } from './support/game';

/** WCAG 2.2 A and AA rules, contrast included. The 3D canvas has no text for axe to read. */
async function check(page: Page, screen: string): Promise<void> {
  // Contrast is measured on the finished screen, not halfway through a fade.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect
    .soft(
      violations.map(
        ({ id, nodes }) => `${screen}: ${id} ${nodes.map((n) => n.target).join(' | ')}`,
      ),
    )
    .toEqual([]);
}

const focused = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const node = document.activeElement as HTMLElement | null;
    return node?.getAttribute('aria-label') ?? node?.textContent ?? '';
  });

test('every menu screen passes WCAG AA checks', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Create an account' })).toBeVisible();
  await check(page, 'home');
  for (const [button, heading] of [
    ['Log in', 'Log in'],
    ['Create an account', 'Create an account'],
  ]) {
    await page.getByRole('button', { name: button, exact: true }).click();
    await expect(page.getByRole('heading', { name: heading })).toBeVisible();
    await page
      .getByRole('button', { name: /^(Log in|Create account)$/ })
      .first()
      .click();
    await expect(page.getByRole('alert').first()).toBeVisible();
    await check(page, `${button} with errors`);
    await page.goto('/');
  }
  await page.getByRole('button', { name: 'Credits' }).click();
  await check(page, 'credits');
});

test('every page of the character creator passes WCAG AA checks', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /solo/i }).click();
  for (const tab of ['Face and hair', 'Body', 'Clothes', 'Extras']) {
    await page.getByRole('tab', { name: tab }).click();
    await check(page, `creator, ${tab}`);
  }
});

test('the game and every panel pass WCAG AA checks', async ({ page }) => {
  test.setTimeout(150_000);
  await createPlayer(page);
  await enterWorld(page, 'Juniper');
  await check(page, 'in play');
  await page.keyboard.press('Enter');
  await check(page, 'chat');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
  await check(page, 'paused');
  await page.keyboard.press('Escape');

  const panels = [
    'map',
    'journal',
    'backpack',
    'social',
    'emotes',
    'settings',
    'account',
    'shop',
    'events',
    'wardrobe',
    'voice',
  ] as const;
  const apps = [
    null,
    'maps',
    'messages',
    'camera',
    'friends',
    'calendar',
    'shuttle',
    'weather',
    'settings',
  ] as const;
  for (const panel of panels) {
    await page.evaluate((name) => window.__owlworld!.store().openPanel(name), panel);
    const dialog = page.getByRole('dialog').first();
    await expect(dialog).toBeVisible();
    await check(page, panel);
    const tabs = await dialog.getByRole('tab').all();
    for (const tab of tabs.slice(1)) {
      await tab.click();
      await check(page, `${panel}, ${await tab.innerText()}`);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  }
  for (const phoneApp of apps) {
    await page.evaluate(
      (app) => window.__owlworld!.store().set({ panel: 'phone', phoneApp: app }),
      phoneApp,
    );
    await expect(page.getByTestId('phone')).toBeVisible();
    await check(page, `phone, ${phoneApp ?? 'home'}`);
    for (const tab of (await page.getByRole('tab').all()).slice(1)) {
      await tab.click();
      await check(page, `phone, ${await tab.innerText()}`);
    }
  }
});

test('a whole visit works from the keyboard alone', async ({ page }) => {
  await enterSolo(page);
  await visitRowan(page);
  await expect(page.getByTestId('prompt')).toContainText('Rowan');
  await page.keyboard.press('KeyE');
  const talk = page.getByRole('dialog');
  await expect(talk).toBeVisible();
  await page.keyboard.press('1');
  await expect(page.getByTestId('quest-note')).toContainText('Campus Orientation');
  await page.keyboard.press('Escape');
  await expect(talk).toBeHidden();

  await page.keyboard.press('Escape');
  expect(await focused(page)).toBe('Resume');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('game-phase')).toHaveAttribute('data-phase', 'PLAYING');

  // Focus enters a dialog, cannot leave it with Tab, and returns to where it was.
  await page.getByRole('button', { name: /^Journal/ }).focus();
  await page.keyboard.press('Enter');
  const journal = page.getByRole('dialog', { name: 'Journal' });
  await expect(journal).toBeVisible();
  for (let i = 0; i < 25; i += 1) {
    await page.keyboard.press('Tab');
    expect(await journal.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(journal).toBeHidden();
  expect(await focused(page)).toContain('Journal');
});

test('reduced motion is respected from the first visit', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  await enterSolo(page);
  expect(await read(page, (store) => store.settings.reducedMotion)).toBe(true);
  const longest = await page.evaluate(() => {
    let max = 0;
    for (const node of document.querySelectorAll('*')) {
      const style = getComputedStyle(node);
      for (const value of [style.animationDuration, style.transitionDuration])
        for (const part of value.split(','))
          max = Math.max(max, parseFloat(part) * (part.includes('ms') ? 1 : 1000));
    }
    return max;
  });
  expect(longest).toBeLessThanOrEqual(1);
  await context.close();
});

test('stays usable with large text at 200 percent zoom', async ({ browser }) => {
  // A 1280 pixel window at 200 percent zoom lays out like 640.
  const context = await browser.newContext({ viewport: { width: 640, height: 480 } });
  const page = await context.newPage();
  await enterSolo(page);
  await page.evaluate(() => window.__owlworld!.store().updateSettings({ largeText: true }));
  await page.evaluate(() => window.__owlworld!.store().openPanel('settings'));
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await dialog.getByRole('button', { name: 'Reset all settings' }).scrollIntoViewIfNeeded();
  await expect(dialog.getByRole('button', { name: 'Reset all settings' })).toBeInViewport();
  await context.close();
});
