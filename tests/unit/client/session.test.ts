import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../../shared/core/appearance';
import { DEFAULT_SETTINGS } from '../../../shared/core/settings';
import { getClient, setClient } from '../../../src/game/client/GameClient';
import {
  boot,
  chooseCharacter,
  enterSolo,
  enterWorld,
  getVoice,
  leaveCampus,
  refreshSocial,
  resetSoloProgress,
  retryAfterError,
  returnToGate,
  saveSoloCharacter,
  signOut,
  turnOnVoice,
  soloCharacter,
  watchSettings,
} from '../../../src/game/session';
import { api, RequestError } from '../../../src/net/api';
import { OnlineTransport, readSolo, SoloTransport } from '../../../src/net/transport';
import { freshSession, useGameStore } from '../../../src/state/store';
import { stubCanvas } from './support';

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
let replies: Record<string, () => Response>;
let requests: { method: string; path: string; body: string | undefined }[];
const store = () => useGameStore.getState();
const me = {
  id: 'me',
  username: 'Wren',
  characters: [
    { id: 'c1', name: 'Wren', appearance: DEFAULT_APPEARANCE },
    { id: 'c2', name: 'Finch', appearance: DEFAULT_APPEARANCE },
  ],
  settings: null,
};

class FakeSocket {
  static OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 1;
  sent: unknown[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(readonly url: URL) {
    FakeSocket.all.push(this);
  }
  send(data: unknown): void {
    this.sent.push(data);
  }
  close(): void {
    this.readyState = 3;
    this.onclose?.();
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  stubCanvas();
  localStorage.clear();
  replies = {};
  requests = [];
  FakeSocket.all = [];
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: { method: string; body?: string }) => {
      requests.push({ method: init.method, path, body: init.body });
      const reply = replies[`${init.method} ${path}`];
      if (!reply) throw new TypeError('network');
      return reply();
    }),
  );
  useGameStore.setState({
    ...freshSession(),
    me: null,
    characterId: null,
    settings: DEFAULT_SETTINGS,
    toasts: [],
    notifications: [],
  });
});
afterEach(() => {
  setClient(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('api', () => {
  it('keeps the graphics it measured, however few processor cores the browser admits to', async () => {
    const { graphicsQuality } = store().settings;
    vi.stubGlobal('navigator', { ...navigator, hardwareConcurrency: 2 });
    await boot();
    expect(store().settings.graphicsQuality).toBe(
      store().softwareRenderer ? 'low' : graphicsQuality,
    );
  });

  it('turns server errors, outages, and web pages into messages', async () => {
    replies['POST /x'] = () => json({ error: 'taken', message: 'Taken.', fields: { a: 'b' } }, 409);
    await expect(api('POST', '/x', {})).rejects.toMatchObject({
      status: 409,
      code: 'taken',
      message: 'Taken.',
      fields: { a: 'b' },
    });
    replies['GET /y'] = () => json({}, 500);
    await expect(api('GET', '/y')).rejects.toMatchObject({ code: 'error', status: 500 });
    await expect(api('GET', '/gone')).rejects.toMatchObject({ code: 'offline', status: 0 });
    replies['GET /page'] = () => new Response('<html>');
    await expect(api('GET', '/page')).rejects.toBeInstanceOf(RequestError);
    replies['DELETE /z'] = () => new Response(null, { status: 204 });
    await expect(api('DELETE', '/z')).resolves.toBeNull();
  });
});

describe('session', () => {
  it('boots into solo-only play without a server', async () => {
    await boot();
    expect(store()).toMatchObject({ phase: 'MAIN_MENU', serverAvailable: false, me: null });
  });

  it('remembers the character and takes the token out of the address bar', async () => {
    replies['GET /api/session'] = () => json({ me, guests: false, verification: true });
    window.history.replaceState(null, '', '/?reset=secret-token');
    chooseCharacter('c2');
    await boot();
    expect(store()).toMatchObject({
      characterId: 'c2',
      guestsAllowed: false,
      menu: 'reset',
      linkToken: 'secret-token',
    });
    expect(window.location.search).toBe('');
    replies['GET /api/session'] = () => json({ error: 'x', message: 'busy' }, 503);
    await boot();
    expect(store()).toMatchObject({ serverAvailable: true, me: null });
  });

  it('opens sign-up from an invitation link and keeps the code out of the address bar', async () => {
    replies['GET /api/session'] = () =>
      json({ me: null, guests: false, inviteOnly: true, verification: true });
    window.history.replaceState(null, '', '/?invite=ABCD-EFGH-JKMN');
    await boot();
    expect(store()).toMatchObject({
      menu: 'register',
      inviteOnly: true,
      invite: 'ABCD-EFGH-JKMN',
    });
    expect(window.location.search).toBe('');
    store().setMenu('home');
  });

  it('makes a solo character once, then keeps its progress between visits', async () => {
    enterSolo();
    expect(store()).toMatchObject({ editing: 'solo', menu: 'creator' });
    saveSoloCharacter('Robin', DEFAULT_APPEARANCE);
    expect(soloCharacter().name).toBe('Robin');
    enterSolo();
    expect(getClient()).not.toBeNull();
    expect(store()).toMatchObject({ phase: 'LOADING', online: false });
    getClient()?.send({ t: 'chat', channel: 'local', text: 'hello me' });
    expect(store().chat.at(-1)?.text).toBe('hello me');
    getClient()?.send({ t: 'chat', channel: 'group', text: 'hello?' });
    getClient()?.send({ t: 'quest', action: 'start', id: 'orientation' });
    returnToGate();
    await leaveCampus();
    expect(store()).toMatchObject({ phase: 'MAIN_MENU', menu: 'home' });
    expect(readSolo()?.progress.quests.orientation?.status).toBe('active');
    resetSoloProgress();
    expect(readSolo()).toBeNull();
    localStorage.setItem('owlworld.solo.v1', '{broken');
    expect(readSolo()).toBeNull();
  });

  it('enters a world, loads the social lists, and signs out', async () => {
    enterWorld('maple');
    expect(store().menu).toBe('characters');
    replies['GET /api/session'] = () => json({ me, guests: true, verification: false });
    replies['GET /api/friends'] = () =>
      json({ friends: [], incoming: [], outgoing: [], blocked: [] });
    replies['GET /api/group'] = () => json({ group: null, invites: [] });
    replies['GET /api/notifications'] = () =>
      json([{ id: 'n1', text: 'Ada accepted', at: '', read: false }]);
    replies['POST /api/auth/logout'] = () => json({ ok: true });
    await boot();
    enterWorld('maple');
    await vi.advanceTimersByTimeAsync(10);
    expect(FakeSocket.all[0].url.search).toBe('?world=maple&character=c1');
    expect(FakeSocket.all[0].url.protocol).toBe('ws:');
    expect(getVoice()).not.toBeNull();
    const start = vi.spyOn(getVoice()!, 'start').mockResolvedValue();
    turnOnVoice();
    expect(store().panel).toBe('voice');
    expect(start).not.toHaveBeenCalled();
    turnOnVoice('listen');
    turnOnVoice();
    turnOnVoice('talk');
    turnOnVoice();
    expect(start.mock.calls).toEqual([[false], [false], [true], [true]]);
    expect(store().friends).not.toBeNull();
    expect(store().toasts).toHaveLength(0);
    useGameStore.setState({ notifications: [] });
    await refreshSocial('notifications');
    expect(store().toasts.at(-1)?.title).toBe('Ada accepted');
    await signOut();
    expect(store()).toMatchObject({ me: null, characterId: null, phase: 'MAIN_MENU' });
    expect(getVoice()).toBeNull();
    retryAfterError();
    expect(store().error).toBeNull();
  });

  it('saves settings to the account after a pause, once', async () => {
    replies['PUT /api/me/settings'] = () => json({ ok: true });
    useGameStore.setState({ me: me as never });
    const stop = watchSettings();
    await vi.advanceTimersByTimeAsync(1500);
    requests = [];
    store().updateSettings({ reducedMotion: true, largeText: true });
    store().updateSettings({ volumeMaster: 0.3 });
    expect(document.documentElement.dataset).toMatchObject({ motion: 'reduced', text: 'large' });
    await vi.advanceTimersByTimeAsync(1500);
    const saves = requests.filter((request) => request.path === '/api/me/settings');
    expect(saves).toHaveLength(1);
    expect(JSON.parse(saves[0].body ?? '')).toMatchObject({ volumeMaster: 0.3 });
    stop();
  });
});

describe('OnlineTransport', () => {
  const start = () => {
    const states: string[] = [];
    const messages: unknown[] = [];
    const snapshots: unknown[] = [];
    const transport = new OnlineTransport('maple', 'c1');
    transport.start({
      state: (state) => states.push(state),
      message: (message) => messages.push(message),
      snapshot: (snapshot) => snapshots.push(snapshot),
    });
    return { transport, states, messages, snapshots };
  };
  const say = (message: unknown): void =>
    FakeSocket.all.at(-1)?.onmessage?.({ data: JSON.stringify(message) });

  it('reconnects with growing waits, and starts over once it is back', async () => {
    const { transport, states } = start();
    say({ t: 'welcome' });
    transport.drop();
    expect(states).toEqual(['connecting', 'open', 'reconnecting']);
    await vi.advanceTimersByTimeAsync(700);
    expect(FakeSocket.all).toHaveLength(2);
    transport.drop();
    await vi.advanceTimersByTimeAsync(700);
    expect(FakeSocket.all).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(700);
    expect(FakeSocket.all).toHaveLength(3);
    say({ t: 'welcome' });
    expect(states.at(-1)).toBe('open');
  });

  it('gives up after repeated failures, and never comes back after being removed', async () => {
    const { states } = start();
    for (let i = 0; i < 12; i += 1) {
      FakeSocket.all.at(-1)?.close();
      await vi.advanceTimersByTimeAsync(10_000);
    }
    expect(states.at(-1)).toBe('closed');
    expect(FakeSocket.all).toHaveLength(9);

    FakeSocket.all = [];
    const restarted = start();
    say({ t: 'kicked', reason: 'shutdown' });
    FakeSocket.all[0].close();
    await vi.advanceTimersByTimeAsync(700);
    expect(FakeSocket.all).toHaveLength(2);
    restarted.transport.close();

    FakeSocket.all = [];
    const removed = start();
    say({ t: 'kicked', reason: 'Signed in elsewhere.' });
    FakeSocket.all[0].close();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(removed.states.at(-1)).toBe('closed');
    expect(FakeSocket.all).toHaveLength(1);
  });

  it('decodes snapshots, ignores damaged ones, and only sends while connected', () => {
    const { transport, snapshots } = start();
    const socket = FakeSocket.all[0];
    socket.onmessage?.({ data: new ArrayBuffer(3) });
    expect(snapshots).toHaveLength(0);
    transport.send({ t: 'ping', time: 1 });
    transport.sendInputs(new ArrayBuffer(8));
    expect(socket.sent).toHaveLength(2);
    transport.close();
    transport.send({ t: 'ping', time: 2 });
    expect(socket.sent).toHaveLength(2);
  });
});

it('answers pings in solo play', () => {
  saveSoloCharacter('Robin', DEFAULT_APPEARANCE);
  const transport = new SoloTransport(readSolo()!);
  const messages: { t: string }[] = [];
  transport.start({
    state: () => undefined,
    message: (message) => messages.push(message),
    snapshot: () => undefined,
  });
  transport.send({ t: 'ping', time: 5 });
  expect(messages.at(-1)).toMatchObject({ t: 'pong', time: 5 });
  transport.close();
});
