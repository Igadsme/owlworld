import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../shared/core/appearance';
import { TICK_RATE } from '../../shared/core/controller';
import { distance2d, wrapAngle } from '../../shared/core/math';
import { HOUR_MS } from '../../shared/env/clock';
import { ACHIEVEMENTS, emptyProgress } from '../../shared/activities/quests';
import { decodeSnapshot, LOOSE_BALLS, type Snapshot } from '../../shared/protocol/binary';
import { clientMessageSchema, type ServerMessage } from '../../shared/protocol/messages';
import {
  BALL_REACH,
  BALLS,
  ballsIn,
  hoopsIn,
  LooseBall,
  targetHoop,
  type Body,
} from '../../shared/sim/LooseBalls';
import { WorldSim } from '../../shared/sim/WorldSim';
import { getInterior } from '../../shared/world/interiors';
import { createCollision, ZONE_IDS } from '../../shared/world/zones';

const GYM = 'kennesaw/siegel-recreation-center';
const collision = createCollision(GYM);
const [HOOP] = hoopsIn(GYM);
const FLOOR = ballsIn(GYM)[0].y - BALLS.basketball.radius;

/** Somebody that far out from the basket, looking at it. */
const shooter = (out: number, patch: Partial<Body> = {}): Body => {
  const x = HOOP.x + HOOP.outX * out;
  const z = HOOP.z + HOOP.outZ * out;
  const facing = Math.atan2(HOOP.outX, HOOP.outZ);
  return { id: 'ann', x, y: FLOOR, z, vx: 0, vz: 0, facing, ...patch };
};
/** Shoots from there, and says who scored. */
const shoot = (body: Body, tick: number): string | null => {
  const ball = new LooseBall(ballsIn(GYM)[0]);
  ball.throwBy(body, targetHoop(GYM, body.x, body.z, body.facing), tick, collision);
  for (let i = 1; i < 90; i += 1) {
    const by = ball.step([body], collision, hoopsIn(GYM), tick + i);
    if (by) return by;
  }
  return null;
};

describe('loose balls', () => {
  it('lie on the floor within reach, in front of every basket and on both campuses', () => {
    const zones = ZONE_IDS.filter((zone) => ballsIn(zone).length > 0);
    expect(zones.length).toBeGreaterThanOrEqual(6);
    for (const zone of zones) {
      const balls = ballsIn(zone);
      expect(balls.length, zone).toBe(Math.max(1, hoopsIn(zone).length));
      const world = createCollision(zone);
      for (const { x, y, z, kind } of balls)
        expect(y - world.groundHeight(x, z, y)).toBeCloseTo(BALLS[kind].radius, 5);
    }
  });

  it('go in nearly always from close by and seldom from far or on the run', () => {
    const rate = (body: Body): number => {
      let hits = 0;
      for (let i = 0; i < 100; i += 1) if (shoot(body, i * 97)) hits += 1;
      return hits;
    };
    const near = rate(shooter(2));
    const far = rate(shooter(8.5));
    const running = rate(shooter(5, { vx: 5 }));
    const still = rate(shooter(5));
    expect(near).toBeGreaterThan(90);
    expect(far).toBeLessThan(near - 20);
    expect(far).toBeGreaterThan(5);
    expect(running).toBeLessThan(still - 20);
    // The same shot always ends the same way.
    expect(shoot(shooter(8.5), 42)).toBe(shoot(shooter(8.5), 42));
  });

  it('are only aimed at a basket the player looks at', () => {
    const { x, z, facing } = shooter(4);
    expect(targetHoop(GYM, x, z, facing)).toBe(HOOP);
    expect(targetHoop(GYM, x, z, wrapAngle(facing + Math.PI))).not.toBe(HOOP);
    expect(targetHoop('kennesaw', x, z, facing)).toBeNull();
  });

  it('roll out, stay inside the walls, and return when forgotten', () => {
    const { walls } = getInterior(GYM);
    expect(walls.length).toBeGreaterThan(0);
    const ball = new LooseBall(ballsIn(GYM)[0]);
    const away = shooter(4, { facing: 0.7 });
    for (let round = 0; round < 12; round += 1) {
      ball.throwBy({ ...away, x: ball.x, z: ball.z, facing: round * 0.9 }, null, 0, collision);
      for (let i = 1; i < 25 * TICK_RATE; i += 1) {
        ball.step([], collision, hoopsIn(GYM), i);
        expect(ball.y).toBeGreaterThan(FLOOR);
      }
      expect(ball.atRest).toBe(true);
      expect(collision.overlaps(ball.x, ball.y - 0.05, ball.z, 0.05, 0.1)).toBe(false);
    }
    ball.step([], collision, hoopsIn(GYM), 130 * TICK_RATE);
    expect(ball.home).toBe(true);
  });

  it('roll away from whoever walks into them, and fall when their holder is gone', () => {
    const ball = new LooseBall(ballsIn(GYM)[0]);
    const { x, z } = ball;
    ball.step([shooter(0, { x: x - 0.3, z, vx: 3 })], collision, [], 1);
    expect(ball.vx).toBeGreaterThan(1);
    ball.take('ann', 2);
    ball.step([shooter(4)], collision, [], 3);
    expect(ball.y).toBeCloseTo(FLOOR + 1.12);
    ball.step([], collision, [], 4);
    expect(ball.holder).toBeNull();
    for (let i = 5; i < 400; i += 1) ball.step([], collision, [], i);
    expect(ball.y).toBeCloseTo(FLOOR + BALLS.basketball.radius, 2);
  });
});

