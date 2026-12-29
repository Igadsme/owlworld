import { describe, expect, it } from 'vitest';
import { IDLE_INPUT, stepCharacter } from '../../../shared/core/controller';
import type { Snapshot } from '../../../shared/protocol/binary';
import { createCollision, getZone } from '../../../shared/world/zones';
import { emptyProgress } from '../../../shared/activities/quests';
import { Interpolator, Predictor, ServerClock, TICK } from '../../../src/game/client/prediction';
import {
  advanceRoute,
  campusPoint,
  localGoal,
  planRoute,
  stepTarget,
  trackedStep,
} from '../../../src/game/client/navigation';
import { FrameLimiter, ResolutionGovernor } from '../../../src/game/scene/governor';

const world = createCollision('campus');
const { spawn } = getZone('campus');
const forward = { ...IDLE_INPUT, z: -1 };
const snapshotOf = (predictor: Predictor, ack: number, epoch: number, dx = 0): Snapshot => {
  const { state } = predictor;
  return {
    serverTime: 0,
    ack,
    entities: [],
    self: {
      ...state,
      position: [state.position[0] + dx, state.position[1], state.position[2]],
      epoch,
      animation: 'idle',
    },
  } as unknown as Snapshot;
};

describe('prediction', () => {
  it('teleports on a new epoch, then agrees with an identical simulation', () => {
    const predictor = new Predictor(world, spawn);
    expect(predictor.reconcile(snapshotOf(predictor, 0, 1))).toBe('teleport');
    let server = predictor.state;
    for (let i = 0; i < 10; i += 1) predictor.step(forward);
    for (let i = 0; i < 6; i += 1) server = stepCharacter(server, forward, world);
    const snapshot = {
      ...snapshotOf(predictor, 6, 1),
      self: { ...server, epoch: 1, animation: 'walking' },
    } as unknown as Snapshot;
    expect(predictor.reconcile(snapshot)).toBe('agreed');
    expect(predictor.corrections).toBe(0);
  });

  it('glides out a small disagreement instead of jumping', () => {
    const predictor = new Predictor(world, spawn);
    predictor.reconcile(snapshotOf(predictor, 0, 1));
    const drawn: [number, number, number] = [0, 0, 0];
    predictor.sample(1, 0, drawn);
    const before = drawn[0];
    expect(predictor.reconcile(snapshotOf(predictor, 0, 1, 0.5))).toBe('corrected');
    predictor.sample(1, 0, drawn);
    expect(drawn[0]).toBeCloseTo(before, 3);
    for (let i = 0; i < 90; i += 1) predictor.sample(1, 1 / 60, drawn);
    expect(drawn[0]).toBeCloseTo(before + 0.5, 2);
  });

  it('snaps when the server moved the player far away', () => {
    const predictor = new Predictor(world, spawn);
    predictor.reconcile(snapshotOf(predictor, 0, 1));
    predictor.reconcile(snapshotOf(predictor, 0, 1, 10));
    const drawn: [number, number, number] = [0, 0, 0];
    predictor.sample(1, TICK, drawn);
    expect(drawn[0]).toBeCloseTo(spawn[0] + 10, 2);
  });
});

describe('interpolation and clock', () => {
  const entity = (x: number) =>
    ({ id: 1, x, y: 0, z: 0, facing: 0, animation: 'walking', speaking: false }) as never;
  it('plays back between snapshots, ignores stale ones, and never invents motion past the end', () => {
    const track = new Interpolator();
    expect(track.sample(0)).toBeNull();
    track.push(100, entity(0));
    track.push(200, entity(1));
    track.push(150, entity(99));
    expect(track.sample(150)?.x).toBeCloseTo(0.5);
    expect(track.sample(150)?.speed).toBeCloseTo(10);
    expect(track.sample(900)?.x).toBe(1);
  });
  it('does not slide across a teleport', () => {
    const track = new Interpolator();
    track.push(100, entity(0));
    track.push(200, entity(40));
    expect(track.sample(150)?.x).toBe(40);
  });
  it('estimates the server clock and distrusts slow replies', () => {
    const clock = new ServerClock();
    clock.seed(5000, 0);
    expect(clock.now(0)).toBe(5000);
    clock.observe(1000, 3050, 1100);
    expect(clock.now(1100)).toBe(3100);
    clock.observe(2000, 9000, 4000);
    expect(clock.now(1100)).toBeCloseTo(3100, 0);
    expect(clock.rtt).toBeGreaterThan(100);
  });
});

describe('navigation', () => {
  it('routes to doors of other zones and to exits from inside', () => {
    expect(localGoal('campus', { zone: 'campus', x: 1, z: 2 })).toEqual([1, 2]);
    const door = localGoal('campus', { zone: 'library', x: 0, z: 0 });
    expect(door).toEqual(campusPoint({ zone: 'library', x: 0, z: 0 }));
    expect(localGoal('library', { zone: 'campus', x: 0, z: 0 })[1]).toBeGreaterThan(10);
  });
  it('plans a walkable route, trims it as you go, and drops it when you stray', () => {
    const route = planRoute('campus', [0, 82], { zone: 'library', x: 0, z: 0 })!;
    expect(route.length).toBeGreaterThan(90);
    const later = advanceRoute(route, route.points[0][0], 60)!;
    expect(later.length).toBeLessThan(route.length - 15);
    expect(advanceRoute(route, 60, 82)).toBeNull();
  });
  it('points quest steps at people, things, and markers', () => {
    const progress = emptyProgress();
    expect(trackedStep(progress)).toBeNull();
    progress.quests.orientation = { status: 'active', step: 1, count: 0 } as never;
    const tracked = trackedStep(progress)!;
    expect(tracked.step.text).toContain('Fountain');
    expect(stepTarget(tracked.step, 'campus', [0, 40], () => null)).toMatchObject({ x: 0, z: 10 });
    const talk = { on: 'talk', text: '', match: { npc: 'rowan' } } as never;
    const pose = { zone: 'campus', x: 3, z: 77 } as never;
    expect(stepTarget(talk, 'campus', [0, 0], () => pose)).toEqual({ zone: 'campus', x: 3, z: 77 });
  });
});

describe('frame pacing', () => {
  const feed = (governor: ResolutionGovernor, ms: number, frames: number): void => {
    for (let i = 0; i < frames; i += 1) governor.observe(ms, 16.7);
  };
  it('drops resolution under load, recovers, and stops trying what hurt', () => {
    const governor = new ResolutionGovernor();
    feed(governor, 40, 300);
    expect(governor.scale).toBe(0.5);
    feed(governor, 10, 180);
    expect(governor.scale).toBeCloseTo(0.6);
    feed(governor, 25, 30);
    expect(governor.scale).toBeCloseTo(0.5);
    feed(governor, 10, 600);
    expect(governor.scale).toBeCloseTo(0.5);
    governor.reset();
    expect(governor.scale).toBe(1);
  });
  it('ignores hitches', () => {
    const governor = new ResolutionGovernor();
    feed(governor, 900, 100);
    expect(governor.scale).toBe(1);
  });
  it.each([30, 60])('holds a %i fps limit on a 144 Hz screen', (limit) => {
    const limiter = new FrameLimiter();
    let drawn = 0;
    for (let i = 0; i < 1440; i += 1) if (limiter.allow(i * (1000 / 144), limit)) drawn += 1;
    expect(drawn / 10).toBeGreaterThan(limit * 0.93);
    expect(drawn / 10).toBeLessThan(limit * 1.05);
    expect(limiter.allow(0, 0)).toBe(true);
  });
});
