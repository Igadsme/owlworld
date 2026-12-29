import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../../shared/core/appearance';
import { encodeSnapshot, decodeSnapshot } from '../../../shared/protocol/binary';
import type { ClientMessage, PublicPlayer, ServerMessage } from '../../../shared/protocol/messages';
import { GameClient, setClient } from '../../../src/game/client/GameClient';
import { readSolo, type Transport, type TransportEvents } from '../../../src/net/transport';
import { freshSession, useGameStore } from '../../../src/state/store';
import { place, startSolo, type SoloGame } from './support';

const store = () => useGameStore.getState();

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ now: 10 * 120_000 });
});
afterEach(() => {
  setClient(null);
  vi.useRealTimers();
});

describe('playing solo', () => {
  let game: SoloGame;
  beforeEach(() => {
    game = startSolo();
  });

  it('starts at the gate, connected, with the campus around', () => {
    expect(store()).toMatchObject({ connection: 'open', online: false, zone: 'campus' });
    expect(store().self?.name).toBe('Robin');
    expect(game.client.position[2]).toBeCloseTo(82, 0);
    expect(store().place).toBe('Welcome Gate');
  });

  it('hears a key pressed before the first frame after a panel closes, but not the closing key', () => {
    store().openPanel('map');
    game.run(0.1);
    const close = (): void => store().openPanel(null);
    document.addEventListener('keydown', close, { once: true });
    document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyJ', bubbles: true }));
    expect(store().panel).toBeNull();
    expect(game.client.input.pressed('KeyJ')).toBe(false);
    game.key('keydown', 'KeyM');
    game.run(0.05);
    expect(store().panel).toBe('map');
  });

  it('walks and stops, with footsteps, and the simulation agrees', () => {
    const steps = vi.fn();
    game.client.onSound = (sound) => sound.type === 'step' && steps();
    game.key('keydown', 'KeyW');
    game.run(2);
    expect(game.client.predictor.state.movement).toBe('walking');
    game.key('keyup', 'KeyW');
    game.run(1);
    expect(game.client.position[2]).toBeLessThan(77);
    expect(steps.mock.calls.length).toBeGreaterThan(4);
    const truth = game.transport.sim.get('solo')!.state.position;
    expect(truth[2]).toBeCloseTo(game.client.predictor.state.position[2], 5);
    expect(game.client.predictor.corrections).toBe(0);
  });

  it('ignores movement keys while a panel, the chat box, or the pause menu is open', () => {
    const z = game.client.position[2];
    for (const patch of [
      { panel: 'map' as const },
      { panel: null, chatOpen: true },
      { chatOpen: false, phase: 'PAUSED' as const },
    ]) {
      store().set(patch);
      game.key('keydown', 'KeyW');
      game.run(0.5);
      game.key('keyup', 'KeyW');
    }
    expect(game.client.position[2]).toBeCloseTo(z, 2);
  });

  it('opens panels and chat with their keys', () => {
    for (const [code, panel] of [
      ['KeyM', 'map'],
      ['KeyJ', 'journal'],
      ['KeyB', 'backpack'],
      ['KeyP', 'social'],
      ['KeyG', 'emotes'],
    ] as const) {
      game.press(code);
      expect(store().panel).toBe(panel);
      store().openPanel(null);
      game.run(0.05);
    }
    game.press('Enter');
    expect(store().chatOpen).toBe(true);
  });

  it('talks to Rowan, takes the tour, and gets a route to the first stop', () => {
    place(game, 'campus', [2.6, 0, 78.4], 0.7);
    expect(store().prompt).toMatchObject({ kind: 'npc', id: 'rowan', verb: 'Talk' });
    game.press('KeyE');
    expect(store().dialogue?.name).toBe('Rowan');
    game.client.send({ t: 'choose', index: 0 });
    game.client.send({ t: 'end-talk' });
    game.run(1);
    expect(store().dialogue).toBeNull();
    expect(store().progress.quests.orientation.status).toBe('active');
    expect(game.client.route?.length).toBeGreaterThan(40);
    expect(game.client.target()).toMatchObject({ zone: 'campus', source: 'quest' });
  });

  it('enters a building, sits, uses the computer from the chair, and stands up', () => {
    place(game, 'campus', [46.4, 0, 8], -Math.PI / 2);
    expect(store().prompt?.label).toBe('Student Union');
    game.press('KeyE');
    game.run(0.5);
    expect(game.client.zone).toBe('union');
    expect(store().place).toBe('Student Union');

    place(game, 'innovation', [-13.4, 0, -6.6]);
    game.client.send({ t: 'interact', id: 'seat:innovation:1:0' });
    game.run(0.6);
    expect(store().seated).toBe(true);
    expect(store().prompt).toMatchObject({ verb: 'Log in' });
    game.press('KeyE');
    game.run(0.1);
    expect(store().minigame?.game).toBe('debug');
    expect(store().seated).toBe(true);
    game.client.send({ t: 'quit-minigame' });
    store().set({ minigame: null });
    game.run(0.05);
    game.key('keydown', 'KeyS');
    game.run(0.6);
    game.key('keyup', 'KeyS');
    expect(store().seated).toBe(false);
  });

  it('opens doors, eats, and shops through the same prompts', () => {
    place(game, 'dining', [13.5, 0, -7.2]);
    game.press('KeyE');
    game.run(0.3);
    expect(game.client.openDoors.size).toBe(1);
    expect(store().prompt?.verb).toBe('Close');
    place(game, 'dining', [-11, 0, -5.8]);
    game.press('KeyE');
    game.run(0.2);
    expect(Object.keys(store().inventory).length).toBeGreaterThan(0);
    expect(store().toasts.at(-1)?.body).toContain('backpack');
    place(game, 'bookstore', [7, 0, 5]);
    game.press('KeyE');
    game.run(0.2);
    expect(store().panel).toBe('shop');
  });

  it('follows a pin and clears it on arrival', () => {
    store().set({ waypoint: { zone: 'campus', x: 0, z: 74, label: 'Main path', source: 'pin' } });
    game.run(0.6);
    expect(game.client.route).not.toBeNull();
    place(game, 'campus', [0, 0, 74.5]);
    game.run(1);
    expect(store().waypoint).toBeNull();
    expect(store().toasts.at(-1)?.title).toBe('You made it');
  });

  it('shows what the player says above them and refuses private messages offline', () => {
    game.client.send({ t: 'chat', channel: 'local', text: 'talking to myself' });
    expect(store().chat).toHaveLength(1);
    expect(game.client.bubble?.text).toBe('talking to myself');
    game.client.send({ t: 'chat', channel: 'group', text: 'anyone?' });
    expect(store().toasts.at(-1)?.title).toBe('Message not sent');
  });

  it('emotes, respawns, and saves progress in the browser when it ends', () => {
    game.press('Digit1');
    game.run(0.3);
    expect(game.client.serverAnimation).toBe('wave');
    place(game, 'campus', [0, 0, 40]);
    game.press('KeyR');
    game.run(0.4);
    expect(game.client.position[2]).toBeCloseTo(82, 0);
    game.client.dispose();
    expect(readSolo()?.progress.places).toContain('green');
    expect(readSolo()?.save?.position[2]).toBeCloseTo(82, 0);
  });
});

