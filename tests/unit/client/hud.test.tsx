import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Game from '../../../src/game/client/GameClient';
import { useGameStore } from '../../../src/state/store';
import { bearing, Compass, onStrip } from '../../../src/ui/Compass';
import { Hud } from '../../../src/ui/Hud';

const store = () => useGameStore.getState();
const client = {
  speed: 0,
  camera: { yaw: 0 },
  position: [0, 0, 0],
  zone: 'kennesaw',
  route: null as { goal: [number, number] } | null,
  remoteTime: 0,
  remotes: new Map([
    ['ada', { motion: { sample: () => ({ x: 10, z: -10 }) } }],
    ['bea', { motion: { sample: () => ({ x: -10, z: 0 }) } }],
  ]),
  vehicles: new Map(),
  clock: { rtt: 0 },
  isPresent: () => true,
  target: () => null,
  now: () => 0,
};

beforeEach(() => {
  vi.useFakeTimers();
  client.speed = 0;
  client.route = null;
  client.camera.yaw = 0;
  vi.spyOn(Game, 'getClient').mockReturnValue(client as unknown as Game.GameClient);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the compass', () => {
  it('reads north, east, south and west from the map', () => {
    expect(bearing(0, -1)).toBeCloseTo(0);
    expect(bearing(1, 0)).toBeCloseTo(Math.PI / 2);
    expect(Math.abs(bearing(0, 1))).toBeCloseTo(Math.PI);
    expect(bearing(-1, 0)).toBeCloseTo(-Math.PI / 2);
  });

  it('puts what lies ahead in the middle and pins a goal behind to the edge', () => {
    expect(onStrip(1, 1)).toBeCloseTo(0.5);
    expect(onStrip(3.1, -3.1)).toBeCloseTo(0.5, 0);
    expect(onStrip(Math.PI * 0.9, 0)).toBeNull();
    expect(onStrip(Math.PI * 0.9, 0, true)).toBe(1);
    expect(onStrip(-Math.PI * 0.9, 0, true)).toBe(0);
  });

  it('follows the camera and shows the goal and friends, never strangers', () => {
    store().set({
      friends: { friends: [{ id: 'ada' }], incoming: [], outgoing: [], blocked: [] } as never,
    });
    const { container } = render(<Compass />);
    const at = (selector: string) => container.querySelector<HTMLElement>(selector)!;
    const frame = () => act(() => void vi.advanceTimersByTime(20));
    frame();
    expect(at('[data-wind="N"]').style.left).toBe('50%');
    expect(at('[data-wind="S"]').hidden).toBe(true);
    expect(at('.compass-goal').hidden).toBe(true);
    const friends = [...container.querySelectorAll<HTMLElement>('.compass-friend')];
    expect(friends.filter((node) => !node.hidden)).toHaveLength(1);
    expect(friends[0]!.style.left).toBe('80%');

    client.camera.yaw = -Math.PI / 2;
    client.route = { goal: [20, 0] };
    frame();
    expect(at('[data-wind="E"]').style.left).toBe('50%');
    expect(at('.compass-goal').style.left).toBe('50%');
    store().set({ friends: null });
  });
});

describe('the clear view', () => {
  const hud = () => screen.getByTestId('hud').className;
  const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

  it('puts the buttons away on the move and brings them back at rest', () => {
    render(<Hud />);
    client.speed = 3;
    wait(1500);
    expect(hud()).not.toContain('is-walking');
    wait(1500);
    expect(hud()).toContain('is-walking');
    // They stay in reach of the keyboard and screen readers.
    expect(screen.getByRole('button', { name: 'Map' })).toBeInTheDocument();
    client.speed = 0;
    wait(700);
    expect(hud()).not.toContain('is-walking');
  });

  it('leaves everything in place when switched off, and with a panel open', () => {
    render(<Hud />);
    client.speed = 3;
    act(() => store().updateSettings({ quietHud: false }));
    wait(5000);
    expect(hud()).not.toContain('is-walking');
    act(() => store().updateSettings({ quietHud: true }));
    act(() => store().set({ panel: 'phone' }));
    wait(5000);
    expect(hud()).not.toContain('is-walking');
    act(() => store().set({ panel: null }));
  });

  it('steps aside for a conversation', () => {
    render(<Hud />);
    act(() =>
      store().set({
        dialogue: { npc: 'x', name: 'Rowan', title: '', text: '', choices: [] } as never,
      }),
    );
    expect(hud()).toContain('is-talking');
    act(() => store().set({ dialogue: null }));
    expect(hud()).not.toContain('is-talking');
    fireEvent.click(screen.getByRole('button', { name: 'Pause game' }));
    expect(store().phase).toBe('PAUSED');
  });
});

describe('how much is on screen', () => {
  it('goes from everything to what matters to nothing, at the size that was chosen', () => {
    render(<Hud />);
    expect(screen.getByRole('button', { name: 'Map' })).toBeInTheDocument();
    act(() => store().updateSettings({ hud: 'minimal', hudScale: 1.3 }));
    expect(screen.queryByRole('button', { name: 'Map' })).toBeNull();
    expect(screen.queryByTestId('compass')).toBeNull();
    expect(screen.getByTestId('world-time')).toBeInTheDocument();
    expect(screen.getByTestId('hud').style.getPropertyValue('--hud-scale')).toBe('1.3');
    act(() => {
      store().updateSettings({ hud: 'none' });
      store().set({ prompt: { verb: 'Open', label: 'the door' } as never });
    });
    expect(screen.queryByTestId('world-time')).toBeNull();
    // What to do stays, or nobody could play.
    expect(screen.getByTestId('prompt')).toBeInTheDocument();
    act(() => {
      store().updateSettings({ hud: 'full', hudScale: 1 });
      store().set({ prompt: null });
    });
  });
});
