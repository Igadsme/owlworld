import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { chromium, expect, type Page } from '@playwright/test';
import config from '../playwright.config';
import type { Term } from '../shared/env/calendar';
import type { Season, WeatherKind } from '../shared/env/clock';
import type { Vec3 } from '../shared/core/movement';
import { VEHICLES } from '../shared/traffic/kinds';
import { getNavGrid } from '../shared/nav/graph';
import { getCampus } from '../shared/world/campus';
import type { FurnitureKind } from '../shared/world/furniture';
import { getInterior } from '../shared/world/interiors';
import type { RoomKind } from '../shared/world/interiors/types';
import type { CampusId, ZoneId } from '../shared/world/types';
import {
  createPlayer,
  enterSolo,
  enterWorld,
  onCampus,
  ORIGIN,
  place,
} from '../tests/e2e/support/game';

/**
 * Takes the pictures that a person looks at before a release, always from the same spots.
 * `npm run acceptance [part/of] [name...]`, for example `1/3` for the first third. A building's own
 * name, such as `kennesaw/science-building`, takes a picture of its front door side. Any other view is
 * a scene written as JSON: `'{"name":"x","zone":"kennesaw","at":[57,0,16],"hour":9}'`.
 */
const OUT = process.env.SCREENSHOT_DIR ?? 'docs/images/acceptance';
const [part, of] = (process.argv.find((arg) => /^\d+\/\d+$/.test(arg)) ?? '1/1')
  .split('/')
  .map(Number);
const wanted = process.argv.slice(2).filter((arg) => !/^\d+\/\d+$/.test(arg));
fs.mkdirSync(OUT, { recursive: true });

interface Scene {
  name: string;
  zone: ZoneId;
  /** Where the player stands. */
  at: Vec3;
  yaw?: number;
  pitch?: number;
  hour?: number;
  weather?: WeatherKind;
  season?: Season;
  /** Part of the year. An ordinary weekday when left out, so that pictures can be compared. */
  term?: Term;
  /** Camera and target, when it is not the player's own camera. */
  eye?: [Vec3, Vec3];
  /** Leave the interface on. */
  ui?: boolean;
  before?: (page: Page) => Promise<void>;
}

const open =
  (panel: string, more = {}) =>
  (page: Page) =>
    page.evaluate(
      ([name, patch]) =>
        window.__owlworld!.store().set({ panel: name, ...(patch as object) } as never),
      [panel, more] as const,
    );
const selfie = (page: Page): Promise<void> =>
  page.evaluate(() =>
    window.__owlworld!.store().set({
      photo: { drift: false, fov: 50, selfie: true, aperture: 0.25 },
    }),
  );
