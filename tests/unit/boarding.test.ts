import { describe, expect, it } from 'vitest';
import { seatPlace, VEHICLES } from '../../shared/traffic/kinds';
import { Boarding, seatAt, wayIn, type Placed } from '../../src/game/scene/boarding';

const frame = { x: 50, y: 2, z: -20, yaw: 0.7 };
const seatOf = (kind: 'sedan' | 'shuttle', seat: number): Placed => ({
  ...seatPlace(kind, seat, frame),
  clip: seat === 0 && kind === 'sedan' ? 'driving' : 'sitting',
  speed: 0,
});
const stand = (right: number, forward: number): Placed => ({
  x: frame.x + Math.cos(frame.yaw) * right - Math.sin(frame.yaw) * forward,
  y: 2,
  z: frame.z - Math.sin(frame.yaw) * right - Math.cos(frame.yaw) * forward,
  facing: 0,
  clip: 'idle',
  speed: 0,
});

describe('getting in and out', () => {
  it('walks to the right door, sits down, and ends where the server put them', () => {
    const boarding = new Boarding();
    const ride = { index: 3, kind: 'sedan' as const, seat: 1 };
    const seat = seatOf('sedan', 1);
    const from = stand(1.6, 1);
    expect(boarding.show('a', from, null, () => frame, 0.05)).toEqual(from);
    let last = from;
    let steps = 0;
    for (; steps < 100; steps += 1) {
      const now = boarding.show('a', seat, ride, () => frame, 0.05);
      // Nobody jumps.
      expect(Math.hypot(now.x - last.x, now.y - last.y, now.z - last.z)).toBeLessThan(0.3);
      last = now;
      if (!boarding.moving('a')) break;
    }
    expect(steps * 0.05).toBeGreaterThan(1);
    expect(steps * 0.05).toBeLessThan(2.2);
    expect(last).toEqual(seat);
  });

  it('gets out the same way, without holding back whoever walks off', () => {
    const boarding = new Boarding();
    const ride = { index: 3, kind: 'sedan' as const, seat: 0 };
    boarding.show('a', seatOf('sedan', 0), ride, () => frame, 0.05);
    const beside = stand(-1.5, 0);
    const first = boarding.show('a', beside, null, () => frame, 0.05);
    expect(Math.hypot(first.x - seatOf('sedan', 0).x, first.z - seatOf('sedan', 0).z)).toBeLessThan(
      0.1,
    );
    for (let i = 0; i < 20; i += 1) boarding.show('a', beside, null, () => frame, 0.05);
    const walking = { ...beside, speed: 2, clip: 'walking' as const };
    expect(boarding.show('a', walking, null, () => frame, 0.05)).toEqual(walking);
  });

  it('finds a seat along the aisle of a shuttle that is already moving', () => {
    const legs = wayIn('shuttle', 20, [1.6, 0, 3.6]);
    expect(legs.at(-1)!.to[2]).toBeCloseTo(VEHICLES.shuttle.seats[20].forward);
    const inside = legs.slice(1, -1);
    for (const { to } of inside) expect(Math.abs(to[0])).toBeLessThan(VEHICLES.shuttle.width / 2);
    const boarding = new Boarding();
    boarding.show('a', stand(1.6, 3.6), null, () => frame, 0.05);
    const moved = { ...frame, x: frame.x + 4 };
    const seat = { ...seatPlace('shuttle', 20, moved), clip: 'sitting' as const, speed: 0 };
    const ride = { index: 1, kind: 'shuttle' as const, seat: 20 };
    let now = seat as Placed;
    for (let i = 0; i < 40; i += 1) now = boarding.show('a', seat, ride, () => moved, 0.05);
    expect(boarding.moving('a')).toBe(true);
    expect(Math.hypot(now.x - moved.x, now.z - moved.z)).toBeLessThan(5.3);
  });

  it('tells who sits where, and leaves people on foot alone', () => {
    const cars = [{ index: 7, kind: 'sedan' as const, at: frame }];
    const { x, y, z } = seatPlace('sedan', 3, frame);
    expect(seatAt(cars, x, y, z)).toEqual({ index: 7, kind: 'sedan', seat: 3 });
    expect(seatAt(cars, x + 4, y, z)).toBeNull();
  });

  it('puts somebody who was brought here from far away straight into the seat', () => {
    const boarding = new Boarding();
    boarding.show('a', stand(40, 0), null, () => frame, 0.05);
    const seat = seatOf('sedan', 0);
    const ride = { index: 3, kind: 'sedan' as const, seat: 0 };
    expect(boarding.show('a', seat, ride, () => frame, 0.05)).toEqual(seat);
  });
});
