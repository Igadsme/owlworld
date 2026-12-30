import { describe, expect, it } from 'vitest';
import { getNavGrid } from '../../shared/nav/graph';
import { legHeight } from '../../shared/nav/route';
import { getInterior, INTERIOR_IDS, riserHeight, TIER } from '../../shared/world/interiors';
import { createCollision, getZone } from '../../shared/world/zones';

const HALL = 'kennesaw/willingham-hall';

describe('raised lecture halls', () => {
  it('climb one step at a time and keep their seats on the step they stand on', () => {
    const tiered = INTERIOR_IDS.map(getInterior).filter(({ risers }) => risers.length > 0);
    expect(tiered.length).toBeGreaterThan(5);
    for (const interior of tiered)
      for (const piece of interior.furniture) {
        const floor = piece.floor * interior.floorHeight;
        expect(piece.y - floor).toBeCloseTo(
          riserHeight(interior, piece.floor, piece.x, piece.z),
          5,
        );
      }
  });

  it('can be walked up from the board to the back row', () => {
    const interior = getInterior(HALL);
    const collision = createCollision(HALL);
    const [first] = interior.risers;
    const mine = interior.risers.filter(
      (riser) => riser.floor === first.floor && riser.minX === first.minX,
    );
    const top = Math.max(...mine.map(({ height }) => height));
    expect(top).toBeCloseTo(mine.length * TIER, 5);
    // Up the aisle beside the rows, a step at a time.
    const x = first.maxX - 0.6;
    let y = first.floor * interior.floorHeight;
    for (let z = first.maxZ + 1; z > Math.min(...mine.map(({ minZ }) => minZ)) + 0.5; z -= 0.1)
      y = collision.groundHeight(x, z, y, 0.3);
    expect(y).toBeCloseTo(first.floor * interior.floorHeight + top, 5);
  });

  it('are part of the routes people take', () => {
    const interior = getInterior(HALL);
    const riser = interior.risers.reduce((a, b) => (b.height > a.height ? b : a));
    const grid = getNavGrid(HALL, riser.floor);
    const room = interior.rooms.find(
      ({ rect, floor, kind }) =>
        kind === 'lecture' &&
        floor === riser.floor &&
        riser.minX >= rect.minX - 0.2 &&
        riser.maxX <= rect.maxX + 0.2,
    )!;
    const seat = getZone(HALL).interactables.find(
      (item) =>
        item.kind === 'seat' &&
        item.x > riser.minX &&
        item.x < riser.maxX &&
        item.z > riser.minZ &&
        item.z < riser.maxZ,
    )!;
    const [x, z] = grid.center(grid.nearest(seat.x, seat.z));
    expect(riserHeight(interior, riser.floor, x, z)).toBeGreaterThan(0);
    const path = grid.findPath([room.center[0], room.rect.maxZ - 1], [x, z]);
    expect(path).not.toBeNull();
    const leg = { zone: HALL, floor: riser.floor, points: [], length: 1 } as unknown as Parameters<
      typeof legHeight
    >[0];
    expect(legHeight(leg, x, z, 0)).toBeGreaterThan(riser.floor * interior.floorHeight);
  });
});