const aerial = (name: string, zone: CampusId, at: Vec3, from: Vec3, to: Vec3): Scene => ({
  name,
  zone,
  at,
  eye: [from, to],
  hour: 11,
});
/** Beside a vehicle of a kind near a place, from metres right, up, and ahead of it. */
const vehicle = (
  name: string,
  kind: string,
  at: Vec3,
  from: Vec3,
  to: Vec3,
  hour = 11,
  zone: CampusId = 'kennesaw',
): Scene => ({
  name,
  zone,
  at,
  hour,
  before: async (page) => {
    await page.waitForFunction(
      (wanted) => window.__owlworld!.vehicles().some((it) => it.kind === wanted),
      kind,
    );
    await page.evaluate(
      ([wanted, a, b]) => {
        const it = window.__owlworld!.vehicles().find((one) => one.kind === wanted)!;
        window.__owlworld!.chase(it.index, a, b);
      },
      [kind, from, to] as const,
    );
    // One new face is built with each picture, and the driver may be the last of them.
    await page.waitForTimeout(9000);
  },
});
/** At the wheel, or in a seat, with the player's own camera. */
const ride = (name: string, kind: string, at: Vec3, side = 1, hour = 11): Scene => ({
  name,
  zone: 'kennesaw',
  at,
  hour,
  ui: true,
  before: async (page) => {
    const it = await page.evaluate(
      (wanted) => window.__owlworld!.vehicles().find((one) => one.kind === wanted)!,
      kind,
    );
    const { x, z, yaw } = it;
    const out = (VEHICLES[it.kind!].width / 2 + 0.6) * side;
    await place(page, 'kennesaw', [x - Math.cos(yaw) * out, 0, z + Math.sin(yaw) * out], yaw);
    await page.keyboard.press('KeyE');
    await page.getByTestId('ride-card').waitFor({ state: 'attached' });
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(2500);
  },
});
/** The same, from the driver's eyes. */
const atWheel = (name: string, kind: string, at: Vec3): Scene => {
  const scene = ride(name, kind, at);
  return {
    ...scene,
    before: async (page) => {
      await scene.before!(page);
      await page.evaluate(() => window.__owlworld!.store().updateSettings({ cameraView: 'first' }));
    },
  };
};
/** Looks across the largest room of a kind from one corner. */
const inside = (
  name: string,
  zone: ZoneId,
  kind: RoomKind,
  hour = 12,
  /** Only a room that has one of these. */
  having?: FurnitureKind,
): Scene => {
  const { rooms, furniture, floorHeight } = getInterior(zone);
  const size = ({ rect }: (typeof rooms)[number]): number =>
    (rect.maxX - rect.minX) * (rect.maxZ - rect.minZ);
  const has = ({ rect, floor }: (typeof rooms)[number]): boolean =>
    furniture.some(
      (it) =>
        it.kind === having &&
        it.floor === floor &&
        it.x > rect.minX &&
        it.x < rect.maxX &&
        it.z > rect.minZ &&
        it.z < rect.maxZ,
    );
  const room = rooms
    .filter((each) => each.kind === kind && (!having || has(each)))
    .sort((a, b) => size(b) - size(a))[0];
  if (!room) throw new Error(`No ${kind} in ${zone}.`);
  const { rect } = room;
  const y = room.floor * floorHeight;
  const grid = getNavGrid(zone, room.floor);
  const [x, z] = grid.center(grid.nearest(...room.center));
  return {
    name,
    zone,
    at: [x, y, z],
    hour,
    eye: [
      [rect.minX + 0.6, y + 2.1, rect.maxZ - 0.6],
      [rect.maxX - 1, y + 0.6, rect.minZ + 1],
    ],
  };
};

/** One building seen by somebody standing outside it. `up` is how far above the eyes to look. */
const front = (
  name: string,
  zone: CampusId,
  [x, z]: [number, number],
  [tx, tz]: [number, number],
  up = 4,
  hour = 11,
): Scene => {
  // The player waits behind the viewer. Eye heights are measured from the ground at the target.
  const back = 3 / Math.hypot(tx - x, tz - z);
  const { height } = getCampus(zone);
  const y = height(x, z) - height(tx, tz) + 1.75;
  return {
    name,
    zone,
    at: [x - (tx - x) * back, 0, z - (tz - z) * back],
    hour,
    eye: [
      [x, y, z],
      [tx, y + up, tz],
    ],
  };
};

/** Any building, seen at an angle from in front of its door. */
const doorSide = (key: string): Scene => {
  const [zone, id] = key.split('/') as [CampusId, string];
  const building = getCampus(zone).buildings.find((each) => each.id === id);
  if (!building) throw new Error(`No building ${key}.`);
  const { door, height, bounds } = building;
  const size = Math.hypot(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ);
  const away = Math.min(46, Math.max(16, size * 0.42, height * 1.9));
  const aside = away * 0.45;
  return front(
    `${zone}-${id}`,
    zone,
    [door.x + door.nx * away - door.nz * aside, door.z + door.nz * away + door.nx * aside],
    [door.x, door.z],
    height * 0.42,
  );
};

