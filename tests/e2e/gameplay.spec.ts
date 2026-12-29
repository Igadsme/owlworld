import { expect, test } from '@playwright/test';
import { correctAnswer } from './support/quiz';
import {
  enterSolo,
  hold,
  interact,
  nameSoloCharacter,
  onCampus,
  place,
  read,
  state,
  watchErrors,
} from './support/game';

test.describe('movement and camera', () => {
  test('loads a real WebGL scene without uncaught page errors', async ({ page }) => {
    const errors = watchErrors(page);
    await enterSolo(page);
    const canvas = page.locator('canvas.campus');
    expect(await canvas.evaluate((node) => (node as HTMLCanvasElement).width)).toBeGreaterThan(0);
    const stats = await page.evaluate(() => window.__owlworld!.stats());
    expect(stats.triangles).toBeGreaterThan(10_000);
    expect(errors).toEqual([]);
  });

  test('moves, sprints, jumps, lands, and prevents double jumping', async ({ page }) => {
    await enterSolo(page);
    const start = await state(page);
    await page.keyboard.down('KeyW');
    await expect.poll(async () => (await state(page)).movement).toBe('walking');
    await page.waitForTimeout(800);
    const walking = await state(page);
    await page.keyboard.up('KeyW');
    expect(walking.z).toBeLessThan(start.z);

    await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('KeyW');
    await expect.poll(async () => (await state(page)).movement).toBe('running');
    await page.waitForTimeout(500);
    const running = await state(page);
    await page.keyboard.up('KeyW');
    await page.keyboard.up('ShiftLeft');
    expect(running.z).toBeLessThan(walking.z);

    await expect.poll(async () => (await state(page)).movement).toBe('idle');
    const ground = (await state(page)).y;
    // Watch every frame of a jump with the key held, then hammered, and record the highest point.
    const peak = page.evaluate(async () => {
      const probe = document.querySelector<HTMLElement>('[data-testid="player-state"]')!;
      let highest = 0;
      let left = false;
      for (;;) {
        await new Promise(requestAnimationFrame);
        highest = Math.max(highest, Number(probe.dataset.playerY));
        if (probe.dataset.grounded === 'false') left = true;
        else if (left) return highest;
      }
    });
    await page.keyboard.down('Space');
    await expect.poll(async () => (await state(page)).grounded, { intervals: [30] }).toBe(false);
    await page.keyboard.up('Space');
    await page.keyboard.press('Space');
    await page.keyboard.press('Space');
    const highest = await peak;
    expect(highest).toBeGreaterThan(ground + 0.5);
    // A second jump in the air would go far beyond a single jump's 1.6 m.
    expect(highest).toBeLessThan(ground + 1.8);
    await expect.poll(async () => (await state(page)).grounded).toBe(true);
    expect((await state(page)).y).toBeCloseTo(ground, 1);
  });

  test('supports lateral and normalized diagonal movement', async ({ page }) => {
    await enterSolo(page);
    const start = await state(page);
    await hold(page, ['KeyA'], 700);
    await expect.poll(async () => (await state(page)).movement).toBe('idle');
    expect((await state(page)).x).toBeLessThan(start.x - 0.5);

    const travel = async (keys: string[]): Promise<number> => {
      await place(page, 'campus', [0, 0, 70]);
      return page.evaluate(async (codes) => {
        const store = window.__owlworld!.store;
        const send = (type: string): void =>
          codes.forEach((code) =>
            window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true })),
          );
        const probe = document.querySelector<HTMLElement>('[data-testid="player-state"]')!;
        const at = (): [number, number] => [
          Number(probe.dataset.playerX),
          Number(probe.dataset.playerZ),
        ];
        void store;
        send('keydown');
        await new Promise((resolve) => setTimeout(resolve, 600));
        const [x0, z0] = at();
        const t0 = performance.now();
        await new Promise((resolve) => setTimeout(resolve, 1500));
        const [x1, z1] = at();
        const seconds = (performance.now() - t0) / 1000;
        send('keyup');
        return Math.hypot(x1 - x0, z1 - z0) / seconds;
      }, keys);
    };
    const straight = await travel(['KeyW']);
    const diagonal = await travel(['KeyW', 'KeyD']);
    expect(straight).toBeGreaterThan(2);
    // Unnormalized input would be 41% faster on the diagonal.
    expect(diagonal / straight).toBeGreaterThan(0.75);
    expect(diagonal / straight).toBeLessThan(1.25);
  });

  test('collides with buildings and respects the campus edge', async ({ page }) => {
    await enterSolo(page);
    // The library's front wall, well to the side of its door.
    await place(page, 'campus', [12, 0, -27.5]);
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(2500);
    const wall = await state(page);
    await page.keyboard.up('KeyW');
    expect(wall.z).toBeLessThan(-28.5);
    expect(wall.z).toBeGreaterThan(-31);
    const bounds = 130;
    await place(page, 'campus', [0, 0, 112], Math.PI);
    await hold(page, ['ShiftLeft', 'KeyW'], 4000);
    const edge = await state(page);
    expect(Math.abs(edge.x)).toBeLessThan(bounds);
    expect(Math.abs(edge.z)).toBeLessThan(bounds);
    await hold(page, ['ShiftLeft', 'KeyW'], 1000);
    expect((await state(page)).z).toBeCloseTo(edge.z, 0);
  });

  test('camera follows, orbits, zooms, pauses, resumes, and resets', async ({ page }) => {
    await enterSolo(page);
    const start = await state(page);
    await hold(page, ['KeyW'], 700);
    const moved = await state(page);
    expect(moved.z).toBeLessThan(start.z);
    await page.mouse.move(500, 360);
    await page.mouse.down();
    await page.mouse.move(660, 360, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => (await state(page)).yaw).not.toBe(start.yaw);
    const distance = await read(page, (store) => store.settings.cameraDistance);
    await page.mouse.wheel(0, 240);
    await expect
      .poll(() => read(page, (store) => store.settings.cameraDistance))
      .toBeGreaterThan(distance);

    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Campus paused' })).toBeVisible();
    const paused = await state(page);
    await hold(page, ['KeyW'], 500);
    expect((await state(page)).z).toBe(paused.z);
    await page.getByRole('button', { name: 'Resume' }).click();
    await page.keyboard.press('KeyR');
    await expect.poll(async () => (await state(page)).z).toBeCloseTo(82, 0);
  });

  test('settings apply, persist, and resizing keeps the page usable', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByLabel('Graphics quality').selectOption('low');
    await page.getByRole('tab', { name: 'Comfort' }).click();
    await page.getByLabel('Larger text').check();
    await page.getByRole('button', { name: 'Close' }).click();
    await page.reload();
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByLabel('Graphics quality')).toHaveValue('low');
    await page.getByRole('tab', { name: 'Comfort' }).click();
    await expect(page.getByLabel('Larger text')).toBeChecked();
    await page.getByRole('button', { name: 'Close' }).click();
    await enterSolo(page);
    await expect(page.getByTestId('render-ready')).toHaveAttribute('data-graphics-quality', 'low');
    for (const size of [
      { width: 1440, height: 900 },
      { width: 1024, height: 640 },
    ]) {
      await page.setViewportSize(size);
      const fits = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      );
      expect(fits).toBe(true);
      await expect(page.getByRole('button', { name: 'Pause game' })).toBeInViewport();
    }
  });

  test('returning to the entrance and to the menu cleans up each visit', async ({ page }) => {
    const errors = watchErrors(page);
    await enterSolo(page);
    for (let visit = 0; visit < 2; visit += 1) {
      await place(page, 'campus', [0, 0, 40]);
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Go back to the entrance' }).click();
      await expect.poll(async () => (await state(page)).z).toBeCloseTo(82, 0);
      await expect(page.getByTestId('player-state')).toHaveCount(1);
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Return to menu' }).click();
      await expect(page.getByRole('heading', { name: 'OwlWorld' })).toBeVisible();
      await expect(page.getByTestId('player-state')).toHaveCount(0);
      await page.getByRole('button', { name: 'Play solo' }).click();
      await onCampus(page);
    }
    expect(errors).toEqual([]);
  });
});