class FakeTransport implements Transport {
  readonly online = true;
  events!: TransportEvents;
  sent: ClientMessage[] = [];
  start(events: TransportEvents): void {
    this.events = events;
  }
  send(message: ClientMessage): void {
    this.sent.push(message);
  }
  sendInputs(): void {}
  close(): void {}
}

const person = (id: string, entity: number): PublicPlayer => ({
  id,
  entity,
  name: id,
  appearance: DEFAULT_APPEARANCE,
  guest: false,
  staff: false,
});

describe('playing online', () => {
  let transport: FakeTransport;
  let client: GameClient;
  const receive = (message: ServerMessage): void => transport.events.message(message);
  const welcome = (players: PublicPlayer[] = []): void =>
    receive({
      t: 'welcome',
      protocol: 1,
      self: person('me', 1),
      world: { id: 'maple', name: 'Maple', capacity: 50 },
      serverTime: Date.now() + 5000,
      players,
      zone: 'campus',
      openDoors: [],
      progress: store().progress,
      inventory: {},
      online: true,
    });

  beforeEach(() => {
    useGameStore.setState({ ...freshSession(), phase: 'PLAYING', toasts: [], mutedPlayers: {} });
    transport = new FakeTransport();
    client = new GameClient(transport);
    setClient(client);
    client.start();
  });

  it('tracks who is here and adopts the server clock', () => {
    welcome([person('ada', 2)]);
    receive({ t: 'player-join', player: person('ben', 3) });
    expect(Object.keys(store().roster)).toEqual(['ada', 'ben']);
    receive({ t: 'player-leave', id: 'ada' });
    expect([...client.remotes.keys()]).toEqual(['ben']);
    expect(client.now() - Date.now()).toBe(5000);
    expect(transport.sent.some((message) => message.t === 'ping')).toBe(true);
  });

  it('draws other players between their snapshots', () => {
    welcome([person('ada', 2)]);
    const base = Date.now() + 5000;
    for (let i = 0; i <= 6; i += 1) {
      const frame = encodeSnapshot({
        serverTime: base + i * 66,
        ack: 0,
        self: {
          epoch: 1,
          position: [0, 0, 82],
          velocity: [0, 0, 0],
          grounded: true,
          jumpWasDown: false,
          movement: 'idle',
          facing: 0,
          animation: 'idle',
        },
        entities: [
          { id: 2, x: i * 0.3, y: 0, z: 80, facing: 0, animation: 'walking', speaking: false },
        ],
      } as never);
      transport.events.snapshot(decodeSnapshot(frame)!);
      if (i < 6) vi.advanceTimersByTime(66);
    }
    const ada = client.remotes.get('ada')!;
    expect(client.isPresent(ada)).toBe(true);
    const at = ada.motion.sample(client.remoteTime)!;
    expect(at.x).toBeGreaterThan(0.9);
    expect(at.x).toBeLessThan(1.6);
    vi.advanceTimersByTime(3000);
    expect(client.isPresent(ada)).toBe(false);
  });

  it('counts unread messages, shows bubbles, and hides muted people', () => {
    welcome([person('ada', 2)]);
    const chat = (from: string, channel: 'local' | 'dm', text: string): void =>
      receive({
        t: 'chat',
        message: { id: text, channel, from: { id: from, name: from }, text, at: Date.now() },
      });
    chat('ada', 'local', 'hi');
    expect(client.remotes.get('ada')?.bubble?.text).toBe('hi');
    chat('ada', 'dm', 'psst');
    expect(store().unread).toEqual({ local: 1, ada: 1 });
    store().set({ mutedPlayers: { ada: true } });
    chat('ada', 'local', 'ignored');
    expect(store().chat).toHaveLength(2);
  });

  it('shows connection trouble, keeps the visit through a reconnect, and explains a final loss', () => {
    welcome();
    store().set({ followQuest: false });
    transport.events.state('reconnecting', { attempt: 2, retryInMs: 1000 });
    expect(store()).toMatchObject({ connection: 'reconnecting', retry: { attempt: 2 } });
    expect(client.canMove).toBe(false);
    transport.events.state('open');
    welcome();
    expect(store()).toMatchObject({ connection: 'open', followQuest: false });
    transport.events.state('closed');
    expect(store()).toMatchObject({ phase: 'ERROR', error: { title: 'Lost the campus' } });
  });

  it.each(['replaced', 'restricted', 'full', 'signed-out'] as const)(
    'explains being removed: %s',
    (reason) => {
      welcome();
      receive({ t: 'kicked', reason });
      expect(store().phase).toBe('ERROR');
      expect(store().error?.message.length).toBeGreaterThan(20);
    },
  );

  it('waits for the campus to come back after a restart', () => {
    welcome();
    receive({ t: 'kicked', reason: 'shutdown' });
    expect(store().phase).not.toBe('ERROR');
    expect(store().toasts.at(-1)?.title).toBe('Campus is restarting');
  });

  it('passes voice and social events on, and raises notices and results', () => {
    welcome();
    client.onVoice = vi.fn();
    client.onSocial = vi.fn();
    receive({ t: 'voice-peers', peers: [] });
    receive({ t: 'social', what: 'friends' });
    expect(client.onVoice).toHaveBeenCalledOnce();
    expect(client.onSocial).toHaveBeenCalledWith('friends');
    receive({ t: 'notice', title: 'Sign', text: 'Hello' });
    expect(store().notice?.title).toBe('Sign');
    receive({ t: 'goal', by: 'Ada' });
    expect(store().toasts.at(-1)?.title).toBe('Goal!');
    receive({ t: 'minigame-end', game: 'quiz', score: 80, feathers: 8 });
    expect(store().minigameResult?.score).toBe(80);
    receive({ t: 'open', panel: 'events' });
    expect(store().panel).toBe('events');
  });
});
