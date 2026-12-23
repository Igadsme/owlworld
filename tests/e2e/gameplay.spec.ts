import { test, expect, type Page } from '@playwright/test';

type PlayerState = {
  x: number;
  y: number;
  z: number;
  movement: string;
  grounded: boolean;
  yaw: number;
  frame: number;
  velocityY: number;
};

async function state(page: Page): Promise<PlayerState> {
  return page.locator('[data-testid="player-state"]').evaluate((element) => ({
    x: Number(element.getAttribute('data-player-x')),
    y: Number(element.getAttribute('data-player-y')),
    z: Number(element.getAttribute('data-player-z')),
    movement: element.getAttribute('data-movement-state') ?? '',
    grounded: element.getAttribute('data-grounded') === 'true',
    yaw: Number(element.getAttribute('data-camera-yaw')),
    frame: Number(element.getAttribute('data-frame')),
    velocityY: Number(element.getAttribute('data-velocity-y')),
  }));
}

async function startGame(page: Page): Promise<void> {
  await page.goto('/?test=1');
  await expect(page.getByRole('heading', { name: /owlworld/i })).toBeVisible();
  await page.getByRole('button', { name: /enter campus/i }).click();
  await expect(page.locator('canvas[aria-label="OwlWorld 3D campus"]')).toBeVisible();
  await expect(page.getByTestId('render-ready')).toHaveCount(1);
  await page.locator('canvas').click();
}

test.describe('M1 gameplay acceptance', () => {
  test('loads a real WebGL scene without uncaught page errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await startGame(page);
    expect(
      await page.locator('canvas').evaluate((canvas) => (canvas as HTMLCanvasElement).width),
    ).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('moves, sprints, jumps, lands, and prevents double jumping', async ({ page }) => {
    await startGame(page);
    const start = await state(page);
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(500);
    const walking = await state(page);
    await page.keyboard.up('KeyW');
    expect(walking.z).toBeLessThan(start.z);
    expect(walking.movement).toBe('walking');

    await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(500);
    const running = await state(page);
    await page.keyboard.up('KeyW');
    await page.keyboard.up('ShiftLeft');
    expect(running.movement).toBe('running');
    expect(running.z).toBeLessThan(walking.z);

    await page.keyboard.down('Space');
    await expect.poll(async () => (await state(page)).grounded, { timeout: 8_000 }).toBe(false);
    const airborne = await state(page);
    expect(airborne.y).toBeGreaterThan(start.y);
    await page.keyboard.up('Space');
    await page.keyboard.press('Space');
    expect((await state(page)).velocityY).toBeLessThan(8);
    await expect.poll(async () => (await state(page)).grounded, { timeout: 8_000 }).toBe(true);
    expect((await state(page)).y).toBeCloseTo(start.y, 1);
  });

  test('supports lateral and normalized diagonal movement', async ({ page }) => {
    await startGame(page);
    const start = await state(page);
    await page.keyboard.down('KeyA');
    await page.waitForTimeout(500);
    const left = await state(page);
    await page.keyboard.up('KeyA');
    expect(left.x).toBeLessThan(start.x);
    await page.keyboard.down('KeyR');
    await page.waitForTimeout(250);
    await page.keyboard.up('KeyR');
    await page.waitForTimeout(250);
    const reset = await state(page);
    await page.keyboard.down('KeyW');
    await page.keyboard.down('KeyD');
    await page.waitForTimeout(500);
    const diagonal = await state(page);
    await page.keyboard.up('KeyW');
    await page.keyboard.up('KeyD');
    const diagonalDistance = Math.hypot(diagonal.x - reset.x, diagonal.z - reset.z);
    expect(diagonalDistance).toBeLessThan(4.5);
    expect(diagonalDistance).toBeGreaterThan(0.5);
  });

  test('collides with the central building and respects boundaries', async ({ page }) => {
    await startGame(page);
    await page.evaluate(() => window.__owlworldTeleport?.(0, 1.1, -18));
    await page.waitForTimeout(250);
    await page.keyboard.down('KeyW');
    await expect.poll(async () => (await state(page)).z, { timeout: 10_000 }).toBeLessThan(-20);
    await page.keyboard.up('KeyW');
    const stopped = await state(page);
    expect(stopped.z).toBeGreaterThan(-23);
    await page.keyboard.down('KeyD');
    await page.waitForTimeout(2_000);
    await page.keyboard.up('KeyD');
    expect(Math.abs((await state(page)).x)).toBeLessThan(41);
  });

  test('camera follows, orbits with mouse, pauses, resumes, and resets', async ({ page }) => {
    await startGame(page);
    const start = await state(page);
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(500);
    await page.keyboard.up('KeyW');
    const moved = await state(page);
    expect(moved.z).toBeLessThan(start.z);
    await page.mouse.move(640, 360);
    await page.mouse.down();
    await page.mouse.move(800, 360, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => (await state(page)).yaw, { timeout: 5_000 }).not.toBe(start.yaw);

    await page.keyboard.press('Escape');
    await expect(page.getByText('CAMPUS PAUSED')).toBeVisible();
    const paused = await state(page);
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(500);
    await page.keyboard.up('KeyW');
    expect((await state(page)).z).toBe(paused.z);
    await page.getByRole('button', { name: /resume/i }).click();
    await page.locator('canvas').click();
    await page.keyboard.press('r');
    await expect
      .poll(async () => (await state(page)).z, { timeout: 5_000 })
      .toBeGreaterThanOrEqual(17.5);
  });

  test('settings apply, persist, and desktop resizing remains usable', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /^settings$/i }).click();
    await page.locator('select').selectOption('low');
    await page.getByRole('button', { name: /close/i }).click();
    await page.reload();
    await page.getByRole('button', { name: /^settings$/i }).click();
    await expect(page.locator('select')).toHaveValue('low');
    await page.getByRole('button', { name: /close/i }).click();
    await page.getByRole('button', { name: /enter campus/i }).click();
    await expect(page.locator('[data-testid="render-ready"]')).toHaveCount(1);
    await expect(page.getByTestId('render-ready')).toHaveAttribute('data-graphics-quality', 'low');
    await expect(page.locator('[data-testid="player-state"]')).toHaveAttribute(
      'data-frame',
      /[1-9]/,
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });

  test('restart and return-to-menu clean up gameplay sessions', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await startGame(page);
    for (let i = 0; i < 3; i += 1) {
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: /restart demo/i }).click();
      await expect(page.locator('[data-testid="player-state"]')).toHaveCount(1);
      await page.locator('canvas').click();
    }
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /return to menu/i }).click();
    await expect(page.getByRole('heading', { name: /owlworld/i })).toBeVisible();
    expect(errors).toEqual([]);
  });
});