test.describe('world', () => {
  test('enters a building, uses it, and walks back out', async ({ page }) => {
    await enterSolo(page);
    await place(page, 'campus', [46.4, 0, 8], -Math.PI / 2);
    await interact(page, 'Student Union');
    await expect.poll(async () => (await state(page)).zone).toBe('union');
    await expect(page.getByTestId('place')).toHaveText('Student Union');
    await place(page, 'union', [0, 0, 6]);
    await interact(page, 'Info desk');
    await expect(page.getByRole('dialog', { name: 'Info desk' })).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();
    await place(page, 'union', [0, 0, 11.6]);
    await interact(page, 'Campus');
    await expect.poll(async () => (await state(page)).zone).toBe('campus');
  });

  test('sits down, stands up, and opens an interior door', async ({ page }) => {
    await enterSolo(page);
    // Late evening, so that nobody sits near enough to be offered instead of the chair.
    await page.evaluate(() => window.__owlworld!.hour(23.5));
    await place(page, 'dining', [13.5, 0, -7.2]);
    await interact(page, /Open.*Kitchen/);
    await expect(page.getByTestId('prompt')).toContainText('Close');
    await place(page, 'founders', [-13.6, 0, -4.1]);
    await interact(page, /Sit/);
    await expect.poll(() => read(page, (store) => store.seated)).toBe(true);
    await page.keyboard.down('KeyS');
    await expect.poll(() => read(page, (store) => store.seated)).toBe(false);
    await page.keyboard.up('KeyS');
  });

  test('plays a minigame from the keyboard and earns feathers', async ({ page }) => {
    await enterSolo(page);
    await place(page, 'founders', [-5.6, 0, -7.6]);
    const before = await read(page, (store) => store.progress.feathers);
    await interact(page, 'Pop quiz podium');
    const quiz = page.getByRole('dialog', { name: /quiz/i });
    await expect(quiz).toBeVisible();

    while (await quiz.locator('h3').isVisible()) {
      const question = await quiz.locator('h3').innerText();
      await page.keyboard.press(String(correctAnswer(question) + 1));
      await expect(quiz.locator('h3', { hasText: question })).toHaveCount(0);
      if ((await page.getByTestId('minigame-score').count()) > 0) break;
    }
    await expect(page.getByTestId('minigame-score')).toHaveText('100');
    await page.getByRole('button', { name: 'Done' }).click();
    expect(await read(page, (store) => store.progress.feathers)).toBeGreaterThan(before);
  });
});

