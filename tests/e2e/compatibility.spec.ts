import { test, expect } from '@playwright/test';

test('browser compatibility smoke initializes gameplay and pause lifecycle', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  const userAgent = await page.evaluate(() => navigator.userAgent);
  const browser = test.info().project.name;
  if (browser === 'chromium') expect(userAgent).toContain('Chrome');
  if (browser === 'firefox') expect(userAgent).toContain('Firefox');
  if (browser === 'webkit') {
    expect(userAgent).toContain('Safari');
    expect(userAgent).not.toContain('Chrome');
  }
  await expect(page.getByRole('heading', { name: /owlworld/i })).toBeVisible();
  await page.getByRole('button', { name: /enter campus/i }).click();
  await expect(page.locator('canvas[aria-label="OwlWorld 3D campus"]')).toBeVisible();
  await expect(page.getByTestId('render-ready')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByText('CAMPUS PAUSED')).toBeVisible();
  await page.getByRole('button', { name: /resume/i }).click();
  await expect(page.getByTestId('game-phase')).toHaveAttribute('data-phase', 'PLAYING');
  expect(errors).toEqual([]);
});
