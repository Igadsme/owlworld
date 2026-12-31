import { z } from 'zod';

/** Everything a key can do while walking around campus. */
export const ACTIONS = {
  forward: { label: 'Walk forward', key: 'KeyW', also: ['ArrowUp'] },
  back: { label: 'Walk back', key: 'KeyS', also: ['ArrowDown'] },
  left: { label: 'Walk left', key: 'KeyA', also: ['ArrowLeft'] },
  right: { label: 'Walk right', key: 'KeyD', also: ['ArrowRight'] },
  run: { label: 'Run', key: 'ShiftLeft', also: ['ShiftRight'] },
  jump: { label: 'Jump', key: 'Space', also: [] },
  interact: { label: 'Do what the prompt says', key: 'KeyE', also: ['KeyF'] },
  horn: { label: 'Horn or bell, while driving', key: 'KeyN', also: [] },
  talk: { label: 'Talk, while voice is on', key: 'KeyV', also: [] },
  chat: { label: 'Chat', key: 'Enter', also: ['Slash', 'KeyT'] },
  view: { label: 'Switch between first and third person', key: 'KeyO', also: [] },
  shoulder: { label: 'Camera over the other shoulder', key: 'KeyH', also: [] },
  turnLeft: { label: 'Turn the camera left', key: 'KeyQ', also: [] },
  turnRight: { label: 'Turn the camera right', key: 'KeyC', also: [] },
  tiltUp: { label: 'Raise the camera', key: 'KeyX', also: [] },
  tiltDown: { label: 'Lower the camera', key: 'KeyZ', also: [] },
  hud: { label: 'Show less, nothing, or everything on screen', key: 'KeyU', also: [] },
  photo: { label: 'Photo mode', key: 'KeyK', also: [] },
  phone: { label: 'Phone', key: 'KeyY', also: [] },
  map: { label: 'Map', key: 'KeyM', also: [] },
  journal: { label: 'Journal', key: 'KeyJ', also: [] },
  backpack: { label: 'Backpack', key: 'KeyB', also: ['KeyI'] },
  people: { label: 'People', key: 'KeyP', also: [] },
  emotes: { label: 'Emotes', key: 'KeyG', also: [] },
  plaza: { label: 'Go back to the plaza', key: 'KeyR', also: [] },
} as const satisfies Record<string, { label: string; key: string; also: readonly string[] }>;

export type Action = keyof typeof ACTIONS;
export const ACTION_IDS = Object.keys(ACTIONS) as Action[];

/** Keys a player has changed. Anything left out keeps its usual key. */
export type Bindings = Partial<Record<Action, string>>;

const code = z.string().regex(/^[A-Za-z0-9]{1,24}$/);
export const bindingsSchema = z.strictObject(
  Object.fromEntries(ACTION_IDS.map((id) => [id, code.optional()])) as Record<
    Action,
    z.ZodOptional<typeof code>
  >,
);

/** These always do the same thing, or belong to the browser. */
export const RESERVED: ReadonlySet<string> = new Set([
  'Escape',
  'Tab',
  'MetaLeft',
  'MetaRight',
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'ContextMenu',
  'CapsLock',
]);
const isReserved = (key: string): boolean =>
  RESERVED.has(key) || /^F\d+$/.test(key) || /^Digit\d$/.test(key);

export const mainKey = (bindings: Bindings, action: Action): string =>
  bindings[action] ?? ACTIONS[action].key;

/** Every key that triggers an action. A spare key gives way when it is somebody's main key. */
export function keysFor(bindings: Bindings, action: Action): string[] {
  const main = mainKey(bindings, action);
  const taken = new Set(ACTION_IDS.map((id) => mainKey(bindings, id)));
  return [main, ...ACTIONS[action].also.filter((key) => key !== main && !taken.has(key))];
}

/** Puts a key on an action. Whatever used that key before gets the old key in exchange. */
export function rebind(bindings: Bindings, action: Action, key: string): Bindings | null {
  if (isReserved(key) || !code.safeParse(key).success) return null;
  const next: Bindings = { ...bindings, [action]: key };
  const other = ACTION_IDS.find((id) => id !== action && mainKey(bindings, id) === key);
  if (other) next[other] = mainKey(bindings, action);
  for (const id of ACTION_IDS) if (next[id] === ACTIONS[id].key) delete next[id];
  return next;
}

/** What to print on a key cap. */
export function keyName(key: string): string {
  const named: Record<string, string> = {
    ShiftLeft: 'Shift',
    ShiftRight: 'Right Shift',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    Slash: '/',
    Backslash: '\\',
    Comma: ',',
    Period: '.',
    Semicolon: ';',
    Quote: "'",
    BracketLeft: '[',
    BracketRight: ']',
    Minus: '-',
    Equal: '=',
    Backquote: '`',
  };
  return named[key] ?? key.replace(/^Key/, '').replace(/^Numpad/, 'Num ');
}
