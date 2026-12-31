import { describe, expect, it } from 'vitest';
import { createCharacterState, IDLE_INPUT } from '../../shared/core/controller';
import { distance2d } from '../../shared/core/math';
import { besideVehicles, stepDrive } from '../../shared/traffic/drive';
import { getFleet, getPosts, lightAt, SIGNAL_CYCLE } from '../../shared/traffic/fleet';
import { seatPlace, VEHICLES } from '../../shared/traffic/kinds';
import { laneAt, nearestOnLane } from '../../shared/traffic/lanes';
import { DWELL, milesPerHour, STATE, Traffic, type Moving } from '../../shared/traffic/Traffic';
import { CAMPUS_IDS, onRoad } from '../../shared/world/campus';
import { createCollision } from '../../shared/world/zones';

const DT = 1 / 15;
/** Noon of a day without meaning, so that lights change as time passes. */
const START = 1e9;
const run = (
  traffic: Traffic,
  seconds: number,
  each?: (t: number) => { x: number; y: number; z: number }[] | void,
): void => {
  for (let i = 0; i < seconds / DT; i += 1)
    traffic.step(DT, START + i * DT * 1000, each?.(i * DT) ?? []);
};
const parked = (traffic: Traffic, kind: Moving['kind']): Moving =>
  traffic.moving.find((it) => it.kind === kind && it.vehicle.home)!;

describe.each(CAMPUS_IDS)('the roads of %s', (id) => {
  const { lanes, stops, vehicles, signals } = getFleet(id);
  const world = createCollision(id);

  it('carry lanes that stay out of buildings and bend gently', () => {
    for (const lane of lanes) {
      expect(lane.length).toBeGreaterThan(300);
      const { minX, maxX, minZ, maxZ } = world.bounds;
      for (let i = 0; i < lane.x.length; i += 1) {
        const [x, z] = [lane.x[i], lane.z[i]];
        if (x < minX + 3 || x > maxX - 3 || z < minZ + 3 || z > maxZ - 3) continue;
        const hit = world.overlaps(x, world.groundHeight(x, z, 200), z, 0.95, 2.5);
        expect(hit, `lane blocked at ${x.toFixed(0)}, ${z.toFixed(0)}`).toBe(false);
        expect(lane.limit[i]).toBeGreaterThan(1);
      }
    }
  });

  it('have shuttle stops beside the road, where people can stand', () => {
    expect(stops.length).toBeGreaterThan(4);
    for (const stop of stops) {
      expect(onRoad(id, stop.x, stop.z), stop.name).toBe(false);
      const y = world.groundHeight(stop.x, stop.z, 200);
      expect(world.overlaps(stop.x, y, stop.z, 0.3, 1.7), stop.name).toBe(false);
      const at = laneAt(lanes[0], stop.s);
      expect(distance2d(at.x, at.z, stop.x, stop.z)).toBeLessThan(9);
      expect(nearestOnLane(lanes[0], at.x, at.z)).toBeCloseTo(stop.s, -1);
    }
    expect(getPosts(id).filter((post) => post.kind === 'stop')).toHaveLength(stops.length);
  });

  it('park borrowed vehicles on free ground', () => {
    for (const { home, kind } of vehicles) {
      if (!home) continue;
      const y = world.groundHeight(home.x, home.z, 200);
      const { width } = VEHICLES[kind];
      expect(world.overlaps(home.x, y, home.z, width / 2, 1.4), `${kind} ${home.x}`).toBe(false);
    }
  });

  it('never show green to crossing traffic', () => {
    for (const signal of signals)
      for (let t = 0; t < SIGNAL_CYCLE; t += 0.5) {
        const now = START + t * 1000;
        const ways = [0, Math.PI / 2].map((turn) => lightAt(signal, signal.axis + turn, now));
        expect(ways.filter((light) => light !== 'red').length).toBeLessThan(2);
      }
  });

  it('keep moving for ten minutes, and serve every stop', () => {
    const traffic = new Traffic(id);
    const visited = new Set<string>();
    const far = traffic.moving.map(() => 0);
    let longest = 0;
    run(traffic, 600, () => {
      traffic.moving.forEach((it, i) => {
        far[i] += it.speed * DT;
        longest = Math.max(longest, it.blocked);
        if (it.doors && it.served) visited.add(it.served);
      });
    });
    expect([...visited].sort()).toEqual(stops.map((stop) => stop.id).sort());
    expect(longest).toBeLessThan(30);
    traffic.moving.forEach((it, i) => {
      if (it.vehicle.home) expect(far[i]).toBe(0);
      else expect(far[i], `${it.kind} ${i}`).toBeGreaterThan(400);
    });
    // Two simulations of the same minutes agree.
    const again = new Traffic(id);
    run(again, 600);
    expect(again.moving.map((it) => it.s)).toEqual(traffic.moving.map((it) => it.s));
  });
});

