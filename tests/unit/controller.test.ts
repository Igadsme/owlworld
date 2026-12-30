import { describe, expect, it } from 'vitest';
import { boxAt, CollisionWorld } from '../../shared/core/collision';
import {
  createCharacterState,
  IDLE_INPUT,
  MOVEMENT,
  recoverCharacter,
  stepCharacter,
  TICK_RATE,
  type CharacterInput,
  type CharacterState,
} from '../../shared/core/controller';

const bounds = { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };
const open = new CollisionWorld(bounds, []);
const input = (patch: Partial<CharacterInput>): CharacterInput => ({ ...IDLE_INPUT, ...patch });

function run(
  state: CharacterState,
  patch: Partial<CharacterInput>,
  ticks: number,
  world = open,
): CharacterState {
  for (let i = 0; i < ticks; i += 1) state = stepCharacter(state, input(patch), world);
  return state;
}

describe('character controller', () => {
  it('walks forward and sprints faster', () => {
    const start = createCharacterState([0, 0, 0]);
    const walked = run(start, { z: -1 }, TICK_RATE);
    const sprinted = run(start, { z: -1, sprint: true }, TICK_RATE);
    expect(walked.movement).toBe('walking');
    expect(sprinted.movement).toBe('running');
    expect(walked.position[2]).toBeLessThan(-MOVEMENT.walkSpeed * 0.9);
    expect(sprinted.position[2]).toBeLessThan(walked.position[2] - 2);
  });
  it('does not move faster diagonally', () => {
    const straight = run(createCharacterState([0, 0, 0]), { z: -1 }, 60);
    const diagonal = run(createCharacterState([0, 0, 0]), { z: -1, x: 1 }, 60);
    expect(Math.hypot(diagonal.position[0], diagonal.position[2])).toBeLessThanOrEqual(
      Math.abs(straight.position[2]) + 0.2,
    );
  });
  it('jumps once per key press, falls, and lands', () => {
    let state = stepCharacter(createCharacterState([0, 0, 0]), input({ jump: true }), open);
    expect(state.grounded).toBe(false);
    expect(state.movement).toBe('jumping');
    let peak = 0;
    const states = new Set<string>();
    for (let i = 0; i < 60; i += 1) {
      state = stepCharacter(state, input({ jump: true }), open);
      peak = Math.max(peak, state.position[1]);
      states.add(state.movement);
    }
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThan(1.5);
    expect(states).toContain('falling');
    expect(state.grounded).toBe(true);
    expect(state.position[1]).toBe(0);
  });
  it('stops at walls, slides along them, and settles to idle', () => {
    const wall = new CollisionWorld(bounds, [boxAt(0, -5, 20, 1, 0, 4)]);
    const stopped = run(createCharacterState([0, 0, 0]), { z: -1, sprint: true }, 90, wall);
    expect(stopped.position[2]).toBeCloseTo(-4.5 + MOVEMENT.radius, 2);
    expect(stopped.movement).toBe('idle');
    const slid = run(stopped, { z: -1, x: 1 }, 30, wall);
    expect(slid.position[0]).toBeGreaterThan(1.5);
    expect(slid.position[2]).toBeCloseTo(-4.5 + MOVEMENT.radius, 2);
  });
  it('is pushed out when it starts inside a solid', () => {
    const solid = new CollisionWorld(bounds, [boxAt(0, 0, 4, 4, 0, 4)]);
    const state = run(createCharacterState([1.5, 0, 0]), {}, 1, solid);
    expect(solid.overlaps(...state.position, MOVEMENT.radius, MOVEMENT.height)).toBe(false);
  });
  it('climbs ramps, steps onto low ledges, and walks back down without floating', () => {
    const world = new CollisionWorld(
      bounds,
      [boxAt(0, -12, 4, 8, 3.7, 4)],
      { surfaces: [{ minX: -2, maxX: 2, minZ: -8, maxZ: 0, y0: 4, y1: 0, axis: 'z' }] },
    );
    const up = run(createCharacterState([0, 0, 1]), { z: -1 }, 95, world);
    expect(up.position[1]).toBeCloseTo(4, 1);
    const down = run(up, { z: 1 }, 110, world);
    expect(down.position[1]).toBe(0);
    expect(down.grounded).toBe(true);
  });
  it('respects world bounds', () => {
    const state = run(createCharacterState([49, 0, 49]), { x: 1, z: 1, sprint: true }, 60);
    expect(state.position[0]).toBeCloseTo(50 - MOVEMENT.radius);
    expect(state.position[2]).toBeCloseTo(50 - MOVEMENT.radius);
  });
  it('passes open doors and is blocked by closed ones', () => {
    const world = new CollisionWorld(bounds, [boxAt(0, -3, 4, 0.2, 0, 3, 'door')]);
    expect(run(createCharacterState([0, 0, 0]), { z: -1 }, 60, world).position[2]).toBeGreaterThan(
      -3,
    );
    world.openDoors.add('door');
    expect(run(createCharacterState([0, 0, 0]), { z: -1 }, 60, world).position[2]).toBeLessThan(-4);
  });
  it('replays identically from float32 state', () => {
    let a = createCharacterState([1.25, 0, 3.5]);
    for (let i = 0; i < 40; i += 1) a = stepCharacter(a, input({ x: 1, z: -1, yaw: 0.7 }), open);
    const copy: CharacterState = {
      ...a,
      position: [...new Float32Array(a.position)] as [number, number, number],
      velocity: [...new Float32Array(a.velocity)] as [number, number, number],
    };
    expect(run(copy, { z: 1, yaw: 2 }, 50)).toEqual(run(a, { z: 1, yaw: 2 }, 50));
  });
  it('recovers from corrupt or fallen state', () => {
    const lost = createCharacterState([0, -40, 0]);
    expect(recoverCharacter(lost, [1, 0, 2]).position).toEqual([1, 0, 2]);
    const fine = createCharacterState([3, 0, 3]);
    expect(recoverCharacter(fine, [1, 0, 2])).toBe(fine);
  });
  it('raycasts against solids for the camera', () => {
    const world = new CollisionWorld(bounds, [boxAt(0, -5, 4, 1, 0, 4)]);
    expect(world.raycast([0, 1, 0], [0, 1, -10])).toBeCloseTo(0.45);
    expect(world.raycast([0, 1, 0], [0, 1, 10])).toBe(1);
    expect(world.raycast([0, 6, 0], [0, 6, -10])).toBe(1);
  });
});
