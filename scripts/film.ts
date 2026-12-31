import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { chromium, type Page } from '@playwright/test';
import config from '../playwright.config';
import { distance2d } from '../shared/core/math';
import { findRoute, floorAt, type RouteLeg, type Waypoint } from '../shared/nav/route';
import { samplePath } from '../shared/nav/grid';
import { getFleet } from '../shared/traffic/fleet';
import { laneAt, nearestOnLane } from '../shared/traffic/lanes';
import { VEHICLES } from '../shared/traffic/kinds';
import { campusExit } from '../shared/world/campus';
import type { ZoneId } from '../shared/world/types';
import { enterSolo, onCampus, ORIGIN, place, state } from '../tests/e2e/support/game';
import { beside, find, LIBRARY, UNION } from '../tests/support/places';

/**
 * One visit in a single take of more than five minutes: across Campus Green, into two buildings, and
 * a drive around the campus. The player walks with the same keys as a person. Like `npm run demo` it
 * films picture by picture on a clock of its own, so it shows how the game moves, never how fast it
 * runs. The clock stands still while a building loads.
 *
 *   npm run film              writes .cache/film/%05d.jpg; join with ffmpeg -framerate 20
 *   npm run film rehearse     plays it through quickly without pictures; add `library` or `car` to start there
 */
const OUT = '.cache/film';
const rehearse = process.argv.includes('rehearse');
const FPS = rehearse ? 10 : 20;

const server = spawn(process.execPath, ['--import', 'tsx', 'tests/e2e/support/server.ts'], {
  stdio: 'ignore',
});
const browser = await chromium.launch(config.projects?.[0].use?.launchOptions);
let page: Page;
let frame = 0;
let yaw = 0;
let pitch = 0.05;

/** Plays one picture's worth of time, and films it. */
async function step(): Promise<void> {
  await page.evaluate(([y, p]) => window.__owlworld!.look(y, p), [yaw, pitch] as const);
  await page.clock.fastForward(
    Math.round(((frame + 1) * 1000) / FPS) - Math.round((frame * 1000) / FPS),
  );
  if (!rehearse)
    await page.screenshot({
      path: `${OUT}/${String(frame).padStart(5, '0')}.jpg`,
      type: 'jpeg',
      quality: 88,
    });
  frame += 1;
}

const around = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));
/** Turns the view a little towards an angle, as a hand on the mouse would. */
function turn(to: number, share = 0.16, most = 2.6): void {
  const limit = most / FPS;
  yaw += Math.max(-limit, Math.min(limit, around(to - yaw) * share * (20 / FPS)));
}

async function look(seconds: number, sweep = 0, tilt = 0.05): Promise<void> {
  for (let i = 0; i < seconds * FPS; i += 1) {
    yaw += sweep / FPS;
    pitch += (tilt - pitch) * 0.06;
    await step();
  }
}

/** Walks the way the map would show, through doors and up stairs. */
async function walk(to: Waypoint, within = 1.2, run = false): Promise<void> {
  await page.keyboard.down('KeyW');
  if (run) await page.keyboard.down('ShiftLeft');
  let still = 0;
  let last = { x: 0, z: 0 };
  let leg: RouteLeg | null = null;
  let walked = 0;
  for (let i = 0; i < 100 * FPS; i += 1) {
    const at = await state(page);
    const zone = at.zone as ZoneId;
    if (zone === to.zone && distance2d(at.x, at.z, to.x, to.z) < within) break;
    const floor = floorAt(zone, at.y);
    const here = leg && samplePath(leg.points, walked);
    // Keeps to one plan: asking for the way again at every step would waver before an obstacle.
    if (
      !leg ||
      !here ||
      leg.zone !== zone ||
      distance2d(here.x, here.z, at.x, at.z) > 3 ||
      walked >= leg.length - 0.4 ||
      still > FPS
    ) {
      leg = findRoute({ zone, x: at.x, z: at.z, floor }, to)?.legs[0] ?? null;
      walked = 0;
      if (!leg) throw new Error(`No way from ${zone} ${at.x} ${at.z}`);
    }
    // Follows along: the furthest point of the next few metres that is close to the player.
    while (walked < leg.length) {
      const [near, ahead] = [walked, walked + 0.2].map((d) => samplePath(leg!.points, d));
      if (distance2d(ahead.x, ahead.z, at.x, at.z) > distance2d(near.x, near.z, at.x, at.z)) break;
      walked += 0.2;
    }
    if (run && zone === to.zone && leg.length - walked < 7) await page.keyboard.up('ShiftLeft');
    const next = samplePath(leg.points, Math.min(walked + 1.8, leg.length));
    if (distance2d(next.x, next.z, at.x, at.z) > 0.3)
      turn(Math.atan2(at.x - next.x, at.z - next.z));
    pitch += (0.05 - pitch) * 0.05;
    if (zone !== to.zone && leg.toFloor === undefined && leg.length - walked < 1.2) {
      const door = findRoute({ zone, x: at.x, z: at.z, floor }, to);
      // Whoever stands in the doorway would be talked to instead.
      const talks = (await page.getByText('Talk', { exact: true }).count()) > 0;
      if (!talks && door && door.legs[0].length < 2 && door.legs[1]?.zone !== zone) {
        await page.keyboard.press('KeyE');
        await through(zone);
        leg = null;
        continue;
      }
    }
    still = distance2d(at.x, at.z, last.x, last.z) < 0.2 / FPS ? still + 1 : 0;
    last = at;
    if (rehearse && i % (FPS * 3) === 0)
      console.log(zone, at.x.toFixed(1), at.z.toFixed(1), (leg.length - walked).toFixed(1));
    // Somebody is in the way: step round them.
    if (still > FPS / 2) yaw += 0.9;
    await step();
  }
  if (run) await page.keyboard.up('ShiftLeft');
  await page.keyboard.up('KeyW');
}

