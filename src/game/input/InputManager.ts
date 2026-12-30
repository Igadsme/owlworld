/** Keys the page must not act on (scrolling, quick find) while the campus has focus. */
const PREVENT = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'Space',
  'ShiftLeft',
  'ShiftRight',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Slash',
]);

const PRESSES_BUTTONS = new Set(['Space', 'Enter', 'Tab']);

/** Whether the focused element needs this key: text boxes take all of them, buttons only a few. */
export function claimsKey(target: EventTarget | null, code: string): boolean {
  if (!(target instanceof HTMLElement) || !target.isConnected) return false;
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName) || target.isContentEditable)
    return true;
  return ['BUTTON', 'A'].includes(target.tagName) && PRESSES_BUTTONS.has(code);
}

export class InputManager {
  private readonly keys = new Set<string>();
  private readonly pressedOnce = new Set<string>();
  private attached = false;
  /** The event that gave the keyboard back, such as Enter sending a chat line. It is not a command. */
  private spent: Event | undefined;
  /** False while a panel, menu, or chat box owns the keyboard. */
  enabled = true;

  private readonly onDown = (event: KeyboardEvent): void => {
    if (!this.enabled || event === this.spent || event.ctrlKey || event.metaKey || event.altKey)
      return;
    if (claimsKey(event.target, event.code)) return;
    if (!this.keys.has(event.code)) this.pressedOnce.add(event.code);
    this.keys.add(event.code);
    if (PREVENT.has(event.code)) event.preventDefault();
  };
  private readonly onUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
  };
  private readonly clear = (): void => {
    this.keys.clear();
    this.pressedOnce.clear();
  };

  attach(): void {
    if (this.attached) return;
    window.addEventListener('keydown', this.onDown);
    window.addEventListener('keyup', this.onUp);
    window.addEventListener('blur', this.clear);
    this.attached = true;
  }

  detach(): void {
    if (!this.attached) return;
    window.removeEventListener('keydown', this.onDown);
    window.removeEventListener('keyup', this.onUp);
    window.removeEventListener('blur', this.clear);
    this.clear();
    this.attached = false;
  }

  get isAttached(): boolean {
    return this.attached;
  }

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    this.spent = enabled ? window.event : undefined;
    // A key that is still down when play goes on counts again, so nobody has to let go and press
    // it anew after a door or a message. Presses made in between do not fire late.
    this.pressedOnce.clear();
  }

  clearKeys(): void {
    this.clear();
  }

  pressed(code: string): boolean {
    return this.keys.has(code);
  }

  /** True once per physical key press. */
  consume(code: string): boolean {
    return this.pressedOnce.delete(code);
  }

  /** Forgets presses nobody asked about, so they cannot fire later. */
  endFrame(): void {
    this.pressedOnce.clear();
  }

  movement(): { x: number; z: number } {
    const axis = (positive: string[], negative: string[]): number =>
      Number(positive.some((code) => this.pressed(code))) -
      Number(negative.some((code) => this.pressed(code)));
    return {
      x: axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']),
      z: axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']),
    };
  }

  get sprint(): boolean {
    return this.pressed('ShiftLeft') || this.pressed('ShiftRight');
  }

  get jump(): boolean {
    return this.pressed('Space');
  }
}