test.describe('failure handling', () => {
  test('recovers when the browser drops the graphics context', async ({ page }) => {
    await enterSolo(page);
    await page.evaluate(() => window.__owlworld!.loseContext(400));
    await expect(page.getByText('Redrawing the campus.')).toBeVisible();
    await expect(page.getByTestId('render-ready')).toHaveCount(1);
    const frame = (await state(page)).frame;
    await expect.poll(async () => (await state(page)).frame).toBeGreaterThan(frame);
  });

  test('explains itself when the scenery cannot be loaded, and can start again', async ({
    page,
  }) => {
    await page.route('**/*.glb', (route) => route.abort());
    await page.goto('/');
    await page.getByRole('button', { name: 'Play solo' }).click();
    await nameSoloCharacter(page);
    await expect(page.getByTestId('error-screen')).toContainText('could not be drawn');
    await page.unroute('**/*.glb');
    await page.getByRole('button', { name: 'Back to the menu' }).click();
    await page.getByRole('button', { name: 'Play solo' }).click();
    await onCampus(page);
  });

  test('tells people on unsupported browsers what to do', async ({ page }) => {
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string) {
        return kind.startsWith('webgl') ? null : original.call(this, kind as never);
      } as typeof original;
    });
    await page.goto('/');
    await expect(page.getByTestId('unsupported')).toContainText('WebGL 2');
    await expect(page.locator('canvas')).toHaveCount(0);
  });

  test('stays playable without a server and says so', async ({ page }) => {
    await page.route('**/api/**', (route) => route.abort());
    await page.goto('/');
    await expect(page.getByText('No multiplayer server answered')).toBeVisible();
    await page.getByRole('button', { name: 'Enter campus' }).click();
    await nameSoloCharacter(page);
    await onCampus(page);
    await expect(page.getByTestId('voice')).toHaveCount(0);
  });
});
