import { expect, test } from '@playwright/test';
import type { ZoneId } from '../../shared/world/types';
import { enterSolo, place, watchErrors } from './support/game';

/** Visits every interior over and over; whatever a visit allocates must be given back. */
test('client memory stays level over many building visits', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  await enterSolo(page);
  const rooms: ZoneId[] = ['library', 'union', 'dining', 'founders', 'innovation', 'recreation'];
  const cdp = await page.context().newCDPSession(page);
  const measure = async () => {
    await page.waitForTimeout(600);
    await cdp.send('HeapProfiler.collectGarbage');
    const { usedSize } = await cdp.send('Runtime.getHeapUsage');
    const { nodes, jsEventListeners } = await cdp.send('Memory.getDOMCounters');
    const stats = await page.evaluate(() => window.__owlworld!.stats());
    return {
      heapMb: usedSize / 2 ** 20,
      nodes,
      listeners: jsEventListeners,
      geometries: stats.geometries ?? 0,
      textures: stats.textures ?? 0,
    };
  };
  const tour = async (): Promise<void> => {
    for (const room of rooms) {
      await place(page, room, [0, 0, 4]);
      await place(page, 'campus', [0, 0, 60]);
    }
  };
  await tour();
  const before = await measure();
  for (let i = 0; i < 3; i += 1) await tour();
  const after = await measure();
  console.log(JSON.stringify({ before, after }));
  expect(after.heapMb - before.heapMb).toBeLessThan(12);
  // The crowd on screen differs from moment to moment, so allow for a few people.
  expect(after.geometries - before.geometries).toBeLessThan(40);
  expect(after.textures - before.textures).toBeLessThan(8);
  expect(after.listeners - before.listeners).toBeLessThan(20);
  expect(after.nodes - before.nodes).toBeLessThan(400);
  expect(errors).toEqual([]);
});