describe('shuttles', () => {
  const untilDoors = (traffic: Traffic): Moving => {
    let found: Moving | undefined;
    for (let i = 0; i < 6000 && !found; i += 1) {
      traffic.step(DT, START + i * DT * 1000, []);
      found = traffic.moving.find((it) => it.doors);
    }
    return found!;
  };

  it('let people on at an open door only, seat by seat until full', () => {
    const traffic = new Traffic('kennesaw');
    const early = traffic.moving.find((it) => it.kind === 'shuttle')!;
    const [shut] = traffic.doorsOf(early);
    expect(traffic.canBoard(early, shut.x, early.y, shut.z)).toBe(false);
    const bus = untilDoors(traffic);
    const [door] = traffic.doorsOf(bus);
    expect(traffic.stateOf(bus) & STATE.doors).toBeTruthy();
    expect(traffic.canBoard(bus, door.x, bus.y, door.z)).toBe(true);
    expect(traffic.canBoard(bus, door.x, bus.y + 5, door.z)).toBe(false);
    expect(traffic.canBoard(bus, door.x + 12, bus.y, door.z)).toBe(false);
    expect(traffic.nextStop(bus)!.id).toBe(bus.served);
    const { seats } = VEHICLES.shuttle;
    const taken = seats.map((_, i) => traffic.board(bus, `p${i}`));
    expect(taken).toEqual(seats.map((_, i) => i));
    expect(traffic.board(bus, 'late')).toBe(-1);
    expect(traffic.canBoard(bus, door.x, bus.y, door.z)).toBe(false);
    traffic.leave(bus, 'p2');
    expect(traffic.board(bus, 'late')).toBe(2);
    expect(traffic.stateOf(bus) & STATE.occupied).toBeTruthy();
    const places = seats.map((_, i) => seatPlace('shuttle', i, bus));
    for (const place of places)
      expect(distance2d(place.x, place.z, bus.x, bus.z)).toBeLessThan(VEHICLES.shuttle.length / 2);
  });

  it('hold the doors for somebody in the doorway, then drive on', () => {
    const traffic = new Traffic('kennesaw');
    const bus = untilDoors(traffic);
    const [door] = traffic.doorsOf(bus);
    const blocker = [{ ...door, y: bus.y }];
    for (let t = 0; t < DWELL + 8; t += DT) traffic.step(DT, START + t * 1000, blocker);
    expect(bus.doors).toBe(true);
    for (let t = 0; t < 12; t += DT) traffic.step(DT, START + 40_000 + t * 1000, []);
    expect(bus.doors).toBe(false);
    expect(bus.speed).toBeGreaterThan(0);
    expect(traffic.nextStop(bus)!.id).not.toBe(bus.served);
  });

  it('are announced at every stop, sooner as they come closer', () => {
    const traffic = new Traffic('marietta');
    const first = traffic.arrivals();
    expect(first.map((it) => it.stop).sort()).toEqual(
      traffic.fleet.stops.map((it) => it.id).sort(),
    );
    const waiting = first.find((it) => it.seconds > 25)!;
    run(traffic, 8);
    const later = traffic.arrivals().find((it) => it.stop === waiting.stop)!;
    expect(later.seconds).toBeLessThan(waiting.seconds + 6);
    expect(traffic.nextStop(parked(traffic, 'bike'))).toBeNull();
  });
});

