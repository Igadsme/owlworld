import { expect, test } from '@playwright/test';
import type { CampusId, ZoneId } from '../../shared/world/types';
import { campusOf, getCampus } from '../../shared/world/campus';
import { CLASSROOMS, COMMONS, GYM, LIBRARY, UNION } from '../support/places';
import { enterSolo, place, watchErrors } from './support/game';

const home = (id: CampusId): [number, number, number] => {
  const [x, z] = getCampus(id).anchors.spawn;
  return [x, 0, z];
};
const HOME = { kennesaw: home('kennesaw'), marietta: home('marietta') };

/** Visits buildings on both campuses over and over; whatever a visit allocates must be given back. */
test('client memory stays level over many building visits', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  await enterSolo(page);
  const rooms: ZoneId[] = [LIBRARY, UNION, COMMONS, CLASSROOMS, GYM];
  // Dusk and dawn change what is drawn, so the whole tour happens around noon.
  await page.evaluate(() => window.__owlworld!.hour(11));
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
      await place(page, room, [0, 0, -2]);
      await place(page, campusOf(room), [...HOME[campusOf(room)]]);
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