const SCENES: Scene[] = [
  front('carmichael', 'kennesaw', [22, -46], [-6, -36], 4, 10),
  front('burruss', 'kennesaw', [96, -72], [91, -108], 7, 13),
  front('social-sciences', 'kennesaw', [-213, -118], [-242, -86], 8, 9),
  front('academic-learning-center', 'kennesaw', [42, -122], [8, -138], 7, 10),
  front('siegel', 'kennesaw', [8, 90], [45, 125], 4, 15),
  front('university-village', 'kennesaw', [-22, -566], [5, -582], 8, 15),
  front('zuckerman', 'kennesaw', [-20, -345], [-52, -315], 4, 9),
  front('stingers', 'marietta', [-122, 74], [-150, 50], 3, 14),
  front('wilson-student-center', 'marietta', [-40, -372], [-14, -335], 4, 10),
  front('engineering-technology-center', 'marietta', [-140, -138], [-165, -105], 6, 9),
  { ...doorSide('kennesaw/clendenin-building'), name: 'academic-hall' },
  { ...doorSide('marietta/hornet-village-100'), name: 'residence-hall' },
  { ...doorSide('kennesaw/west-parking-deck'), name: 'parking-deck' },
  front('science-building', 'kennesaw', [-79, 222], [-103, 231], 5, 10),
  front('science-court', 'kennesaw', [-126, 262], [-106, 268], 7, 13),
  front('convocation-center', 'kennesaw', [146, 166], [180, 146], 5, 16),
  front('performance-center', 'kennesaw', [-150, -262], [-106, -286], 5, 16),
  front('visual-arts', 'kennesaw', [-262, -248], [-240, -222], 4, 14),
  front('town-hall', 'kennesaw', [-183, 603], [-160, 590], 4, 15),
  front('marietta-academic', 'marietta', [32, -118], [6, -98], 4, 10),
  front('gazebo', 'kennesaw', [-206, -122], [-194.5, -110.5], 1.5, 11),
  aerial('campus-green-aerial', 'kennesaw', [90, 0, 60], [40, 38, -75], [110, 0, 20]),
  aerial('kennesaw-aerial', 'kennesaw', [60, 0, 0], [150, 210, 330], [20, 0, -40]),
  aerial('marietta-aerial', 'marietta', [47, 0, -236], [230, 200, 60], [30, 0, -150]),
  { name: 'campus-green', zone: 'kennesaw', at: [57, 0, 16], yaw: 0.6, pitch: 0.03, hour: 12 },
  { name: 'kennesaw-hall', zone: 'kennesaw', at: [140, 0, 40], yaw: -1.1, pitch: -0.02, hour: 10 },
  {
    name: 'sturgis-library',
    zone: 'kennesaw',
    at: [-100, 0, 36],
    yaw: 0.25,
    pitch: -0.02,
    hour: 14,
  },
  { name: 'the-commons', zone: 'kennesaw', at: [28, 0, -176], yaw: -1, pitch: -0.02, hour: 13 },
  front('marietta-library', 'marietta', [40, -100], [22, -135], 3, 10),
  front('marietta-atrium', 'marietta', [88, 34], [44, 14], 4, 10),
  { name: 'road', zone: 'kennesaw', at: [32, 0, -160], yaw: 0.2, pitch: 0.05, hour: 9 },
  { name: 'walking-path', zone: 'marietta', at: [47.5, 0, -236], yaw: 0.2, pitch: 0.1, hour: 18.6 },
  {
    name: 'character-close',
    zone: 'kennesaw',
    at: [31.6, 0, -1.5],
    hour: 10,
    before: async (page) => {
      const { x, z } = await page.evaluate(() => {
        const probe = document.querySelector<HTMLElement>('[data-testid="player-state"]')!;
        return { x: Number(probe.dataset.playerX), z: Number(probe.dataset.playerZ) };
      });
      await page.evaluate(
        ([px, pz]) =>
          window.__owlworld!.eye({ from: [px + 0.28, 1.68, pz - 0.72], to: [px, 1.56, pz] }),
        [x, z] as const,
      );
    },
  },
  {
    name: 'students',
    zone: 'kennesaw',
    at: [31.6, 0, -5.6],
    hour: 12.1,
    eye: [
      [36.4, 1.75, -2.2],
      [26, 1, -9.5],
    ],
  },
  {
    name: 'graduation',
    zone: 'kennesaw',
    at: [-181, 0, -103],
    hour: 11.5,
    term: 'graduation',
    season: 'spring',
    eye: [
      [-183, 2.6, -106],
      [-171, 2.2, -114],
    ],
  },
  {
    name: 'graduation-photos',
    zone: 'kennesaw',
    at: [-190, 0, -100],
    hour: 13.8,
    term: 'graduation',
    season: 'spring',
    eye: [
      [-181.5, 1.9, -99],
      [-183, 1.2, -92],
    ],
  },
  {
    name: 'food-line',
    zone: 'kennesaw/the-commons',
    at: [37, 0, 3],
    hour: 12.55,
    eye: [
      [43.2, 1.75, 2.9],
      [40, 1.05, -0.8],
    ],
  },
  {
    name: 'lantern-evening',
    zone: 'kennesaw',
    at: [31.6, 0, 8],
    hour: 19.8,
    term: 'break',
    season: 'winter',
  },
  { ...inside('exam', 'kennesaw/english-building', 'classroom', 10.6), term: 'exams' },
  inside('library-usual', 'kennesaw/sturgis-library', 'reading', 15.5),
  { ...inside('library-exams', 'kennesaw/sturgis-library', 'reading', 15.5), term: 'exams' },
  {
    name: 'lift',
    zone: 'kennesaw/burruss-building',
    at: [-4.6, 0, -11.2],
    hour: 11,
    eye: [
      [-3.6, 1.65, -11.8],
      [-2.4, 1.25, -7],
    ],
    before: async (page) => {
      await page.evaluate(() =>
        window.__owlworld!.store().set({ panel: 'lift', lift: { floor: 0, floors: 4 } }),
      );
      // The doors stay open while somebody chooses a floor.
      await page.addStyleTag({ content: '#root :has(> [role="dialog"]) { display: none; }' });
      await page.waitForTimeout(5000);
    },
  },
  inside('library-reading', 'marietta/johnson-library', 'reading'),
  inside('classroom', 'kennesaw/burruss-building', 'classroom', 10.5),
  inside('lecture-hall', 'kennesaw/willingham-hall', 'lecture', 10.5),
  inside('food-hall', 'kennesaw/the-commons', 'servery', 12.5),
  inside('cafe', 'marietta/johnson-library', 'cafe', 10.5),
  inside('health-lab', 'kennesaw/prillaman-health-sciences', 'science-lab', 10.5, 'exam-bed'),
  inside('science-lab', 'kennesaw/science-building', 'science-lab', 10.5),
  inside('maker-space', 'marietta/engineering-technology-center', 'workshop', 10.5),
  inside('architecture-studio', 'marietta/architecture-building', 'studio', 10.5),
  inside('computer-lab', 'kennesaw/math-statistics-building', 'computer-lab', 10.5),
  inside('dining-hall', 'marietta/stingers', 'dining', 12.5),
  inside('gym', 'marietta/recreation-wellness-center', 'fitness', 17),
  inside('court', 'marietta/event-center', 'court', 17),
  {
    name: 'basketball',
    zone: 'marietta/event-center',
    at: [2.6, 0, -24.4],
    yaw: 0.9,
    hour: 17,
    before: async (page) => {
      await page.keyboard.press('KeyE');
      await page.waitForTimeout(1500);
      await page.evaluate(() =>
        window.__owlworld!.eye({ from: [0.4, 1.7, -24.9], to: [2.6, 1.15, -24.4] }),
      );
    },
  },
  inside('residence-lounge', 'marietta/norton-hall', 'lounge', 19),
  {
    name: 'street',
    zone: 'kennesaw',
    at: [16, 0, 186],
    hour: 10,
    eye: [
      [12.6, 1.6, 171.4],
      [-6, -0.3, 176.4],
    ],
  },
  { name: 'night', zone: 'kennesaw', at: [57, 0, 16], yaw: 0.6, pitch: 0.03, hour: 21.5 },
  front('night-hall', 'kennesaw', [150, 36], [185, 18], 6, 20.5),
  { name: 'rain', zone: 'kennesaw', at: [44, 0, -4], yaw: 1.35, hour: 15, weather: 'rain' },
  vehicle('shuttle', 'shuttle', [57, 0, 16], [6.5, 2, 9], [0, 1.5, 0]),
  vehicle('shuttle-driver', 'shuttle', [57, 0, 16], [-3, 2.3, 7.4], [-0.5, 1.7, 4]),
  vehicle('shuttle-night', 'shuttle', [57, 0, 16], [6, 2.2, 10], [0, 1.3, 1], 21),
  vehicle('car', 'sedan', [57, 0, 16], [-3.6, 1.5, 4.8], [0, 0.7, 0]),
  vehicle('suv', 'suv', [57, 0, 16], [-4, 1.5, -4.6], [0, 0.8, 0]),
  vehicle('pickup', 'pickup', [-5, 0, 80], [-4.2, 1.6, -5], [0, 0.8, 0]),
  vehicle('cart', 'cart', [12, 0, 12], [2.6, 1.6, 3], [0, 0.8, 0]),
  vehicle('bike', 'bike', [12, 0, 12], [1.7, 1, 0.9], [0, 0.6, 0]),
  vehicle('scooter', 'scooter', [12, 0, 12], [1.4, 1, 0.9], [0, 0.55, 0]),
  ride('ride-bike', 'bike', [12, 0, 12], -1),
  ride('ride-cart', 'cart', [12, 0, 12]),
  ride('ride-car', 'sedan', [-5, 0, 76]),
  {
    ...ride('getting-in', 'sedan', [-5, 0, 76]),
    ui: false,
    before: async (page) => {
      const it = await page.evaluate(() =>
        window
          .__owlworld!.vehicles()
          .find((one) => one.kind === 'sedan' && Math.hypot(one.x + 5, one.z - 70.8) < 3)!,
      );
      const { x, z, yaw } = it;
      await place(page, 'kennesaw', [x + Math.cos(yaw) * -1.6, 0, z - Math.sin(yaw) * -1.6], yaw);
      await page.evaluate(
        (index) => window.__owlworld!.chase(index, [-2.4, 1.5, 3.6], [-0.7, 0.8, 0.3]),
        it.index,
      );
      await page.waitForTimeout(3000);
      await page.keyboard.press('KeyE');
      await page.waitForFunction(() => window.__owlworld!.store().ride !== null);
      await page.waitForTimeout(350);
    },
  },
  atWheel('at-the-wheel', 'sedan', [-5, 0, 76]),
  {
    ...ride('driver', 'sedan', [-5, 0, 76]),
    ui: false,
    before: async (page) => {
      await ride('driver', 'sedan', [-5, 0, 76]).before!(page);
      await page.keyboard.up('KeyW');
      await page.keyboard.press('Space');
      await page.evaluate(() => {
        const it = window.__owlworld!.vehicles().find((one) => one.kind === 'sedan')!;
        window.__owlworld!.chase(it.index, [-3.4, 1.5, 2.6], [-0.3, 1, 0]);
      });
    },
  },
  { name: 'storm', zone: 'kennesaw', at: [57, 0, 16], yaw: 0.6, hour: 16, weather: 'storm' },
  {
    name: 'fog',
    zone: 'kennesaw',
    at: [57, 0, 16],
    yaw: 0.6,
    hour: 8,
    weather: 'fog',
    season: 'autumn',
  },
  {
    name: 'snow',
    zone: 'kennesaw',
    at: [57, 0, 16],
    yaw: 0.6,
    hour: 13,
    weather: 'snow',
    season: 'winter',
  },
  { name: 'spring', zone: 'kennesaw', at: [57, 0, 16], yaw: 0.6, hour: 10, season: 'spring' },
  { name: 'sunrise', zone: 'kennesaw', at: [57, 0, 16], yaw: -1.2, hour: 6.9 },
  { name: 'dusk', zone: 'kennesaw', at: [57, 0, 16], yaw: 2, hour: 19.6 },
  {
    name: 'falling-leaves',
    zone: 'kennesaw',
    at: [44, 0, -4],
    yaw: 1.35,
    hour: 10,
    season: 'autumn',
    weather: 'cloudy',
  },
  { name: 'autumn', zone: 'kennesaw', at: [57, 0, 16], yaw: 0.6, hour: 16.5, season: 'autumn' },
  { name: 'winter', zone: 'kennesaw', at: [57, 0, 16], yaw: 0.6, hour: 12, season: 'winter' },
  { name: 'phone', zone: 'kennesaw', at: [57, 0, 16], yaw: 0.6, ui: true, before: open('phone') },
  ...(['maps', 'calendar', 'shuttle', 'weather'] as const).map((phoneApp) => ({
    name: `phone-${phoneApp}`,
    zone: 'kennesaw' as const,
    at: [57, 0, 16] as Vec3,
    yaw: 0.6,
    ui: true,
    before: open('phone', { phoneApp }),
  })),
  { name: 'selfie', zone: 'kennesaw', at: [66, 0, 4], yaw: 2.4, hour: 17, before: selfie },
  {
    name: 'greeting',
    zone: 'kennesaw',
    at: [36.7, 0, -2.7],
    yaw: 0.8,
    hour: 10,
    eye: [
      [38.4, 1.65, -0.9],
      [36.3, 1.25, -2.3],
    ],
    // Halfway through the shake when the picture is taken.
    before: (page) =>
      page.evaluate(() => {
        setTimeout(() => window.__owlworld!.gesture('handshake', 'rowan'), 1300);
      }),
  },
  {
    name: 'talking',
    zone: 'kennesaw',
    at: [36, 0, -0.6],
    yaw: 0,
    hour: 16,
    ui: true,
    before: async (page) => {
      await page.keyboard.press('KeyE');
      await page.getByTestId('dialogue').waitFor({ state: 'attached' });
    },
  },
  {
    name: 'interface',
    zone: 'kennesaw',
    at: [57, 0, 16],
    yaw: 0.6,
    ui: true,
    before: async (page) => {
      await page.evaluate(() =>
        window.__owlworld!.store().set({
          waypoint: {
            zone: 'kennesaw',
            x: 20,
            z: -90,
            floor: 0,
            label: 'Sturgis Library',
            source: 'pin',
          },
        }),
      );
    },
  },
  {
    name: 'pause',
    zone: 'kennesaw',
    at: [57, 0, 16],
    yaw: 0.6,
    ui: true,
    before: async (page) => {
      await page.evaluate(() => window.__owlworld!.store().setPhase('PAUSED'));
    },
  },
  {
    name: 'photo-mode',
    zone: 'kennesaw',
    at: [57, 0, 16],
    yaw: 0.6,
    ui: true,
    before: async (page) => {
      await page.evaluate(() =>
        window.__owlworld!.store().set({ photo: { drift: false, fov: 45, hour: 19, grid: true } }),
      );
      await page.getByRole('tab', { name: 'Light' }).click();
    },
  },
  { name: 'map-kennesaw', zone: 'kennesaw', at: [57, 0, 16], ui: true, before: open('map') },
  { name: 'map-marietta', zone: 'marietta', at: [47.5, 0, -236], ui: true, before: open('map') },
  {
    name: 'voice-settings',
    zone: 'kennesaw',
    at: [57, 0, 16],
    ui: true,
    hour: 12,
    before: open('settings', { settingsTab: 'voice' }),
  },
];

