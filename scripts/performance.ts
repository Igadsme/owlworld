import { spawn } from 'node:child_process';
import os from 'node:os';
import { chromium, type CDPSession, type Page } from '@playwright/test';
import config from '../playwright.config';
import { getInterior } from '../shared/world/interiors';
import type { ZoneId } from '../shared/world/types';
import { LIBRARY, UNION } from '../tests/support/places';
import { enterSolo, onCampus, ORIGIN, place } from '../tests/e2e/support/game';

/**
 * Measures the game in the Chrome that is installed on this computer and prints a table.
 * `npm run performance [low medium high ultra]`. Without a graphics card the frame rates say
 * nothing about real computers; script time, draw calls, triangles, and loading still do.
 */
const SECONDS = 6;
const presets = (process.argv.slice(2).length > 0 ? process.argv.slice(2) : ['low', 'high']) as (
  'low' | 'medium' | 'high' | 'ultra'
)[];
const hosted = Boolean(process.env.CI ?? process.env.PLAYWRIGHT_BROWSERS_PATH);

const server = spawn(process.execPath, ['--import', 'tsx', 'tests/e2e/support/server.ts'], {
  stdio: 'ignore',
});
const browser = await chromium.launch(
  hosted ? config.projects?.[0].use?.launchOptions : { channel: 'chrome', headless: false },
);

interface Sample {
  fps: number;
  low: number;
  worst: number;
}
/** Watches frames go by: the average rate, and the rate of the slowest hundredth. */
const watch = (page: Page): Promise<Sample> =>
  page.evaluate(
    (ms) =>
      new Promise<Sample>((resolve) => {
        const gaps: number[] = [];
        let last = performance.now();
        const start = last;
        const tick = (): void => {
          const now = performance.now();
          gaps.push(now - last);
          last = now;
          if (now - start < ms) {
            requestAnimationFrame(tick);
            return;
          }
          gaps.sort((a, b) => b - a);
          const slow = gaps.slice(0, Math.max(1, Math.ceil(gaps.length / 100)));
          resolve({
            fps: (1000 * gaps.length) / (now - start),
            low: 1000 / (slow.reduce((sum, gap) => sum + gap, 0) / slow.length),
            worst: gaps[0],
          });
        };
        requestAnimationFrame(tick);
      }),
    SECONDS * 1000,
  );

const metric = async (cdp: CDPSession, name: string): Promise<number> => {
  const { metrics } = await cdp.send('Performance.getMetrics');
  return metrics.find((each) => each.name === name)?.value ?? 0;
};

/** Waits until fine detail nearby has been built, so that loading is not counted as playing. */
const settle = async (page: Page): Promise<void> => {
  let [before, same] = [-1, 0];
  for (let i = 0; i < 20 && same < 3; i += 1) {
    await page.waitForTimeout(1500);
    const { geometries } = await page.evaluate(() => window.__owlworld!.stats());
    same = geometries === before ? same + 1 : 0;
    before = geometries ?? 0;
  }
};

const room = (zone: ZoneId): [number, number, number] => {
  const { rooms } = getInterior(zone);
  const lobby = rooms.find((each) => each.kind === 'lobby') ?? rooms[0];
  return [lobby.center[0], 0, lobby.center[1]];
};
const PLACES: { name: string; zone: ZoneId; at: [number, number, number]; yaw: number }[] = [
  { name: 'Campus Green', zone: 'kennesaw', at: [57, 0, 16], yaw: 0.6 },
  { name: 'Student center', zone: UNION, at: room(UNION), yaw: 0.35 },
  { name: 'Library', zone: LIBRARY, at: room(LIBRARY), yaw: 0.25 },
  { name: 'Marietta', zone: 'marietta', at: [47.5, 0, -236], yaw: 0.2 },
];

try {
  for (;;) {
    if (
      await fetch(`${ORIGIN}/healthz`).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  console.log(`${os.type()} ${os.arch()}, ${os.cpus()[0].model}, ${os.cpus().length} threads`);
  for (const preset of presets) {
    const page = await browser.newPage({
      baseURL: ORIGIN,
      viewport: { width: 1440, height: 810 },
    });
    // The TypeScript runner names inner functions with a helper that the page does not have.
    await page.addInitScript('globalThis.__name = (fn) => fn');
    page.setDefaultTimeout(60_000);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    await enterSolo(page);
    await page.evaluate((name) => {
      const store = window.__owlworld!.store();
      store.applyPreset(name);
      store.updateSettings({ dynamicResolution: false });
      window.__owlworld!.hour(12);
      window.__owlworld!.weather('clear');
    }, preset);
    await onCampus(page);
    // The second visit finds the files on this computer, as a returning player does.
    const start = Date.now();
    await page.reload();
    await page.getByRole('button', { name: 'Play solo' }).click();
    await onCampus(page);
    const opened = Date.now() - start;
    if (preset === presets[0]) {
      const card = await page.evaluate(() => {
        const gl = document.createElement('canvas').getContext('webgl2');
        const info = gl?.getExtension('WEBGL_debug_renderer_info');
        return info ? String(gl!.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'unknown';
      });
      console.log(`Graphics: ${card}\n`);
      console.log(
        '| Quality | Place | Scene ready | Average FPS | Slowest 1% | Worst frame | Script a frame | Draw calls | Triangles | Page memory |',
      );
      console.log(`|${' --- |'.repeat(10)}`);
    }
    for (const [i, spot] of PLACES.entries()) {
      const before = Date.now();
      await place(page, spot.zone, spot.at, spot.yaw);
      await onCampus(page);
      const ready = i === 0 ? opened : Date.now() - before;
      await page.evaluate(([yaw]) => window.__owlworld!.look(yaw, 0.08), [spot.yaw]);
      await settle(page);
      const script = await metric(cdp, 'ScriptDuration');
      const sample = await watch(page);
      const busy =
        ((await metric(cdp, 'ScriptDuration')) - script) / Math.max(1, sample.fps * SECONDS);
      const stats = await page.evaluate(() => window.__owlworld!.stats());
      const heap = await metric(cdp, 'JSHeapUsedSize');
      console.log(
        `| ${[
          preset,
          spot.name,
          `${(ready / 1000).toFixed(1)} s`,
          sample.fps.toFixed(0),
          sample.low.toFixed(0),
          `${sample.worst.toFixed(0)} ms`,
          `${(busy * 1000).toFixed(1)} ms`,
          stats.drawCalls ?? 0,
          `${((stats.triangles ?? 0) / 1e6).toFixed(2)} M`,
          `${(heap / 1e6).toFixed(0)} MB`,
        ].join(' | ')} |`,
      );
    }
    await page.close();
  }
} finally {
  await browser.close();
  server.kill();
}