describe('drivers', () => {
  it('stop for a person in the road and go on afterwards', () => {
    const traffic = new Traffic('kennesaw');
    run(traffic, 12);
    const it = traffic.moving.find((one) => one.kind !== 'shuttle' && one.speed > 6)!;
    const lane = traffic.fleet.lanes[it.vehicle.lane!];
    const spot = laneAt(lane, it.s + 30);
    let nearest = Infinity;
    for (let t = 0; t < 14; t += DT) {
      traffic.step(DT, START + 12_000 + t * 1000, [{ ...spot, y: it.y }]);
      const nose = laneAt(lane, it.s + VEHICLES[it.kind].length / 2);
      nearest = Math.min(nearest, distance2d(nose.x, nose.z, spot.x, spot.z));
    }
    expect(nearest).toBeGreaterThan(0.5);
    expect(it.speed).toBeLessThan(1);
    const { s } = it;
    for (let t = 0; t < 12; t += DT) traffic.step(DT, START + 60_000 + t * 1000, []);
    expect(it.s).not.toBeCloseTo(s, 0);
  });

  it('put a forgotten vehicle back when nobody is looking', () => {
    const traffic = new Traffic('kennesaw');
    const bike = parked(traffic, 'bike');
    const home = bike.vehicle.home!;
    expect(traffic.canBoard(bike, bike.x + 1, bike.y, bike.z)).toBe(true);
    expect(traffic.board(bike, 'ann')).toBe(0);
    traffic.steer(bike, { x: home.x + 60, y: bike.y, z: home.z, yaw: 1, speed: 4, wheel: 0 });
    run(traffic, 90);
    expect(bike.x).toBe(home.x + 60);
    // Braking for whoever stands in front.
    const ahead = { x: bike.x - Math.sin(1) * 3, y: bike.y, z: bike.z - Math.cos(1) * 3 };
    traffic.step(DT, START, [ahead]);
    expect(bike.cap).toBeLessThan(5);
    traffic.leave(bike, 'ann');
    expect(bike.speed).toBe(0);
    run(traffic, 90, () => [{ x: bike.x + 5, y: bike.y, z: bike.z }]);
    expect(bike.x).toBe(home.x + 60);
    run(traffic, 5);
    expect([bike.x, bike.z]).toEqual([home.x, home.z]);
    expect(milesPerHour(10)).toBe(22);
  });
});

describe('behind the wheel', () => {
  const world = createCollision('kennesaw');
  const lane = getFleet('kennesaw').lanes[0];
  const open = laneAt(lane, 120);
  const start = createCharacterState(
    [open.x, world.groundHeight(open.x, open.z, 200), open.z],
    open.yaw,
  );
  const drive = (
    from: typeof start,
    input: Partial<typeof IDLE_INPUT>,
    ticks: number,
    kind: 'sedan' | 'bike' = 'sedan',
    cap?: number,
  ): typeof start => {
    let state = from;
    for (let i = 0; i < ticks; i += 1)
      state = stepDrive(state, { ...IDLE_INPUT, ...input }, world, kind, 'kennesaw', cap);
    return state;
  };
  const speed = (state: typeof start): number => Math.hypot(state.velocity[0], state.velocity[2]);

  it('speeds up, rolls out, brakes, and backs up', () => {
    const fast = drive(start, { z: -1 }, 45);
    expect(speed(fast)).toBeGreaterThan(3);
    const travelled = [fast.position[0] - start.position[0], fast.position[2] - start.position[2]];
    expect(travelled[0] * -Math.sin(open.yaw) + travelled[1] * -Math.cos(open.yaw)).toBeGreaterThan(
      2,
    );
    const rolled = drive(fast, {}, 15);
    const braked = drive(fast, { jump: true }, 15);
    expect(speed(rolled)).toBeLessThan(speed(fast));
    expect(speed(braked)).toBeLessThan(speed(rolled));
    const back = drive(start, { z: 1 }, 30);
    expect(speed(back)).toBeLessThanOrEqual(2.5);
    const moved = [back.position[0] - start.position[0], back.position[2] - start.position[2]];
    expect(moved[0] * -Math.sin(open.yaw) + moved[1] * -Math.cos(open.yaw)).toBeLessThan(0);
  });

  it('steers only while rolling, right for right', () => {
    expect(drive(start, { x: 1 }, 30).facing).toBeCloseTo(start.facing, 4);
    const right = drive(start, { x: 1, z: -1 }, 30);
    const left = drive(start, { x: -1, z: -1 }, 30);
    const turn = (state: typeof start): number =>
      Math.atan2(Math.sin(state.facing - start.facing), Math.cos(state.facing - start.facing));
    expect(turn(right)).toBeLessThan(-0.05);
    expect(turn(left)).toBeGreaterThan(0.05);
  });

  it('obeys the limit it is given and never passes through a wall', () => {
    expect(speed(drive(start, { z: -1, sprint: true }, 60, 'sedan', 1.5))).toBeLessThan(1.6);
    let state = start;
    for (let i = 0; i < 900; i += 1) {
      state = drive(state, { z: -1, sprint: true }, 1, 'bike');
      const [x, y, z] = state.position;
      expect(world.overlaps(x, y, z, 0.05, 1)).toBe(false);
    }
  });

  it('keeps people on foot out of car bodies', () => {
    const body = { kind: 'sedan' as const, x: open.x, y: start.position[1], z: open.z, yaw: 0.4 };
    const out = besideVehicles(start, [body], world, 0.34);
    expect(distance2d(out.position[0], out.position[2], open.x, open.z)).toBeGreaterThan(1.2);
    expect(besideVehicles(start, [{ ...body, x: body.x + 40 }], world, 0.34)).toBe(start);
    expect(besideVehicles(start, [{ ...body, y: body.y + 9 }], world, 0.34)).toBe(start);
  });
});