const server = spawn(process.execPath, ['--import', 'tsx', 'tests/e2e/support/server.ts'], {
  stdio: 'ignore',
});
const browser = await chromium.launch(config.projects?.[0].use?.launchOptions);
const fresh = async (): Promise<Page> => {
  const context = await browser.newContext({
    baseURL: ORIGIN,
    viewport: {
      width: Number(process.env.WIDTH ?? 1280),
      height: Number(process.env.HEIGHT ?? 720),
    },
  });
  const page = await context.newPage();
  await page.addInitScript('globalThis.__name = (fn) => fn');
  page.setDefaultTimeout(60_000);
  // A broken shader only leaves things out of the picture, so say it loudly.
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().includes('Shader')) {
      console.error(message.text().slice(0, 1200));
      process.exitCode = 1;
    }
  });
  return page;
};
/** Holds the hour until everybody nearby has clothes on, which takes a while without a graphics card. */
const gathered = async (page: Page, { hour = 12, term = 'classes' }: Scene): Promise<void> => {
  for (let i = 0; i < 30; i += 1) {
    const expected = await page.evaluate(
      ([at, when]) => {
        window.__owlworld!.hour(at, when);
        return window.__owlworld!.stats().expected ?? 0;
      },
      [hour, term] as const,
    );
    if (i > 1 && expected < 3) return;
    await page.waitForTimeout(2000);
  }
};
const shoot = async (page: Page, name: string): Promise<void> => {
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/${name}.jpg`, type: 'jpeg', quality: 68, timeout: 90_000 });
  console.log(name);
};
const best = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    const store = window.__owlworld!.store();
    store.applyPreset('high');
    store.updateSettings({ dynamicResolution: false });
  });
  await onCampus(page);
};

try {
  for (;;) {
    const up = await fetch(`${ORIGIN}/healthz`).then(
      (reply) => reply.ok,
      () => false,
    );
    if (up) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  const mine = SCENES.filter(({ name }, i) =>
    wanted.length > 0 ? wanted.includes(name) : i % of === part - 1,
  ).concat(
    wanted.filter((name) => name.includes('/') && !name.startsWith('{')).map(doorSide),
    wanted.filter((name) => name.startsWith('{')).map((text) => JSON.parse(text) as Scene),
  );
  if (mine.length > 0) {
    const page = await fresh();
    await enterSolo(page);
    await best(page);
    for (const scene of mine) {
      await page.evaluate((sky) => {
        window.__owlworld!.store().set({ panel: null, photo: null, dialogue: null });
        window.__owlworld!.store().updateSettings({ cameraView: 'third' });
        window.__owlworld!.unchase();
        window.__owlworld!.eye(undefined);
        window.__owlworld!.weather(sky);
      }, scene.weather ?? 'clear');
      await page.evaluate((season) => window.__owlworld!.season(season), scene.season ?? 'summer');
      await page.evaluate(([hour, term]) => window.__owlworld!.hour(hour, term), [
        scene.hour ?? 12,
        scene.term ?? 'classes',
      ] as const);
      await place(page, scene.zone, scene.at, scene.yaw ?? 0);
      await onCampus(page);
      await page.evaluate(([yaw, pitch]) => window.__owlworld!.look(yaw, pitch), [
        scene.yaw ?? 0,
        scene.pitch ?? 0.05,
      ] as const);
      if (scene.eye)
        await page.evaluate(([from, to]) => window.__owlworld!.eye({ from, to }), scene.eye);
      await scene.before?.(page);
      await page.evaluate((ui) => {
        const id = 'acceptance-hide';
        document.getElementById(id)?.remove();
        if (ui) return;
        const style = document.createElement('style');
        style.id = id;
        style.textContent = '.play-layer, .labels, .toasts { display: none !important }';
        document.head.append(style);
      }, scene.ui ?? false);
      await gathered(page, scene);
      await shoot(page, scene.name);
      await page.keyboard.up('KeyW');
    }
    await page.context().close();
  }
  if (wanted.includes('outfits') || (wanted.length === 0 && part === of)) {
    const page = await fresh();
    await page.goto('/');
    await page.getByRole('button', { name: 'Play solo' }).click();
    await page.getByLabel('Character name').fill('Marlow');
    for (let i = 1; i <= 4; i += 1) {
      await page.getByRole('button', { name: 'Surprise me' }).click();
      await shoot(page, `outfit-${i}`);
    }
    /** Picks options by the words on them, one tab at a time. */
    const wear = async (...picks: [tab: string, ...options: string[]][]): Promise<void> => {
      for (const [tab, ...options] of picks) {
        await page.getByRole('tab', { name: tab }).click();
        for (const name of options) {
          const choice = page.getByRole('radio', { name, exact: true }).first();
          await choice.click();
          await expect(choice).toBeChecked();
        }
      }
      await page.waitForTimeout(2500);
    };
    await wear(['Face and hair', 'Short black', 'Natural'], ['Clothes', 'Denim jacket and jeans']);
    await shoot(page, 'hair-fade');
    await wear(['Face and hair', 'Long light brown']);
    await shoot(page, 'hair-braids');
    await wear(['Clothes', 'Leather jacket and cargo trousers'], ['Extras', 'Watch', 'Satchel']);
    await shoot(page, 'clothes-cargo');
    await wear(['Clothes', 'Patterned dress'], ['Extras', 'Bracelet']);
    await shoot(page, 'clothes-dress');
    await page.context().close();
  }
  if (wanted.includes('multiplayer') || (wanted.length === 0 && part === 1)) {
    const [one, two] = [await fresh(), await fresh()];
    await createPlayer(one, 'Marlow');
    await enterWorld(one, 'Maple');
    await createPlayer(two, 'Wren');
    await enterWorld(two, 'Maple');
    await place(one, 'kennesaw', [57, 0, 16], 0.6);
    await place(two, 'kennesaw', [57.4, 0, 12.6], 2.9);
    for (const page of [one, two])
      await page.evaluate(() => {
        window.__owlworld!.hour(12, 'classes');
        window.__owlworld!.weather('clear');
        window.__owlworld!.season('summer');
      });
    await best(one);
    // The other player may be the last face to be built.
    await one.waitForTimeout(12_000);
    await one.evaluate(() => window.__owlworld!.look(0.6, 0.05));
    await two.keyboard.press('Enter');
    await two.getByRole('textbox', { name: 'Message' }).fill('Hi! Library or lunch first?');
    await two.keyboard.press('Enter');
    await one
      .getByRole('list', { name: 'Recent messages' })
      .getByText('Library or lunch')
      .waitFor();
    await shoot(one, 'multiplayer');
  }
} finally {
  await browser.close();
  server.kill();
}
