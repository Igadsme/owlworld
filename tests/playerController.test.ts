import { describe, expect, it } from 'vitest';
import { createControllerState, stepPlayer, collides } from '../src/game/math/playerController';
import { WORLD, BUILDING_COLLIDERS } from '../src/game/config';

const config = WORLD;

describe('player controller', () => {
  it('moves forward with normalized input and sprint speed', () => {
    const state = createControllerState(WORLD.spawn);
    const walking = stepPlayer(
      state,
      { x: 0, z: -1, sprint: false, jump: false, reset: false },
      1 / 60,
      config,
      [],
    );
    const sprinting = stepPlayer(
      state,
      { x: 0, z: -1, sprint: true, jump: false, reset: false },
      1 / 60,
      config,
      [],
    );
    expect(sprinting.position[2]).toBeLessThan(walking.position[2]);
    expect(sprinting.movementState).toBe('running');
  });
  it('starts one jump per key press and lands under gravity', () => {
    let state = createControllerState(WORLD.spawn);
    state = stepPlayer(
      state,
      { x: 0, z: 0, sprint: false, jump: true, reset: false },
      1 / 60,
      config,
      [],
    );
    expect(state.grounded).toBe(false);
    expect(state.movementState).toBe('jumping');
    const held = stepPlayer(
      state,
      { x: 0, z: 0, sprint: false, jump: true, reset: false },
      1 / 60,
      config,
      [],
    );
    expect(held.velocityY).toBeLessThan(state.velocityY);
    for (let i = 0; i < 180; i += 1)
      state = stepPlayer(
        state,
        { x: 0, z: 0, sprint: false, jump: false, reset: false },
        1 / 60,
        config,
        [],
      );
    expect(state.grounded).toBe(true);
    expect(state.position[1]).toBe(WORLD.spawn[1]);
  });
  it('slides against building colliders instead of tunneling through them', () => {
    const building = BUILDING_COLLIDERS[0];
    const state = createControllerState([
      building.x,
      WORLD.spawn[1],
      building.z + building.halfZ + 1,
    ]);
    const next = stepPlayer(
      state,
      { x: 0, z: -1, sprint: true, jump: false, reset: false },
      1,
      config,
      [building],
    );
    expect(next.position[2]).toBeGreaterThanOrEqual(
      building.z + building.halfZ - WORLD.playerRadius,
    );
    expect(collides(next.position[0], next.position[2], WORLD.playerRadius, [building])).toBe(
      false,
    );
  });
  it('clamps world boundaries and resets invalid motion', () => {
    const edge = createControllerState([WORLD.width / 2, WORLD.spawn[1], WORLD.depth / 2]);
    const bounded = stepPlayer(
      edge,
      { x: 1, z: 1, sprint: true, jump: false, reset: false },
      1,
      config,
      [],
    );
    expect(bounded.position[0]).toBeLessThan(WORLD.width / 2);
    expect(bounded.position[2]).toBeLessThan(WORLD.depth / 2);
    const reset = stepPlayer(
      bounded,
      { x: 0, z: 0, sprint: false, jump: false, reset: true },
      0,
      config,
      [],
    );
    expect(reset.position).toEqual(WORLD.spawn);
  });
  it('keeps rapid direction changes deterministic', () => {
    let state = createControllerState(WORLD.spawn);
    state = stepPlayer(
      state,
      { x: 1, z: 0, sprint: false, jump: false, reset: false },
      0.016,
      config,
      [],
    );
    state = stepPlayer(
      state,
      { x: -1, z: 0, sprint: false, jump: false, reset: false },
      0.016,
      config,
      [],
    );
    expect(Number.isFinite(state.position[0])).toBe(true);
  });
});
