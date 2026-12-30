import { afterEach, describe, expect, it } from 'vitest';
import { keyName, keysFor, mainKey, rebind } from '../../shared/core/bindings';
import { DEFAULT_SETTINGS, mergeSettings } from '../../shared/core/settings';
import { Controller, deadzone } from '../../src/game/input/Controller';
import { InputManager } from '../../src/game/input/InputManager';

const press = (type: 'keydown' | 'keyup', code: string): boolean =>
  window.dispatchEvent(new KeyboardEvent(type, { code }));

let input: InputManager | null = null;
afterEach(() => input?.detach());
const listen = (bindings = {}): InputManager => {
  input = new InputManager(bindings);
  input.attach();
  return input;
};

describe('key bindings', () => {
  it('moves an action to a new key and swaps with whatever was there', () => {
    const changed = rebind({}, 'map', 'KeyN')!;
    expect(mainKey(changed, 'map')).toBe('KeyN');
    const swapped = rebind({}, 'map', 'KeyJ')!;
    expect(mainKey(swapped, 'map')).toBe('KeyJ');
    expect(mainKey(swapped, 'journal')).toBe('KeyM');
    // Back to the usual key leaves nothing to remember.
    expect(rebind(changed, 'map', 'KeyM')).toEqual({});
  });

  it('refuses keys that belong to the browser, the window, or the emotes', () => {
    for (const key of ['Escape', 'Tab', 'F5', 'Digit3', 'MetaLeft', 'not a key!'])
      expect(rebind({}, 'jump', key)).toBeNull();
  });

  it('gives up a spare key when another action needs it', () => {
    expect(keysFor({}, 'interact')).toEqual(['KeyE', 'KeyF']);
    const keys = rebind({}, 'photo', 'KeyF')!;
    expect(keysFor(keys, 'interact')).toEqual(['KeyE']);
    expect(keysFor(keys, 'photo')).toEqual(['KeyF']);
  });

  it('names keys the way they are printed', () => {
    expect(['KeyW', 'ShiftLeft', 'ArrowUp', 'Slash', 'Space'].map(keyName)).toEqual([
      'W',
      'Shift',
      'Up',
      '/',
      'Space',
    ]);
  });

  it('keeps good saved keys and drops damaged ones', () => {
    expect(mergeSettings({ keys: { map: 'KeyN' } }).keys).toEqual({ map: 'KeyN' });
    expect(mergeSettings({ keys: { map: 7 } }).keys).toEqual({});
    expect(mergeSettings({ keys: { fly: 'KeyN' } }).keys).toEqual(DEFAULT_SETTINGS.keys);
  });

  it('walks with the chosen keys, and with the old ones no longer', () => {
    const keys = listen({ forward: 'KeyI', left: 'KeyJ' });
    press('keydown', 'KeyW');
    expect(keys.movement()).toEqual({ x: 0, z: 0 });
    press('keydown', 'KeyI');
    press('keydown', 'KeyJ');
    expect(keys.movement()).toEqual({ x: -1, z: -1 });
    keys.bind({});
    expect(keys.movement()).toEqual({ x: 0, z: -1 });
  });

  it('takes a press once, whichever key it came from', () => {
    const keys = listen();
    press('keydown', 'KeyF');
    expect(keys.take('interact')).toBe(true);
    expect(keys.take('interact')).toBe(false);
  });
});

describe('game controller', () => {
  const pad = (axes: number[], down: number[] = []): Gamepad =>
    ({
      connected: true,
      mapping: 'standard',
      axes,
      buttons: Array.from({ length: 17 }, (_, i) => ({
        pressed: down.includes(i),
        value: down.includes(i) ? 1 : 0,
      })),
    }) as unknown as Gamepad;

  it('ignores a stick at rest and reaches full speed at the edge', () => {
    expect(deadzone(0.1, -0.1)).toEqual([0, 0]);
    const [x, y] = deadzone(0, -1);
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(-1);
    expect(Math.hypot(...deadzone(0.9, 0.9))).toBeLessThanOrEqual(1.0001);
  });

  it('walks where the stick points and runs when it is pushed all the way', () => {
    let state = pad([0, -0.6, 0, 0]);
    const keys = listen();
    const controller = new Controller(() => [null, state]);
    controller.update(keys, true);
    expect(keys.movement()).toEqual({ x: 0, z: -1 });
    expect(keys.turn).toBeCloseTo(0);
    expect(keys.sprint).toBe(false);
    state = pad([1, 0, 0.5, 0]);
    const { look } = controller.update(keys, true);
    expect(keys.turn).toBeCloseTo(-Math.PI / 2);
    expect(keys.sprint).toBe(true);
    expect(look[0]).toBeGreaterThan(0);
    state = pad([0, 0, 0, 0]);
    controller.update(keys, true);
    expect(keys.movement()).toEqual({ x: 0, z: 0 });
  });

  it('reports a button once while it is held', () => {
    let state = pad([0, 0, 0, 0], [2, 7]);
    const keys = listen();
    const controller = new Controller(() => [state]);
    expect([...controller.update(keys, true).pressed]).toEqual([2, 7]);
    expect(keys.take('interact')).toBe(true);
    expect(keys.held('talk')).toBe(true);
    expect(controller.update(keys, true).pressed.size).toBe(0);
    expect(keys.take('interact')).toBe(false);
    state = pad([0, 0, 0, 0]);
    controller.update(keys, true);
    expect(keys.held('talk')).toBe(false);
  });

  it('leaves the character alone while a window is open or nothing is plugged in', () => {
    const keys = listen();
    const open = new Controller(() => [pad([0, -1, 0, 0], [0])]);
    expect([...open.update(keys, false).pressed]).toEqual([0]);
    expect(keys.movement()).toEqual({ x: 0, z: 0 });
    expect(keys.jump).toBe(false);
    expect(new Controller(() => [null]).update(keys, true).connected).toBe(false);
    const refused = new Controller(() => {
      throw new Error('Not allowed here');
    });
    expect(refused.update(keys, true).connected).toBe(false);
  });
});
