import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { chromium, type Page } from '@playwright/test';
import config from '../playwright.config';
import type { Vec3 } from '../shared/core/movement';
import type { Season, WeatherKind } from '../shared/env/clock';
import { VEHICLES } from '../shared/traffic/kinds';
import type { ZoneId } from '../shared/world/types';
import { enterSolo, onCampus, ORIGIN, place } from '../tests/e2e/support/game';
import { LIBRARY } from '../tests/support/places';

/**
 * Films short pieces of play from the test build, one picture at a time on a clock of its own, so
 * a computer without a graphics card films as smoothly as a fast one. It shows how the game moves,
 * never how fast it runs. `npm run demo [name...]` writes numbered pictures; join them with
 * `ffmpeg -framerate 20 -i %04d.jpg`.
 */
const OUT = process.env.DEMO_DIR ?? '.cache/demo';
const FPS = 20;
const wanted = process.argv.slice(2);

interface Shot {
  name: string;
  zone: ZoneId;
  at: Vec3;
  yaw: number;
  hour: number;
  seconds: number;
  weather?: WeatherKind;
  season?: Season;
  before?: (page: Page) => Promise<void>;
  /** Called with the seconds filmed so far, before each picture. */
  play?: (page: Page, second: number) => Promise<void>;
}

const hold = (page: Page, key: string): Promise<void> => page.keyboard.down(key);
const turn = (page: Page, yaw: number, pitch: number): Promise<void> =>
  page.evaluate(([y, p]) => window.__owlworld!.look(y, p), [yaw, pitch] as const);
const board = async (page: Page): Promise<void> => {
  await page.waitForTimeout(1500);
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(1500);
};

const SHOTS: Shot[] = [
  {
    name: 'walk',
    zone: 'kennesaw',
    at: [57, 0, 16],
    yaw: 0.6,
    hour: 11,
    seconds: 6,
    before: (page) => hold(page, 'KeyW'),
    play: (page, t) => turn(page, 0.6 + Math.sin(t * 0.5) * 0.35, 0.06),
  },
  {
    name: 'drive',
    zone: 'kennesaw',
    at: [-5, 0, 76],
    yaw: 0,
    hour: 16,
    seconds: 6,
    before: async (page) => {
      const { x, z, yaw } = await page.evaluate(() =>
        window.__owlworld!.vehicles().find((one) => one.kind === 'sedan')!,
      );
      const out = VEHICLES.sedan.width / 2 + 0.6;
      await place(page, 'kennesaw', [x - Math.cos(yaw) * out, 0, z + Math.sin(yaw) * out], yaw);
      await board(page);
      await hold(page, 'KeyW');
    },
  },
  {
    name: 'court',
    zone: 'marietta/event-center',
    at: [3.2, 0, -23.6],
    yaw: 1.6,
    hour: 17,
    seconds: 5,
    before: board,
    play: async (page, t) => {
      if (Math.abs(t - 1.5) < 0.5 / FPS) await page.keyboard.press('KeyE');
    },
  },
  {
    name: 'rain',
    zone: 'kennesaw',
    at: [44, 0, -4],
    yaw: 1.35,
    hour: 18.3,
    weather: 'rain',
    seconds: 6,
    before: (page) => hold(page, 'KeyW'),
  },
  {
    name: 'library',
    zone: LIBRARY,
    at: [0, 0, -3],
    yaw: 0,
    hour: 15,
    seconds: 6,
    before: (page) => hold(page, 'KeyW'),
    play: (page, t) => turn(page, Math.sin(t * 0.6) * 0.3, 0.06),
  },
];

const server = spawn(process.execPath, ['--import', 'tsx', 'tests/e2e/support/server.ts'], {
  stdio: 'ignore',
});
const browser = await chromium.launch(config.projects?.[0].use?.launchOptions);
try {
  while (
    !(await fetch(`${ORIGIN}/healthz`).then(
      (reply) => reply.ok,
      () => false,
    ))
  )
    await new Promise((resolve) => setTimeout(resolve, 200));
  const page = await browser.newPage({
    baseURL: ORIGIN,
    viewport: { width: 960, height: 540 },
  });
  await page.addInitScript('globalThis.__name = (fn) => fn');
  page.setDefaultTimeout(90_000);
  await page.clock.install();
  await enterSolo(page);
  await page.evaluate(() => {
    const store = window.__owlworld!.store();
    store.applyPreset('high');
    store.updateSettings({ dynamicResolution: false });
  });
  for (const shot of SHOTS) {
    if (wanted.length > 0 && !wanted.includes(shot.name)) continue;
    const dir = `${OUT}/${shot.name}`;
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    await page.evaluate(
      ([weather, season, hour]) => {
        window.__owlworld!.weather(weather);
        window.__owlworld!.season(season);
        window.__owlworld!.hour(hour);
      },
      [shot.weather ?? 'clear', shot.season ?? 'summer', shot.hour] as const,
    );
    await place(page, shot.zone, shot.at, shot.yaw);
    await onCampus(page);
    await turn(page, shot.yaw, 0.06);
    await page.waitForTimeout(4000);
    await shot.before?.(page);
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
    for (let i = 0; i < shot.seconds * FPS; i += 1) {
      await shot.play?.(page, i / FPS);
      // Draws once, however long the step is.
      await page.clock.fastForward(
        Math.round(((i + 1) * 1000) / FPS) - Math.round((i * 1000) / FPS),
      );
      await page.screenshot({
        path: `${dir}/${String(i).padStart(4, '0')}.jpg`,
        type: 'jpeg',
        quality: 85,
      });
    }
    await page.clock.resume();
    await page.keyboard.up('KeyW');
    if (shot.name === 'drive') await page.keyboard.press('KeyE');
    console.log(shot.name);
  }
} finally {
  await browser.close();
  server.kill();
}
