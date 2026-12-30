import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { InputManager } from '../../src/game/input/InputManager';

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
  it('leaves typing alone, and lets a focused button keep only the keys that press it', () => {
    const press = (target: HTMLElement, code: string): void => {
      target.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
    };
    const field = document.createElement('input');
    const button = document.createElement('button');
    document.body.append(field, button);
    press(field, 'KeyW');
    press(button, 'Space');
    expect(input.pressed('KeyW')).toBe(false);
    expect(input.pressed('Space')).toBe(false);
    press(button, 'KeyW');
    expect(input.pressed('KeyW')).toBe(true);
    field.remove();
    button.remove();
  });
  it('reports a press once and forgets it at the end of the frame', () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' }));
    expect(input.consume('KeyE')).toBe(true);
    expect(input.consume('KeyE')).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyM' }));
    input.endFrame();
    expect(input.consume('KeyM')).toBe(false);
  });
  it('lets Tab reach the interface and ignores browser shortcuts', () => {
    const tab = new KeyboardEvent('keydown', { code: 'Tab', cancelable: true });
    window.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD', ctrlKey: true }));
    expect(input.pressed('KeyD')).toBe(false);
  });
  it('goes on walking after an interruption if the key is still down, and only then', () => {
    const press = (type: string, code: string) =>
      window.dispatchEvent(new KeyboardEvent(type, { code }));
    press('keydown', 'KeyW');
    press('keydown', 'KeyD');
    press('keydown', 'KeyE');
    input.setEnabled(false);
    press('keyup', 'KeyD');
    press('keydown', 'KeyA');
    input.setEnabled(true);
    expect(input.movement()).toEqual({ x: 0, z: -1 });
    expect(input.consume('KeyE')).toBe(false);
    window.dispatchEvent(new Event('blur'));
    expect(input.movement()).toEqual({ x: 0, z: 0 });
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
