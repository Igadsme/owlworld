import { expect, test, type Page } from '@playwright/test';
import { getCampus } from '../../shared/world/campus';
import { COMMONS, LAB, UNION } from '../support/places';
import { correctAnswer } from './support/quiz';
import {
  enterSolo,
  hold,
  interact,
  nameSoloCharacter,
  onCampus,
  place,
  read,
  standBy,
  state,
  watchErrors,
} from './support/game';

/** A long clear stretch of lawn with nothing to bump into. */
const OPEN: [number, number, number] = [104, 0, 30];
const fromSpawn = async (page: Page): Promise<number> => {
  const [x, z] = getCampus('kennesaw').anchors.spawn;
  const at = await state(page);
  return Math.hypot(at.x - x, at.z - z);
};

test.describe('movement and camera', () => {
  test('loads a real WebGL scene without uncaught page errors', async ({ page }) => {
    const errors = watchErrors(page);
    await enterSolo(page);
    const canvas = page.locator('canvas.campus');
    expect(await canvas.evaluate((node) => (node as HTMLCanvasElement).width)).toBeGreaterThan(0);
    const stats = await page.evaluate(() => window.__owlworld!.stats());
    expect(stats.triangles).toBeGreaterThan(10_000);
    // What one frame may cost on the lowest quality, which has to run without a graphics card.
    await expect
      .poll(async () => (await page.evaluate(() => window.__owlworld!.stats())).drawCalls ?? 0)
      .toBeGreaterThan(0);
    const cost = await page.evaluate(() => window.__owlworld!.stats());
    expect(cost.drawCalls).toBeLessThan(500);
    expect(cost.triangles).toBeLessThan(800_000);
    expect(errors).toEqual([]);
  });

  test('moves, sprints, jumps, lands, and prevents double jumping', async ({ page }) => {
    await enterSolo(page);
    await place(page, 'kennesaw', OPEN);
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
        // Leaves a mark, because a stalled machine can miss the half second in the air.
        if (probe.dataset.grounded === 'false') {
          left = true;
          document.body.dataset.jumped = 'yes';
        } else if (left) return highest;
      }
    });
    await page.keyboard.down('Space');
    await expect(page.locator('body')).toHaveAttribute('data-jumped', 'yes');
    await page.keyboard.up('Space');
    await page.keyboard.press('Space');
    await page.keyboard.press('Space');
    const highest = await peak;
    expect(highest).toBeGreaterThan(ground + 0.5);
    // A second jump in the air would go far beyond a single jump's 1.6 m.
    expect(highest).toBeLessThan(ground + 1.8);
    await expect.poll(async () => (await state(page)).grounded).toBe(true);
    // The body is drawn easing onto the ground for the rest of the tick it landed in.
    await expect.poll(async () => (await state(page)).y).toBeCloseTo(ground, 1);
  });

  test('supports lateral and normalized diagonal movement', async ({ page }) => {
    await enterSolo(page);
    await place(page, 'kennesaw', OPEN);
    const start = await state(page);
    await hold(page, ['KeyA'], 700);
    await expect.poll(async () => (await state(page)).movement).toBe('idle');
    expect((await state(page)).x).toBeLessThan(start.x - 0.5);

    // The body's own top speed, so that a slow machine or an uneven clock changes nothing.
    const topSpeed = async (keys: string[]): Promise<number> => {
      await place(page, 'kennesaw', OPEN);
      for (const key of keys) await page.keyboard.down(key);
      const top = await page.evaluate(async () => {
        const probe = document.querySelector<HTMLElement>('[data-testid="player-state"]')!;
        // However long it takes to get going: until it has not gone any faster for a while.
        let until = performance.now() + 15_000;
        let fastest = 0;
        while (performance.now() < until) {
          await new Promise(requestAnimationFrame);
          const speed = Number(probe.dataset.speed);
          if (speed <= fastest) continue;
          fastest = speed;
          until = performance.now() + 1500;
        }
        return fastest;
      });
      for (const key of keys) await page.keyboard.up(key);
      return top;
    };
    const straight = await topSpeed(['KeyW']);
    const diagonal = await topSpeed(['KeyW', 'KeyD']);
    expect(straight).toBeGreaterThan(2);
    // Unnormalized input would be 41% faster on the diagonal.
    expect(diagonal / straight).toBeGreaterThan(0.95);
    expect(diagonal / straight).toBeLessThan(1.05);
  });

  test('collides with buildings and respects the campus edge', async ({ page }) => {
    await enterSolo(page);
    // The library's front wall, well to the side of its door.
    const { door } = getCampus('kennesaw').buildings.find(({ id }) => id === 'sturgis-library')!;
    const facing = Math.atan2(door.nx, door.nz);
    const at = (out: number): [number, number, number] => [
      door.x + door.nx * out + door.nz * 6,
      0,
      door.z + door.nz * out - door.nx * 6,
    ];
    const outside = async (): Promise<number> => {
      const { x, z } = await state(page);
      return (x - door.x) * door.nx + (z - door.z) * door.nz;
    };
    await place(page, 'kennesaw', at(3), facing);
    await page.keyboard.down('KeyW');
    await expect.poll(outside, { timeout: 20_000 }).toBeLessThan(2);
    await page.waitForTimeout(1500);
    await page.keyboard.up('KeyW');
    expect(await outside()).toBeLessThan(2);
    expect(await outside()).toBeGreaterThan(0);

    const { bounds } = getCampus('kennesaw');
    // Software rendering on a busy runner can take most of a minute over these few metres.
    test.setTimeout(150_000);
    await place(page, 'kennesaw', [bounds.maxX - 12, 0, 0], -Math.PI / 2);
    // How long the last metres take depends on the computer, so run until there is no going on.
    await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('KeyW');
    await expect
      .poll(async () => (await state(page)).x, { timeout: 75_000 })
      .toBeGreaterThan(bounds.maxX - 6);
    let edge = (await state(page)).x;
    await expect
      .poll(
        async () => {
          const before = edge;
          await page.waitForTimeout(1000);
          edge = (await state(page)).x;
          return edge - before;
        },
        { timeout: 30_000 },
      )
      .toBeLessThan(0.05);
    await page.waitForTimeout(1000);
    await page.keyboard.up('KeyW');
    await page.keyboard.up('ShiftLeft');
    expect(edge).toBeLessThan(bounds.maxX);
    expect((await state(page)).x).toBeCloseTo(edge, 0);
  });

  test('camera follows, orbits, zooms, pauses, resumes, and resets', async ({ page }) => {
    await enterSolo(page);
    await place(page, 'kennesaw', OPEN);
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
    await expect.poll(() => fromSpawn(page)).toBeLessThan(3);
  });

  test('first person, photo mode, and a key of your own', async ({ page }) => {
    await enterSolo(page);
    const store = <T>(read: string): Promise<T> =>
      page.evaluate(
        (key) =>
          (window.__owlworld!.store().settings as unknown as Record<string, unknown>)[key] as T,
        read,
      );
    await page.keyboard.press('KeyO');
    await expect.poll(() => store('cameraView')).toBe('first');
    await page.keyboard.press('KeyO');
    await expect.poll(() => store('cameraView')).toBe('third');

    await page.evaluate(() => window.__owlworld!.store().set({ photo: { drift: false, fov: 40 } }));
    await expect(page.getByTestId('photo-mode')).toBeVisible();
    await expect(page.getByTestId('hud')).toHaveCount(0);
    const saved = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Take picture' }).click();
    expect((await saved).suggestedFilename()).toMatch(/^owlworld-.*\.png$/);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('photo-mode')).toHaveCount(0);
    await expect(page.getByTestId('hud')).toBeAttached();

    await page.evaluate(() =>
      window.__owlworld!.store().set({ panel: 'settings', settingsTab: 'controls' }),
    );
    await page.getByRole('button', { name: /^Walk forward/ }).click();
    await page.keyboard.press('KeyI');
    await expect(page.getByRole('button', { name: /^Walk forward/ })).toContainText('I');
    await page.keyboard.press('Escape');
    const start = await state(page);
    await page.keyboard.down('KeyI');
    await expect
      .poll(async () => {
        const now = await state(page);
        return Math.hypot(now.x - start.x, now.z - start.z);
      })
      .toBeGreaterThan(0.5);
    await page.keyboard.up('KeyI');
  });

  test('takes a selfie that is kept on the phone after a reload', async ({ page }) => {
    await enterSolo(page);
    await page.keyboard.press('KeyY');
    const phone = page.getByTestId('phone');
    await expect(phone).toBeVisible();
    await phone.getByRole('button', { name: 'Camera' }).click();
    await phone.getByRole('button', { name: 'Selfie' }).click();
    await page.getByRole('tab', { name: 'Camera' }).click();
    await expect(page.getByRole('switch', { name: /camera on yourself/ })).toBeChecked();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Take picture' }).click();
    expect((await download).suggestedFilename()).toMatch(/^owlworld-.*\.png$/);
    await expect(page.getByText('Picture saved')).toBeVisible();
    await page.reload();
    await enterSolo(page);
    await page.keyboard.press('KeyY');
    await phone.getByRole('button', { name: 'Camera' }).click();
    await phone.getByRole('button', { name: /^Picture from/ }).click();
    await expect(phone.getByRole('img', { name: /^Taken at/ })).toBeVisible();
    // The frame is there a moment before the picture in it has been read.
    await expect
      .poll(() =>
        phone.getByRole('img').evaluate((node) => (node as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(300);
    await phone.getByRole('button', { name: 'Delete' }).click();
    await phone.getByRole('button', { name: 'Yes' }).click();
    await expect(phone).toContainText('Pictures you take show up here.');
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
    // The best-looking everyday setting has to draw in every browser, however slowly.
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByLabel('Graphics quality').selectOption('high');
    await expect(page.getByTestId('render-ready')).toHaveAttribute(
      'data-graphics-quality',
      'high',
      { timeout: 60_000 },
    );
  });

  test('returning to the plaza and to the menu cleans up each visit', async ({ page }) => {
    const errors = watchErrors(page);
    await enterSolo(page);
    for (let visit = 0; visit < 2; visit += 1) {
      await place(page, 'kennesaw', OPEN);
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Go back to the plaza' }).click();
      await expect.poll(() => fromSpawn(page)).toBeLessThan(3);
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
    await standBy(page, 'kennesaw', (item) => item.id === 'enter:carmichael-student-center');
    await interact(page, 'Carmichael Student Center');
    await expect.poll(async () => (await state(page)).zone).toBe(UNION);
    await expect(page.getByTestId('place')).toHaveText('Carmichael Student Center');
    const desk = await standBy(page, UNION, (item) => item.tag === 'info-desk');
    await interact(page, desk.label);
    await expect(page.getByRole('dialog', { name: desk.label })).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();
    const exit = await standBy(page, UNION, (item) => item.kind === 'exit');
    await interact(page, exit.label);
    await expect.poll(async () => (await state(page)).zone).toBe('kennesaw');
  });

  test('takes the lift upstairs and the shuttle to the other campus', async ({ page }) => {
    const errors = watchErrors(page);
    await enterSolo(page);
    await standBy(page, UNION, (item) => item.kind === 'lift' && item.y === 0);
    await interact(page, /lift/i);
    await page.getByRole('button', { name: 'Floor 2' }).click();
    await expect.poll(async () => (await state(page)).y).toBeGreaterThan(3.5);

    await standBy(page, 'kennesaw', (item) => item.kind === 'shuttle');
    await interact(page, /Marietta/);
    await expect(page.getByTestId('shuttle-ride')).toBeVisible();
    await expect.poll(async () => (await state(page)).zone, { timeout: 30_000 }).toBe('marietta');
    await expect(page.getByTestId('shuttle-ride')).toBeHidden({ timeout: 30_000 });
    await onCampus(page);
    await page.keyboard.press('KeyM');
    await expect(page.getByTestId('campus-map')).toHaveAccessibleName(/Marietta/);
    await expect(page.getByTestId('map-player')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('rides a bicycle, gets off, and finds the next shuttle on the map', async ({ page }) => {
    const errors = watchErrors(page);
    await enterSolo(page);
    await place(page, 'kennesaw', [10, 0, 6.8], Math.PI / 2);
    await onCampus(page);
    await interact(page, /Bicycle/);
    await expect(page.getByTestId('ride-card')).toContainText('mph');
    const start = await state(page);
    await page.keyboard.down('KeyW');
    await expect.poll(async () => (await state(page)).x).toBeLessThan(start.x - 1.5);
    await page.keyboard.up('KeyW');
    await page.keyboard.down('Space');
    await expect(page.getByTestId('ride-card')).toContainText(/^0/);
    await page.keyboard.up('Space');
    await page.keyboard.press('KeyE');
    await expect(page.getByTestId('ride-card')).toBeHidden();

    await page.keyboard.press('KeyM');
    await page.getByText('Shuttle stops and times').click();
    const stops = page.getByRole('list', { name: 'Shuttle stops' });
    await expect(stops.getByText('Closest to you')).toBeVisible();
    await expect(stops.getByText(/min|Here now/).first()).toBeVisible();
    await stops.getByRole('button', { name: /Commons/ }).click();
    await expect(page.getByTestId('campus-map')).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('sits down, stands up, and opens an interior door', async ({ page }) => {
    await enterSolo(page);
    // Late evening, so that nobody sits near enough to be offered instead of the chair.
    await page.evaluate(() => window.__owlworld!.hour(23.5));
    await standBy(page, COMMONS, (item) => item.kind === 'door' && item.y === 0);
    await interact(page, /Open/);
    await expect(page.getByTestId('prompt')).toContainText('Close');
    await standBy(page, LAB, (item) => item.kind === 'seat' && item.tag === 'lounge');
    await interact(page, /Sit/);
    await expect.poll(() => read(page, (store) => store.seated)).toBe(true);
    await page.keyboard.down('KeyS');
    await expect.poll(() => read(page, (store) => store.seated)).toBe(false);
    await page.keyboard.up('KeyS');
  });

  test('plays a minigame from the keyboard and earns feathers', async ({ page }) => {
    await enterSolo(page);
    const podium = await standBy(page, LAB, (item) => item.minigame === 'quiz');
    const before = await read(page, (store) => store.progress.feathers);
    await interact(page, podium.label);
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
    // Long enough for a slow machine to show the message before the picture returns.
    await page.evaluate(() => window.__owlworld!.loseContext(3000));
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
