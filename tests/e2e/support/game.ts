import { expect, type Page } from '@playwright/test';
import { DEFAULT_APPEARANCE } from '../../../shared/core/appearance';
import { isOutdoors } from '../../../shared/world/campus';
import type { Interactable, ZoneId } from '../../../shared/world/types';
import { beside, find } from '../../support/places';
import type { TestHooks } from '../../../src/testing/hooks';

declare global {
  interface Window {
    __owlworld?: TestHooks;
  }
}

export const PASSWORD = 'brave-lantern-feather-9';
export const ORIGIN = process.env.E2E_ORIGIN ?? 'http://127.0.0.1:4173';

let sequence = 0;
/** Letters only, so names pass the name rules and never collide between workers. */
export function uniqueName(prefix: string): string {
  sequence += 1;
  const number = Date.now() * 10 + sequence + Number(process.env.TEST_WORKER_INDEX ?? 0) * 7;
  const tail = [...String(number % 10 ** 9)].map((digit) => 'bcdfghjkmn'[Number(digit)]).join('');
  return `${prefix}${tail}`;
}

export type PlayerState = {
  x: number;
  y: number;
  z: number;
  movement: string;
  grounded: boolean;
  yaw: number;
  frame: number;
  velocityY: number;
  zone: string;
};

export async function state(page: Page): Promise<PlayerState> {
  return page.getByTestId('player-state').evaluate((element) => ({
    x: Number(element.getAttribute('data-player-x')),
    y: Number(element.getAttribute('data-player-y')),
    z: Number(element.getAttribute('data-player-z')),
    movement: element.getAttribute('data-movement-state') ?? '',
    grounded: element.getAttribute('data-grounded') === 'true',
    yaw: Number(element.getAttribute('data-camera-yaw')),
    frame: Number(element.getAttribute('data-frame')),
    velocityY: Number(element.getAttribute('data-velocity-y')),
    zone: element.getAttribute('data-zone') ?? '',
  }));
}

/** Creates an account and character over the API; the page shares the session cookie. */
export async function createPlayer(
  page: Page,
  name = uniqueName('Robin'),
): Promise<{ name: string; email: string; id: string }> {
  const headers = { origin: ORIGIN };
  const email = `${name.toLowerCase()}@example.test`;
  const registered = await page.request.post(`${ORIGIN}/api/auth/register`, {
    headers,
    data: { email, username: name, password: PASSWORD },
  });
  expect(registered.status()).toBe(201);
  const created = await page.request.post(`${ORIGIN}/api/characters`, {
    headers,
    data: { name, appearance: DEFAULT_APPEARANCE },
  });
  expect(created.status()).toBe(201);
  const session = (await (await page.request.get(`${ORIGIN}/api/session`)).json()) as {
    me: { id: string };
  };
  return { name, email, id: session.me.id };
}

export async function onCampus(page: Page): Promise<void> {
  await expect(page.locator('canvas[aria-label="OwlWorld 3D campus"]')).toBeVisible();
  await expect(page.getByTestId('render-ready')).toHaveCount(1, { timeout: 30_000 });
}

export async function enterWorld(page: Page, world = 'Maple'): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Enter campus' }).click();
  await page.getByRole('button', { name: new RegExp(`^${world}`) }).click();
  await onCampus(page);
}

export async function nameSoloCharacter(page: Page): Promise<void> {
  await page.getByLabel('Character name').fill('Robin');
  await page.getByRole('button', { name: 'Enter campus' }).click();
}

/** Solo play: the same simulation as the server, running in the page. */
export async function enterSolo(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'OwlWorld' })).toBeVisible();
  await page.getByRole('button', { name: 'Play solo' }).click();
  const name = page.getByLabel('Character name');
  await expect(name.or(page.locator('canvas.campus'))).toBeVisible();
  if (await name.isVisible()) await nameSoloCharacter(page);
  await onCampus(page);
}

/** Moves the player instantly, then waits until the scene there is on screen. */
export async function place(
  page: Page,
  zone: ZoneId,
  position: [number, number, number],
  facing = 0,
): Promise<void> {
  await page.evaluate(
    ([z, p, f]) =>
      window.__owlworld!.place(z as ZoneId, p as [number, number, number], f as number),
    [zone, position, facing] as const,
  );
  await expect
    .poll(
      async () => {
        const now = await state(page);
        return now.zone === zone && Math.hypot(now.x - position[0], now.z - position[2]) < 1;
      },
      { timeout: 20_000 },
    )
    .toBe(true);
  await expect
    .poll(() => read(page, (store) => store.transitioning), { timeout: 20_000 })
    .toBe(false);
}

/** Stands the player within reach of something in a zone and turns them to face it. */
export async function standBy(
  page: Page,
  zone: ZoneId,
  wanted: (item: Interactable) => boolean,
): Promise<Interactable> {
  const item = find(zone, wanted);
  const [x, y, z] = beside(zone, item);
  await place(page, zone, [x, isOutdoors(zone) ? 0 : y, z], Math.atan2(x - item.x, z - item.z));
  return item;
}

/** Next to Rowan, who welcomes people on the Kennesaw plaza all day. */
export const visitRowan = (page: Page): Promise<void> => place(page, 'kennesaw', [36, 0, -0.6], 0);

type Store = ReturnType<TestHooks['store']>;
/** Reads from the live store. The callback runs in the page, so it cannot close over test values. */
export async function read<T>(page: Page, pick: (store: Store) => T): Promise<T> {
  return page.evaluate(`(${pick.toString()})(window.__owlworld.store())`) as Promise<T>;
}

/** Waits for the interaction prompt, then uses it. */
export async function interact(page: Page, prompt: string | RegExp): Promise<void> {
  await expect(page.getByTestId('prompt')).toContainText(prompt);
  await page.keyboard.press('KeyE');
}

export async function hold(page: Page, keys: string[], ms: number): Promise<void> {
  for (const key of keys) await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  for (const key of [...keys].reverse()) await page.keyboard.up(key);
}

/** Collects everything that should never appear during normal play. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`page: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  return errors;
}
