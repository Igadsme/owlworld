import { describe, expect, it } from 'vitest';
import { CAMPUS_IDS, getCampus } from '../../shared/world/campus';
import type { Point } from '../../shared/world/types';
import { hipRoof, isSimple } from '../../src/game/world/roofs';
import { signedArea } from '../../src/game/world/shape';

const area = (points: Point[]): number => Math.abs(signedArea(points));
/** Seen from above, the slopes and the flat rest cover the outline exactly once. */
const covered = (outline: Point[], limit: number): number => {
  const { slopes, top } = hipRoof(outline, limit);
  return (
    slopes.reduce((sum, { low, high }) => sum + area([low[0], low[1], high[1], high[0]]), 0) +
    (top.length > 0 ? area(top) : 0)
  );
};

describe('hipped roofs', () => {
  it('meet in a ridge over a plain rectangle', () => {
    const roof = hipRoof(
      [
        [0, 0],
        [20, 0],
        [20, 8],
        [0, 8],
      ],
      10,
    );
    expect(roof.run).toBeCloseTo(4, 1);
    expect(roof.top).toEqual([]);
    expect(roof.slopes).toHaveLength(4);
  });

  it('get over a jog in the wall and around a corner', () => {
    const jog: Point[] = [
      [0, 0],
      [20, 0],
      [20, 8],
      [12, 8],
      [12, 8.6],
      [0, 8.6],
    ];
    expect(hipRoof(jog, 10).run).toBeGreaterThan(3.8);
    const corner: Point[] = [
      [0, 0],
      [30, 0],
      [30, 10],
      [12, 10],
      [12, 30],
      [0, 30],
    ];
    expect(hipRoof(corner, 10).run).toBeGreaterThan(4.9);
    for (const ring of [jog, corner, [...corner].reverse()])
      expect(covered(ring, 10)).toBeCloseTo(area(ring), 0);
  });

  it('cover every residence on both campuses', () => {
    const homes = CAMPUS_IDS.flatMap((id) => getCampus(id).buildings).filter(
      ({ style, context }) => !context && ['residence', 'siding', 'house'].includes(style),
    );
    expect(homes.length).toBeGreaterThan(40);
    for (const { id, ring } of homes) {
      expect(isSimple(ring), id).toBe(true);
      expect(Math.abs(covered(ring, 8) / area(ring) - 1), id).toBeLessThan(0.03);
    }
  });
});
