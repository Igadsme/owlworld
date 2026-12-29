import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { InputManager } from '../src/game/input/InputManager';

describe('InputManager', () => {
  let input: InputManager;
  beforeEach(() => {
    input = new InputManager();
    input.attach();
  });
  afterEach(() => input.detach());
  it('tracks key press and release', () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
    expect(input.pressed('KeyW')).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
    expect(input.pressed('KeyW')).toBe(false);
  });
  it('clears on window blur', () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD' }));
    window.dispatchEvent(new Event('blur'));
    expect(input.pressed('KeyD')).toBe(false);
  });
  it('does not capture keys from connected form controls', () => {
    const button = document.createElement('button');
    document.body.append(button);
    button.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }));
    expect(input.pressed('KeyW')).toBe(false);
    button.remove();
  });
  it('combines movement keys', () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD' }));
    expect(input.movement()).toEqual({ x: 1, z: -1 });
  });
  it('clears and detaches listeners cleanly', () => {
    input.clearKeys();
    expect(input.isAttached).toBe(true);
    input.detach();
    expect(input.isAttached).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
    expect(input.pressed('KeyW')).toBe(false);
  });
});