describe('playing with a ball', () => {
  let sent: { to: string; message: ServerMessage }[];
  let frames: Map<string, Snapshot>;
  let sim: WorldSim;
  let now: number;
  const tick = (count = 1): void => {
    for (let i = 0; i < count; i += 1) {
      now += 1000 / TICK_RATE;
      sim.step();
    }
  };
  const holding = (to: string): (number | null)[] =>
    sent.flatMap((item) =>
      item.to === to && item.message.t === 'holding' ? [item.message.ball] : [],
    );
  const baskets = (to: string) =>
    sent.filter((item) => item.to === to && item.message.t === 'basket');
  const join = (id: string): void => {
    sim.join({
      id,
      name: id,
      appearance: DEFAULT_APPEARANCE,
      guest: false,
      staff: false,
      progress: emptyProgress(),
      inventory: {},
    });
  };
  /** Next to the first ball, facing its basket. */
  const toBall = (id: string, aside = 0.8): void => {
    const [{ x, z }] = ballsIn(GYM);
    sim.place(id, GYM, [x, FLOOR, z + aside], Math.atan2(-(HOOP.x - x), -(HOOP.z - z - aside)));
  };
  const ballSeen = (id: string) =>
    frames.get(id)!.entities.find((entity) => entity.id === LOOSE_BALLS)!;

  beforeEach(() => {
    sent = [];
    frames = new Map();
    now = 3 * HOUR_MS;
    sim = new WorldSim(
      {
        send: (to, message) => sent.push({ to, message }),
        sendBinary: (to, frame) => {
          const snapshot = decodeSnapshot(frame);
          if (snapshot) frames.set(to, snapshot);
        },
        hidden: () => false,
      },
      () => now,
    );
    join('ann');
    join('bob');
    toBall('ann');
    toBall('bob', -0.8);
    tick(2);
  });

  it('picks it up, shoots, and tells the room who scored', () => {
    let tries = 0;
    for (; tries < 30 && baskets('bob').length === 0; tries += 1) {
      const at = ballSeen('ann');
      sim.place('ann', GYM, [at.x, FLOOR, at.z]);
      tick(2);
      sim.handle('ann', { t: 'ball' });
      expect(holding('ann').at(-1)).toBe(0);
      const { x, z } = shooter(3);
      sim.place('ann', GYM, [x, FLOOR, z], shooter(3).facing);
      tick(12);
      expect(ballSeen('bob').y).toBeCloseTo(FLOOR + 1.12, 1);
      sim.handle('ann', { t: 'ball' });
      expect(holding('ann').at(-1)).toBeNull();
      tick(60);
    }
    expect(baskets('bob')[0].message).toEqual({ t: 'basket', by: 'ann', metres: 3 });
    expect(baskets('ann')).toHaveLength(1);
    expect(sim.get('ann')!.progress.stats.basket).toBe(1);
    expect(sim.get('bob')!.progress.stats.basket).toBeUndefined();
    expect(ACHIEVEMENTS.some(({ name }) => name === 'Nothing but Net')).toBe(true);
  });

  it('refuses what a dishonest client might ask for', () => {
    // The message carries no ball, no aim, and no score.
    for (const extra of [{ ball: 3 }, { x: 1, z: 2 }, { scored: true }])
      expect(clientMessageSchema.safeParse({ t: 'ball', ...extra }).success).toBe(false);
    expect(clientMessageSchema.safeParse({ t: 'ball' }).success).toBe(true);
    // Out of reach.
    toBall('ann', BALL_REACH + 0.6);
    sim.handle('ann', { t: 'ball' });
    expect(holding('ann')).toEqual([]);
    // Out of somebody else's hands.
    sim.handle('bob', { t: 'ball' });
    toBall('ann');
    tick(12);
    sim.handle('ann', { t: 'ball' });
    expect(holding('bob')).toEqual([0]);
    expect(holding('ann')).toEqual([]);
    // Faster than hands can move.
    for (let i = 0; i < 20; i += 1) sim.handle('bob', { t: 'ball' });
    expect(holding('bob')).toEqual([0, null]);
  });

  it('is let go of by leaving the room or the game', () => {
    sim.handle('ann', { t: 'ball' });
    sim.place('ann', 'kennesaw', [31, 28, -5]);
    expect(holding('ann')).toEqual([0, null]);
    tick(60);
    const [{ x, z }] = ballsIn(GYM);
    const at = ballSeen('bob');
    expect(at.y).toBeLessThan(FLOOR + 0.5);
    expect(distance2d(at.x, at.z, x, z)).toBeLessThan(3);
    sim.place('bob', GYM, [at.x, FLOOR, at.z]);
    sim.handle('bob', { t: 'ball' });
    expect(holding('bob')).toEqual([0]);
    sim.leave('bob');
    join('eve');
    sim.place('eve', GYM, [at.x, FLOOR, at.z]);
    tick(30);
    sim.handle('eve', { t: 'ball' });
    expect(holding('eve')).toEqual([0]);
  });
});
