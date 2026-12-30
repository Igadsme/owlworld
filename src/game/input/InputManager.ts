import { ACTION_IDS, keysFor, type Action, type Bindings } from '../../../shared/core/bindings';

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

const WALK: Action[] = ['forward', 'back', 'left', 'right', 'run', 'jump', 'chat'];
const PRESSES_BUTTONS = new Set(['Space', 'Enter', 'Tab']);

/** Whether the focused element needs this key: text boxes take all of them, buttons only a few. */
export function claimsKey(target: EventTarget | null, code: string): boolean {
  if (!(target instanceof HTMLElement) || !target.isConnected) return false;
  if (target instanceof HTMLInputElement && ['range', 'checkbox'].includes(target.type))
    return /^(Arrow|Page|Home|End|Tab)/.test(code) || code === 'Space';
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
  private codes = new Map<Action, string[]>();
  /** Buttons and sticks of a game controller, folded in with the keys. */
  readonly pad = { held: new Set<Action>(), once: new Set<Action>(), x: 0, y: 0 };
  /** False while a panel, menu, or chat box owns the keyboard. */
  enabled = true;

  constructor(bindings: Bindings = {}) {
    this.bind(bindings);
  }

  bind(bindings: Bindings): void {
    this.codes = new Map(ACTION_IDS.map((id) => [id, keysFor(bindings, id)]));
  }

  private readonly onDown = (event: KeyboardEvent): void => {
    if (!this.enabled || event === this.spent || event.ctrlKey || event.metaKey || event.altKey)
      return;
    if (claimsKey(event.target, event.code)) return;
    if (!this.keys.has(event.code)) this.pressedOnce.add(event.code);
    this.keys.add(event.code);
    if (PREVENT.has(event.code) || this.isWalkKey(event.code)) event.preventDefault();
  };
  private readonly onUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
  };
  private readonly clear = (): void => {
    this.keys.clear();
    this.pressedOnce.clear();
    this.pad.held.clear();
    this.pad.once.clear();
    this.pad.x = this.pad.y = 0;
  };

  private isWalkKey(code: string): boolean {
    return WALK.some((action) => this.codes.get(action)?.includes(code));
  }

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

  held(action: Action): boolean {
    return this.pad.held.has(action) || this.codes.get(action)!.some((code) => this.keys.has(code));
  }

  /** True once each time the key or button for an action goes down. */
  take(action: Action): boolean {
    let hit = this.pad.once.delete(action);
    for (const code of this.codes.get(action)!) hit = this.pressedOnce.delete(code) || hit;
    return hit;
  }

  /** True once per physical key press. */
  consume(code: string): boolean {
    return this.pressedOnce.delete(code);
  }

  /** Forgets presses nobody asked about, so they cannot fire later. */
  endFrame(): void {
    this.pressedOnce.clear();
    this.pad.once.clear();
  }

  /**
   * Which way to walk. A stick points anywhere, which goes out as straight ahead with the heading
   * turned by `turn`, so the server sees the same eight directions as from a keyboard.
   */
  movement(): { x: number; z: number } {
    if (Math.hypot(this.pad.x, this.pad.y) > 0) return { x: 0, z: -1 };
    const axis = (positive: Action, negative: Action): number =>
      Number(this.held(positive)) - Number(this.held(negative));
    return { x: axis('right', 'left'), z: axis('back', 'forward') };
  }

  /** Throttle and steering. A stick counts once it is well off centre. */
  driving(): { x: number; z: number } {
    const { x, y } = this.pad;
    if (Math.hypot(x, y) > 0)
      return { x: Math.abs(x) > 0.3 ? Math.sign(x) : 0, z: Math.abs(y) > 0.3 ? Math.sign(y) : 0 };
    return this.movement();
  }

  /** How far the stick points away from straight ahead, in radians to the left. */
  get turn(): number {
    const { x, y } = this.pad;
    return Math.hypot(x, y) > 0 ? -Math.atan2(x, -y) : 0;
  }

  get sprint(): boolean {
    return this.held('run') || Math.hypot(this.pad.x, this.pad.y) > 0.92;
  }

  get jump(): boolean {
    return this.held('jump');
  }
}
