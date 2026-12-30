import { describe, expect, it } from 'vitest';
import {
  describeTrip,
  nextStep,
  outdoorSteps,
  planTrip,
  straighten,
} from '../../shared/nav/directions';
import type { Waypoint } from '../../shared/nav/route';
import { getCampus, getPlaces } from '../../shared/world/campus';
import { getInterior } from '../../shared/world/interiors';
import type { Point } from '../../shared/world/types';

const spawn = (id: 'kennesaw' | 'marietta'): Waypoint => {
  const [x, z] = getCampus(id).anchors.spawn;
  return { zone: id, x, z, floor: 0 };
};

describe('directions', () => {
  it('drops wobbles and keeps real corners', () => {
    const wobbly: Point[] = [
      [0, 0],
      [10, 1],
      [20, -1],
      [30, 0],
      [31, 30],
    ];
    expect(straighten(wobbly, 3)).toEqual([
      [0, 0],
      [30, 0],
      [31, 30],
    ]);
  });

  it('knows left from right, with north towards negative z', () => {
    const walk = (points: Point[]): string[] =>
      outdoorSteps('kennesaw', points).map((step) => step.kind);
    // North, then east, then south.
    expect(
      walk([
        [0, 0],
        [0, -40],
        [40, -40],
        [40, 0],
      ]),
    ).toEqual(['ahead', 'right', 'right']);
    expect(
      walk([
        [0, 0],
        [0, -40],
        [-40, -40],
      ]),
    ).toEqual(['ahead', 'left']);
    const [first] = outdoorSteps('kennesaw', [
      [0, 0],
      [0, -10],
    ]);
    expect(first.text).toBe('Head north');
  });

  it('adds up to the length of the walk', () => {
    const from = spawn('kennesaw');
    for (const place of getPlaces('kennesaw').slice(0, 12)) {
      const trip = planTrip(from, {
        zone: 'kennesaw',
        x: place.goal[0],
        z: place.goal[1],
        floor: 0,
      });
      if (!trip) throw new Error(`No way to ${place.name}`);
      const steps = describeTrip(trip, place.name);
      const total = steps.reduce((sum, step) => sum + step.metres, 0);
      expect(steps.at(-1)?.text).toBe(`Arrive at ${place.name}`);
      expect(total).toBeLessThanOrEqual(trip.length + 0.5);
      expect(total).toBeGreaterThan(trip.length * 0.8 - 12);
    }
  });

  it('goes from one campus to a room upstairs on the other', () => {
    const { zone, rooms } = getInterior('marietta/engineering-technology-center');
    const room = rooms.find((candidate) => candidate.floor === 2 && !candidate.locked);
    if (!room) throw new Error('No open room on floor 3');
    const [x, z] = room.center;
    const trip = planTrip(spawn('kennesaw'), { zone, x, z, floor: 2 });
    if (!trip) throw new Error('No trip');
    expect(trip.shuttle).toBe(true);
    const kinds = describeTrip(trip, room.name).map((step) => step.kind);
    const order = ['shuttle', 'in', 'up', 'arrive'].map((kind) =>
      kinds.findIndex((other) => other === kind),
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(0);
    // Two flights are one instruction.
    expect(kinds.filter((kind) => kind === 'up')).toHaveLength(1);
    const back = planTrip({ zone, x, z, floor: 2 }, spawn('marietta'));
    const texts = back && describeTrip(back, 'the start').map((step) => step.text);
    expect(texts).toContain('Take the stairs down to floor 1');
    expect(texts).toContain('Leave Engineering Technology Center by the front door');
  });

  it('says what comes next on the way', () => {
    const corner: Point[] = [
      [0, 0],
      [0, -40],
      [16, -40],
    ];
    expect(nextStep('kennesaw', corner, null, false)).toBe('Turn right in 40 m');
    expect(nextStep('kennesaw', corner.slice(1), null, true)).toBe('Go in the front door');
    expect(nextStep('kennesaw', [[0, 0]], null, false)).toBeNull();
    const inside = 'marietta/engineering-technology-center';
    expect(nextStep(inside, corner, [0, 0, 4], false)).toBe('Take the stairs up');
    expect(nextStep(inside, corner, [8, 4, 0], true)).toBe('Take the stairs down');
    expect(nextStep(inside, corner, [0, 0, 0], true)).toBe('Go out by the front door');
    expect(nextStep(inside, corner, [0, 0, 0], false)).toBeNull();
  });
});
