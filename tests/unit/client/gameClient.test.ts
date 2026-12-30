import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../../shared/core/appearance';
import { encodeSnapshot, decodeSnapshot } from '../../../shared/protocol/binary';
import {
  PROTOCOL_VERSION,
  type ClientMessage,
  type PublicPlayer,
  type ServerMessage,
} from '../../../shared/protocol/messages';
import { GameClient, setClient } from '../../../src/game/client/GameClient';
import { readSolo, type Transport, type TransportEvents } from '../../../src/net/transport';
import { freshSession, useGameStore } from '../../../src/state/store';
import { getNpc, getNpcs } from '../../../shared/npc/npcs';
import { npcPose } from '../../../shared/npc/routine';
import { ballsIn } from '../../../shared/sim/LooseBalls';
import { getCampus } from '../../../shared/world/campus';
import { beside, COMMONS, find, LAB, onGround, UNION } from '../../support/places';
import { place, startSolo, type SoloGame } from './support';

const SPAWN = getCampus('kennesaw').anchors.spawn;
const GYM = 'kennesaw/siegel-recreation-center';
const GREEN = { x: 62, z: -8 };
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
    expect(store()).toMatchObject({ connection: 'open', online: false, zone: 'kennesaw' });
    expect(store().self?.name).toBe('Robin');
    const { position } = game.client;
    expect(Math.hypot(position[0] - SPAWN[0], position[2] - SPAWN[1])).toBeLessThan(3);
    expect(store().place).toBeNull();
    place(game, 'kennesaw', onGround('kennesaw', GREEN.x, GREEN.z));
    expect(store().place).toBe('Campus Green');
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
    const { position } = game.client;
    expect(Math.hypot(position[0] - SPAWN[0], position[2] - SPAWN[1])).toBeGreaterThan(5);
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

  it('picks up a ball, keeps it in hand, and throws it', () => {
    const [{ x, y, z }] = ballsIn(GYM);
    const sounds: string[] = [];
    game.client.onSound = (sound) => sounds.push(sound.type);
    place(game, GYM, [x, y, z + 0.8], 0);
    game.run(0.5);
    expect(store().prompt).toMatchObject({ kind: 'ball', label: 'Basketball', verb: 'Pick up' });
    game.press('KeyE');
    game.run(0.6);
    expect(game.client.holding).toBe(0);
    const at = game.client.looseAt(0)!;
    expect(at.y).toBeCloseTo(game.client.position[1] + 1.12);
    expect(store().prompt).toMatchObject({ kind: 'ball', id: 'throw' });
    game.press('KeyE');
    game.run(3);
    expect(game.client.holding).toBeNull();
    expect(sounds).toContain('bounce');
  });

  it('talks to Rowan, takes the tour, and gets a route to the first stop', () => {
    const rowan = npcPose(getNpc('rowan')!, game.client.now())!;
    expect(rowan.zone).toBe('kennesaw');
    place(game, 'kennesaw', [rowan.x + 1.2, rowan.y, rowan.z], -Math.PI / 2);
    expect(store().prompt).toMatchObject({ kind: 'npc', id: 'rowan', verb: 'Talk' });
    game.press('KeyE');
    expect(store().dialogue?.name).toBe('Rowan');
    game.client.send({ t: 'choose', index: 0 });
    game.client.send({ t: 'end-talk' });
    game.run(1);
    expect(store().dialogue).toBeNull();
    expect(store().progress.quests.orientation.status).toBe('active');
    expect(game.client.route?.length).toBeGreaterThan(20);
    expect(game.client.target()).toMatchObject({ zone: 'kennesaw', source: 'quest' });
  });

  it('enters a building, sits, uses the computer from the chair, and stands up', () => {
    const front = find('kennesaw', (item) => item.id === 'enter:carmichael-student-center');
    place(game, 'kennesaw', beside('kennesaw', front));
    expect(store().prompt?.label).toBe('Carmichael Student Center');
    game.press('KeyE');
    game.run(0.5);
    expect(game.client.zone).toBe(UNION);
    expect(store().place).toBe('Carmichael Student Center');

    // Other students use the lab too, so take a chair that nobody has and nobody is heading for.
    const busy = new Set(
      getNpcs().flatMap((npc) =>
        [0, 15_000, 30_000].map((later) => npcPose(npc, Date.now() + later)?.seatId),
      ),
    );
    const chair = find(
      LAB,
      (item) => item.kind === 'seat' && item.tag === 'computer' && !busy.has(item.id),
    );
    place(game, LAB, beside(LAB, chair));
    game.client.send({ t: 'interact', id: chair.id });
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
    const door = find(COMMONS, (item) => item.kind === 'door' && item.y === 0);
    place(game, COMMONS, beside(COMMONS, door));
    game.press('KeyE');
    game.run(0.3);
    // Somebody else may be going through another one.
    expect(game.client.openDoors.has(door.id)).toBe(true);
    expect(store().prompt?.verb).toBe('Close');
    // Chef Dez stands at the pasta bar and would rather talk.
    const food = find(COMMONS, (item) => item.kind === 'food' && item.item !== 'pasta');
    place(game, COMMONS, beside(COMMONS, food));
    game.press('KeyE');
    game.run(0.2);
    expect(Object.keys(store().inventory).length).toBeGreaterThan(0);
    expect(store().toasts.at(-1)?.body).toContain('backpack');
    // The customer side of the register; Kit is on the other.
    const register = find(UNION, (item) => item.kind === 'shop');
    place(game, UNION, [register.x, register.y, register.z - 1.3]);
    game.press('KeyE');
    game.run(0.2);
    expect(store().panel).toBe('shop');
  });

  it('follows a pin and clears it on arrival', () => {
    store().set({
      waypoint: { zone: 'kennesaw', ...GREEN, floor: 0, label: 'Lawn', source: 'pin' },
    });
    game.run(0.6);
    expect(game.client.route).not.toBeNull();
    place(game, 'kennesaw', onGround('kennesaw', GREEN.x, GREEN.z + 0.5));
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
    place(game, 'kennesaw', onGround('kennesaw', GREEN.x, GREEN.z));
    game.press('KeyR');
    game.run(0.4);
    expect(Math.abs(game.client.position[2] - SPAWN[1])).toBeLessThan(3);
    game.client.dispose();
    expect(readSolo()?.progress.places).toContain('kennesaw:campus-green');
    expect(Math.abs(readSolo()!.save!.position[2] - SPAWN[1])).toBeLessThan(3);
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
      protocol: PROTOCOL_VERSION,
      self: person('me', 1),
      world: { id: 'maple', name: 'Maple', capacity: 50 },
      serverTime: Date.now() + 5000,
      players,
      zone: 'kennesaw',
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

  it('answers an offered gesture with one key, and lets it lapse', () => {
    welcome([person('ada', 2)]);
    const ground = getCampus('kennesaw').height(0, 82);
    const show = (x: number, animation = 'idle'): void => {
      const frame = encodeSnapshot({
        serverTime: Date.now() + 5000,
        ack: 0,
        self: {
          epoch: 1,
          position: [0, ground, 82],
          velocity: [0, 0, 0],
          grounded: true,
          jumpWasDown: false,
          movement: 'idle',
          facing: 0,
          animation,
        },
        vehicles: [],
        entities: [{ id: 2, x, y: ground, z: 81, facing: 0, animation: 'idle' }],
      } as never);
      transport.events.snapshot(decodeSnapshot(frame)!);
      client.sceneReady = true;
      for (let i = 0; i < 20; i += 1) client.update(1 / 60);
    };
    show(0.5);
    expect(client.companion()).toEqual({ id: 'ada', name: 'ada', player: true });
    receive({ t: 'gesture-offer', from: 'ada', name: 'Ada', kind: 'hug' });
    show(0.5);
    expect(store().prompt).toEqual({
      id: 'ada',
      kind: 'gesture',
      label: 'with Ada',
      verb: 'Hug',
    });
    client.interact();
    expect(transport.sent.at(-1)).toEqual({ t: 'gesture', kind: 'hug', to: 'ada' });
    receive({ t: 'gesture', with: 'ada', kind: 'hug' });
    expect(store().offer).toBeNull();
    expect(client.duet).toBeNull();
    receive({ t: 'gesture', with: getNpcs()[0].id, kind: 'handshake' });
    expect(client.duet).toEqual({ npc: getNpcs()[0].id, kind: 'handshake', begun: false });
    // It lasts exactly as long as the player keeps it up.
    show(0.5);
    show(0.5, 'handshake');
    expect(client.duet?.begun).toBe(true);
    show(0.5);
    expect(client.duet).toBeNull();

    receive({ t: 'gesture-offer', from: 'ada', name: 'Ada', kind: 'hug' });
    vi.setSystemTime(Date.now() + 200);
    // Out of reach there is nothing to accept, but coming back within the time there is.
    show(9);
    expect(store().prompt?.kind).not.toBe('gesture');
    vi.setSystemTime(Date.now() + 200);
    show(0.5);
    show(0.5);
    expect(store().prompt?.kind).toBe('gesture');
    vi.setSystemTime(Date.now() + 200);
    vi.spyOn(performance, 'now').mockReturnValue(store().offer!.until + 1);
    show(0.5);
    expect(store().offer).toBeNull();
    expect(store().prompt?.kind).not.toBe('gesture');
    useGameStore.setState({ mutedPlayers: { ada: true } });
    receive({ t: 'gesture-offer', from: 'ada', name: 'Ada', kind: 'hug' });
    expect(store().offer).toBeNull();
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
        vehicles: [],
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
    receive({ t: 'voice-peers', peers: [], restricted: false });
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
