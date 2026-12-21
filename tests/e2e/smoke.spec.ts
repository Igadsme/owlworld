import { test, expect } from '@playwright/test';

test('main menu and gameplay shell work', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /owlworld/i })).toBeVisible();
  await page.getByRole('button', { name: /enter campus/i }).click();
  await expect(page.locator('canvas')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('CAMPUS PAUSED')).toBeVisible();
  await page.getByRole('button', { name: /resume/i }).click();
  await page.getByRole('button', { name: /pause game/i }).click();
  await page.getByRole('button', { name: /return to menu/i }).click();
  await expect(page.getByRole('heading', { name: /owlworld/i })).toBeVisible();
});
