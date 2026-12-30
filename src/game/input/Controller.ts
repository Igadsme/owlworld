import type { Action } from '../../../shared/core/bindings';
import type { InputManager } from './InputManager';

/** The standard layout, which browsers use for Xbox, PlayStation, and most other controllers. */
const PLAY: Record<number, Action> = {
  0: 'jump',
  2: 'interact',
  3: 'map',
  4: 'view',
  5: 'run',
  6: 'shoulder',
  7: 'talk',
  8: 'chat',
  10: 'run',
  12: 'emotes',
  13: 'people',
  14: 'journal',
  15: 'backpack',
};
export const PAD_CONFIRM = 0;
export const PAD_BACK = 1;
export const PAD_START = 9;

export const PAD_HELP: [string, string][] = [
  ['Left stick', 'Walk, or run when pushed all the way'],
  ['Right stick', 'Look around'],
  ['A or cross', 'Jump, or press the marked button in a window'],
  ['X or square', 'Do what the prompt says'],
  ['B or circle', 'Close or go back'],
  ['Y or triangle', 'Map'],
  ['Left bumper', 'First or third person'],
  ['Right bumper', 'Run'],
  ['Left trigger', 'Camera over the other shoulder'],
  ['Right trigger', 'Talk, while voice is on'],
  ['Direction pad', 'Emotes, people, journal, backpack'],
  ['Start', 'Pause'],
];

/** Ignores the small drift of a stick at rest, and starts from zero just past it. */
export function deadzone(x: number, y: number, inner = 0.18): [number, number] {
  const length = Math.hypot(x, y);
  if (!(length > inner)) return [0, 0];
  const scale = Math.min(1, (length - inner) / (0.98 - inner)) / length;
  return [x * scale, y * scale];
}

export interface PadFrame {
  /** Right stick, after the dead zone. */
  look: [number, number];
  /** Buttons that went down since the last frame. */
  pressed: Set<number>;
  connected: boolean;
}

const STILL: PadFrame = { look: [0, 0], pressed: new Set(), connected: false };

/** Reads the first controller that is plugged in, once per frame. */
export class Controller {
  private down = new Set<number>();

  constructor(
    private readonly read: () => readonly (Gamepad | null)[] = () =>
      typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [],
  ) {}

  /** `playing` is false while a window is open: then buttons work the window, not the character. */
  update(input: InputManager, playing: boolean): PadFrame {
    const { pad } = input;
    pad.held.clear();
    pad.x = pad.y = 0;
    let active: Gamepad | null = null;
    try {
      active = this.read().find((one) => one?.connected && one.mapping === 'standard') ?? null;
    } catch {
      // A page inside a frame may not be allowed to look at controllers.
    }
    if (!active) {
      this.down.clear();
      return STILL;
    }
    const now = new Set<number>();
    active.buttons.forEach((button, i) => {
      if (button.pressed || button.value > 0.5) now.add(i);
    });
    const pressed = new Set([...now].filter((i) => !this.down.has(i)));
    this.down = now;
    const [lx = 0, ly = 0, rx = 0, ry = 0] = active.axes;
    if (playing) {
      [pad.x, pad.y] = deadzone(lx, ly);
      for (const i of now) if (PLAY[i]) pad.held.add(PLAY[i]);
      for (const i of pressed) if (PLAY[i]) pad.once.add(PLAY[i]);
    }
    return { look: deadzone(rx, ry), pressed, connected: true };
  }
}