/** Waits behind a door until the other side is ready, without filming a still picture. */
async function through(from: ZoneId): Promise<void> {
  for (let i = 0; i < 400; i += 1) {
    await page.clock.fastForward(50);
    const moving = await page.evaluate(() => window.__owlworld!.store().transitioning);
    const shown = (await page.getByTestId('render-ready').count()) > 0;
    if (!moving && shown && (await state(page)).zone !== from) break;
    if (i === 399) throw new Error(`Still in ${from}`);
  }
  yaw = (await state(page)).yaw;
}

/** Drives along a lane of the campus with the keys. */
async function drive(seconds: number): Promise<void> {
  const [lane] = getFleet('kennesaw').lanes;
  const keys = { KeyA: false, KeyD: false, KeyW: false };
  const press = async (key: keyof typeof keys, down: boolean): Promise<void> => {
    if (keys[key] === down) return;
    keys[key] = down;
    await (down ? page.keyboard.down(key) : page.keyboard.up(key));
  };
  let before: { x: number; z: number } | null = null;
  for (let i = 0; i < seconds * FPS; i += 1) {
    const car = await page.evaluate(() => {
      const { store, vehicles } = window.__owlworld!;
      const { ride } = store();
      return vehicles().find((one) => one.index === ride?.vehicle);
    });
    if (!car) throw new Error('Not in a car.');
    const goal = laneAt(lane, nearestOnLane(lane, car.x, car.z) + 9);
    const off = around(Math.atan2(car.x - goal.x, car.z - goal.z) - car.yaw);
    await press('KeyA', off > 0.05);
    await press('KeyD', off < -0.05);
    const speed = before ? distance2d(car.x, car.z, before.x, before.z) * FPS : 0;
    before = { x: car.x, z: car.z };
    await press('KeyW', speed < (Math.abs(off) < 0.5 ? 9 : 3.5));
    if (rehearse && i % (FPS * 5) === 0)
      console.log('car', car.x.toFixed(1), car.z.toFixed(1), off.toFixed(2));
    turn(car.yaw + Math.sin(i / FPS / 5) * 0.5, 0.12);
    pitch += (0.12 - pitch) * 0.05;
    await step();
  }
  for (const key of ['KeyA', 'KeyD', 'KeyW'] as const) await press(key, false);
}

try {
  while (
    !(await fetch(`${ORIGIN}/healthz`).then(
      (reply) => reply.ok,
      () => false,
    ))
  )
    await new Promise((resolve) => setTimeout(resolve, 200));
  page = await browser.newPage({ baseURL: ORIGIN, viewport: { width: 960, height: 540 } });
  await page.addInitScript('globalThis.__name = (fn) => fn');
  page.setDefaultTimeout(90_000);
  await page.clock.install();
  await enterSolo(page);
  await page.evaluate(
    (quality) => {
      const store = window.__owlworld!.store();
      store.applyPreset(quality);
      store.updateSettings({ dynamicResolution: false, hud: 'minimal' });
      window.__owlworld!.weather('clear');
      window.__owlworld!.season('summer');
      window.__owlworld!.hour(16.2);
    },
    rehearse ? ('low' as const) : ('high' as const),
  );
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  yaw = 0.6;
  const seat = find(LIBRARY, (item) => item.kind === 'seat' && item.tag === 'study');
  const [sx, sy, sz] = beside(LIBRARY, seat);
  const driving = process.argv.includes('car');
  const late = driving || process.argv.includes('library');
  if (driving) await place(page, 'kennesaw', [6.6, 0, 54.3], yaw);
  else if (late) await place(page, LIBRARY, [sx, sy, sz], yaw);
  else await place(page, 'kennesaw', [57, 0, 16], yaw);
  if (!late) await onCampus(page);
  await page.waitForTimeout(4000);
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 5000));

  const mark = (name: string): void => console.log(name, (frame / FPS).toFixed(0), 's');
  if (!late) {
    await look(4, 0.25);
    mark('green');
    await walk({ zone: 'kennesaw', x: 36, z: 1.5, floor: 0 });
    await look(5, 0.4);
  }
  if (!driving) {
    await walk({ zone: LIBRARY, x: sx, z: sz, floor: floorAt(LIBRARY, sy) });
    mark('library seat');
    await page.keyboard.press('KeyE');
    await look(9, 0.35, 0.12);
    // Walking off stands up. E would talk to whoever sits next to the player.
    const food = find(UNION, (item) => item.kind === 'seat' && item.tag === 'dining');
    const [fx, fy, fz] = beside(UNION, food);
    await walk({ zone: UNION, x: fx, z: fz, floor: floorAt(UNION, fy) });
    mark('student center');
    await look(6, 0.4);
    const out = campusExit(UNION).position;
    await walk({ zone: 'kennesaw', x: out[0], z: out[2], floor: 0 }, 2);
    mark('outside');
  }
  const car = getFleet('kennesaw').vehicles.find((one) => one.kind === 'sedan' && one.home)?.home;
  if (!car) throw new Error('No car waits on this campus.');
  const side = VEHICLES.sedan.width / 2 + 0.6;
  await walk(
    {
      zone: 'kennesaw',
      x: car.x + Math.cos(car.yaw) * side,
      z: car.z - Math.sin(car.yaw) * side,
      floor: 0,
    },
    0.8,
    true,
  );
  await page.keyboard.press('KeyE');
  mark('car');
  await look(2);
  await drive(75);
  await look(4, 0.3);
  mark('end');
} finally {
  await browser.close();
  server.kill();
}
