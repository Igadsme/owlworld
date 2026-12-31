import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../../shared/core/appearance';
import { emptyProgress } from '../../../shared/activities/quests';
import type { FriendsView, GroupsView, Me, PlayerProfile } from '../../../shared/protocol/api';
import { getCampus, getPlaces } from '../../../shared/world/campus';
import { getInterior } from '../../../shared/world/interiors';
import { LIBRARY, onGround } from '../../support/places';
import type { ClientMessage } from '../../../shared/protocol/messages';
import { App } from '../../../src/App';
import { getClient, setClient, type GameClient } from '../../../src/game/client/GameClient';
import { setViewport, type Viewport } from '../../../src/game/scene/Viewport';
import { Chat } from '../../../src/ui/Chat';
import * as session from '../../../src/game/session';
import { AppearanceEditor } from '../../../src/ui/AppearanceEditor';
import { Game, Panels, World } from '../../../src/ui/Game';
import { CampusChoice, Menu } from '../../../src/ui/Menu';
import { Account } from '../../../src/ui/Settings';
import { freshSession, useGameStore, type Panel } from '../../../src/state/store';
import { FakeAudioContext, place, startSolo, stubCanvas } from './support';

const store = () => useGameStore.getState();
const set = useGameStore.setState;

const me = (patch: Partial<Me> = {}): Me =>
  ({
    id: 'me',
    username: 'Wren',
    email: 'wren@example.test',
    emailVerified: true,
    guest: false,
    role: 'player',
    bio: '',
    characters: [{ id: 'c1', name: 'Wren', appearance: DEFAULT_APPEARANCE }],
    settings: null,
    privacy: {
      showOnline: true,
      friendRequests: true,
      shareLocation: true,
      directMessages: 'everyone',
      groupInvites: 'everyone',
      voice: 'everyone',
    },
    progress: emptyProgress(),
    inventory: {},
    ...patch,
  }) as unknown as Me;

type Handler = (body: unknown) => { status?: number; body: unknown };
let routes: Record<string, Handler>;
let calls: { method: string; path: string; body: unknown }[];
let sent: ClientMessage[];

/** Buttons and panels talk to the game through these two seams: HTTP and client messages. */
beforeEach(() => {
  stubCanvas();
  localStorage.clear();
  routes = {};
  calls = [];
  sent = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: { method?: string; body?: string } = {}) => {
      const method = init.method ?? 'GET';
      const body: unknown = init.body ? JSON.parse(init.body) : undefined;
      calls.push({ method, path, body });
      const handler = routes[`${method} ${path}`];
      if (!handler) return new Response('<html>', { headers: { 'content-type': 'text/html' } });
      const reply = handler(body);
      return new Response(JSON.stringify(reply.body), {
        status: reply.status ?? 200,
        headers: { 'content-type': 'application/json' },
      });
    }),
  );
  set({
    ...freshSession(),
    phase: 'MAIN_MENU',
    menu: 'home',
    me: null,
    serverAvailable: true,
    guestsAllowed: true,
    inviteOnly: false,
    invite: '',
    online: true,
    characterId: 'c1',
    toasts: [],
    friends: null,
    groups: null,
    notifications: [],
    mutedPlayers: {},
    editing: null,
    softwareRenderer: true,
    stillMenu: false,
  });
  setClient({
    send: (message: ClientMessage) => sent.push(message),
    emote: (emote: string) => sent.push({ t: 'emote', emote } as ClientMessage),
    gesture: (kind: string, to: string) => sent.push({ t: 'gesture', kind, to } as ClientMessage),
    companion: () => null,
    interact: vi.fn(),
    respawn: vi.fn(),
    dispose: vi.fn(),
    remotes: new Map(),
    now: () => 10 * 120_000,
    target: () => null,
    zone: 'kennesaw',
    position: [0, 0, 80],
    camera: { yaw: 0, pitch: 0 },
    facing: 0,
    route: null,
    openDoors: new Set(),
    vehicles: new Map(),
    kindOf: () => 'shuttle',
    npcPoseNow: () => null,
  } as unknown as GameClient);
});
afterEach(() => {
  cleanup();
  setClient(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const click = (name: string | RegExp): void => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const type = (label: string | RegExp, value: string): void => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
const openPanel = (panel: Panel, subject?: { id: string; name: string }) => {
  set({ phase: 'PLAYING' });
  store().openPanel(panel, subject);
  return render(<Panels />);
};

describe('menu', () => {
  it('shows field errors from the server, then moves a new account on to the creator', async () => {
    let first = true;
    routes['POST /api/auth/register'] = () => {
      if (!first) return { status: 201, body: { next: 'play' } };
      first = false;
      return {
        status: 400,
        body: {
          error: 'bad',
          message: 'Check the highlighted fields.',
          fields: { email: 'Enter an email address.' },
        },
      };
    };
    routes['GET /api/session'] = () => ({
      body: { me: me({ characters: [] }), guests: true, verification: false },
    });
    render(<Menu />);
    click('Create an account');
    expect(screen.getByRole('heading', { name: 'Create an account' })).toHaveFocus();
    click('Create account');
    expect(await screen.findByText('Enter an email address.')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    type('Username', 'Wren');
    click('Create account');
    expect(await screen.findByRole('heading', { name: 'Make your character' })).toBeInTheDocument();
    expect(screen.getByLabelText('Character name')).toHaveValue('Wren');
  });

  it('sends people who must confirm their email to their inbox', async () => {
    routes['POST /api/auth/register'] = () => ({ status: 202, body: { next: 'verify' } });
    set({ menu: 'register' });
    render(<Menu />);
    type('Email', 'wren@example.test');
    click('Create account');
    expect(await screen.findByText(/wren@example.test/)).toBeInTheDocument();
  });

  it('asks for an invitation and agreement while the server is a private test', async () => {
    let reply: { status: number; body: unknown } = {
      status: 400,
      body: { error: 'bad', message: 'No.', fields: { agreed: 'Tick this to take part.' } },
    };
    routes['POST /api/auth/register'] = () => reply;
    set({ inviteOnly: true, guestsAllowed: false, invite: 'ABCD-EFGH-JKMN' });
    render(<Menu />);
    expect(screen.getByText(/private test/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Visit as a guest' })).toBeNull();
    click('Create an account');
    expect(screen.getByLabelText('Invitation code')).toHaveValue('ABCD-EFGH-JKMN');
    click('Create account');
    expect(await screen.findByText('Tick this to take part.')).toBeInTheDocument();
    reply = { status: 202, body: { next: 'verify' } };
    fireEvent.click(screen.getByLabelText('I have read this and agree'));
    click('Create account');
    await screen.findByText(/confirmation link/);
    expect(calls.filter((c) => c.path.endsWith('/register')).map((c) => c.body)).toMatchObject([
      { invite: 'ABCD-EFGH-JKMN', agreed: false },
      { invite: 'ABCD-EFGH-JKMN', agreed: true },
    ]);
  });

  it('logs in and shows the student card', async () => {
    routes['POST /api/auth/login'] = () => ({ body: { ok: true } });
    routes['GET /api/session'] = () => ({ body: { me: me(), guests: true, verification: false } });
    set({ menu: 'login' });
    render(<Menu />);
    type('Email', 'wren@example.test');
    type('Password', 'secret-words-here');
    click('Log in');
    expect(await screen.findByText('Student')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Campus office' })).toBeNull();
  });

  it('confirms an emailed link and offers to try again when it is stale', async () => {
    routes['POST /api/auth/verify'] = () => ({
      status: 400,
      body: { error: 'x', message: 'That link has expired.' },
    });
    set({ menu: 'verify', linkToken: 'abc' });
    const view = render(<Menu />);
    expect(await screen.findByText('That link has expired.')).toBeInTheDocument();
    view.unmount();
    routes['POST /api/auth/verify'] = () => ({ body: { ok: true } });
    render(<Menu />);
    expect(await screen.findByRole('heading', { name: 'Email confirmed' })).toBeInTheDocument();
  });

  it('resets a password and visits as a guest', async () => {
    routes['POST /api/auth/forgot'] = () => ({ body: { ok: true } });
    routes['POST /api/auth/reset'] = () => ({ body: { ok: true } });
    set({ menu: 'forgot' });
    render(<Menu />);
    type('Email', 'wren@example.test');
    click('Send reset link');
    expect(await screen.findByText(/reset link is on its way/)).toBeInTheDocument();
    act(() => set({ menu: 'reset', linkToken: 'tok' }));
    type('New password', 'another-good-one-1');
    click('Save password');
    await waitFor(() => expect(store().menu).toBe('login'));
    expect(calls.at(-1)?.body).toEqual({ token: 'tok', password: 'another-good-one-1' });

    routes['POST /api/auth/guest'] = () => ({ status: 201, body: { ok: true } });
    routes['GET /api/session'] = () => ({
      body: { me: me({ guest: true, characters: [] }), guests: true, verification: false },
    });
    act(() => set({ menu: 'guest' }));
    type('Name', 'Wren');
    click('Get a visitor pass');
    await waitFor(() => expect(store().menu).toBe('creator'));
  });

  it('lists worlds with their crowd and closes full ones', async () => {
    routes['GET /api/worlds'] = () => ({
      body: [
        { id: 'maple', name: 'Maple', players: 12, capacity: 50 },
        { id: 'cedar', name: 'Cedar', players: 50, capacity: 50 },
      ],
    });
    set({ me: me(), menu: 'worlds' });
    render(<Menu />);
    expect(await screen.findByRole('button', { name: /Maple/ })).toHaveTextContent('12 of 50 here');
    expect(screen.getByRole('button', { name: /Cedar/ })).toBeDisabled();
  });

  it('manages characters: choose, edit, delete after confirming', async () => {
    const two = me({
      characters: [
        { id: 'c1', name: 'Wren', appearance: DEFAULT_APPEARANCE },
        { id: 'c2', name: 'Finch', appearance: { ...DEFAULT_APPEARANCE, hair: 'none' } },
      ],
    } as Partial<Me>);
    routes['DELETE /api/characters/c2'] = () => ({ body: { ok: true } });
    routes['GET /api/session'] = () => ({ body: { me: me(), guests: true, verification: false } });
    set({ me: two, menu: 'characters' });
    render(<Menu />);
    fireEvent.click(screen.getByRole('button', { name: /^Finch/ }));
    expect(store().characterId).toBe('c2');
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[1]);
    const confirm = screen.getByRole('group', { name: 'Delete Finch?' });
    fireEvent.click(within(confirm).getAllByRole('button')[0]);
    await waitFor(() => expect(store().me?.characters).toHaveLength(1));
    click('Edit');
    expect(screen.getByRole('heading', { name: 'Edit Wren' })).toBeInTheDocument();
  });

  it('edits a look and rejects a bad name before asking the server', async () => {
    routes['PUT /api/characters/c1'] = () => ({ body: { id: 'c1' } });
    routes['GET /api/session'] = () => ({ body: { me: me(), guests: true, verification: false } });
    set({ me: me(), menu: 'creator', editing: 'c1' });
    render(<Menu />);
    type('Character name', '!');
    click('Save character');
    expect(calls).toHaveLength(0);
    expect(screen.getByLabelText('Character name')).toHaveAttribute('aria-invalid', 'true');
    type('Character name', 'Wrenna');
    fireEvent.click(screen.getByRole('tab', { name: 'Clothes' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Grey jacket and jeans' }));
    for (const tab of ['Face and hair', 'Extras', 'Body'])
      fireEvent.click(screen.getByRole('tab', { name: tab }));
    click('Surprise me');
    click('Save character');
    await waitFor(() => expect(store().menu).toBe('worlds'));
    expect(calls[0]).toMatchObject({ method: 'PUT', body: { name: 'Wrenna' } });
  });

  it('asks which campus to start on, and offers the last one again', () => {
    const { rerender } = render(<CampusChoice />);
    const pick = (name: RegExp): HTMLInputElement => screen.getByRole('radio', { name });
    expect(pick(/Kennesaw/)).toBeChecked();
    fireEvent.click(pick(/Marietta/));
    expect(store().campus).toBe('marietta');
    rerender(<CampusChoice last="marietta" />);
    fireEvent.click(pick(/Where I left off/));
    expect(store().campus).toBeNull();
  });

  it('offers solo play when no server answers', () => {
    set({ serverAvailable: false });
    render(<Menu />);
    expect(screen.getByText(/No multiplayer server answered/)).toBeInTheDocument();
    click('Credits');
    expect(screen.getByText(/did not make, endorse, or review it/)).toBeInTheDocument();
  });
});

describe('panels', () => {
  it('changes settings with labelled controls and moves between tabs with arrows', () => {
    openPanel('settings');
    fireEvent.change(screen.getByLabelText('Graphics quality'), { target: { value: 'low' } });
    expect(store().settings).toMatchObject({ graphicsQuality: 'low', shadows: 'off' });
    fireEvent.change(screen.getByLabelText('Frame rate limit'), { target: { value: '30' } });
    expect(store().settings.frameLimit).toBe(30);
    const graphics = screen.getByRole('tab', { name: 'Graphics' });
    fireEvent.keyDown(graphics, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'Controls' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.change(screen.getByLabelText('Camera distance'), { target: { value: '9' } });
    expect(store().settings.cameraDistance).toBe(9);
    for (const tab of ['Sound', 'Voice', 'Comfort'])
      fireEvent.click(screen.getByRole('tab', { name: tab }));
    fireEvent.click(screen.getByLabelText('Reduce motion'));
    expect(store().settings.reducedMotion).toBe(true);
    click('Reset all settings');
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Reset everything here?' })).getAllByRole(
        'button',
      )[0],
    );
    expect(store().settings.reducedMotion).toBe(false);
    click('Close settings');
    expect(store().panel).toBeNull();
  });

  it('puts an action on another key and back', () => {
    openPanel('settings');
    fireEvent.click(screen.getByRole('tab', { name: 'Controls' }));
    const choose = (name: string, code: string): void => {
      fireEvent.click(screen.getByRole('button', { name }));
      fireEvent.keyDown(window, { code });
    };
    choose('Map: M. Change', 'KeyL');
    expect(store().settings.keys).toEqual({ map: 'KeyL' });
    choose('Map: L. Change', 'F5');
    expect(store().toasts.at(-1)?.title).toBe('That key is taken');
    choose('Map: L. Change', 'Escape');
    expect(store().settings.keys).toEqual({ map: 'KeyL' });
    expect(store().panel).toBe('settings');
    fireEvent.click(screen.getByRole('button', { name: 'Put the usual keys back' }));
    expect(store().settings.keys).toEqual({});
  });

  it('gives every setting a control that changes it', () => {
    vi.stubGlobal('RTCPeerConnection', class {});
    vi.stubGlobal('AudioContext', FakeAudioContext);
    const devices = [
      { kind: 'audioinput', deviceId: 'mic-1', label: 'Desk microphone' },
      { kind: 'audioinput', deviceId: 'mic-2', label: '' },
      { kind: 'audiooutput', deviceId: 'out-1', label: 'Headphones' },
    ];
    vi.stubGlobal('navigator', {
      ...navigator,
      mediaDevices: {
        getUserMedia: vi.fn(),
        enumerateDevices: async () => devices,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });
    openPanel('settings');
    const pick = (label: string, value: string): void =>
      void fireEvent.change(screen.getByLabelText(label), { target: { value } });
    const flips = (
      label: string | RegExp,
      key: keyof ReturnType<typeof store>['settings'],
    ): void => {
      const before = store().settings[key];
      fireEvent.click(screen.getByLabelText(label));
      expect(store().settings[key], String(label)).toBe(!before);
    };
    pick('Shadows', 'high');
    pick('Textures', 'low');
    pick('Crowd', 'high');
    pick('Resolution', '0.75');
    flips('Adjust resolution automatically', 'dynamicResolution');
    fireEvent.click(screen.getByRole('tab', { name: 'Controls' }));
    pick('Mouse sensitivity', '1.5');
    flips('Invert vertical look', 'invertY');
    pick('Field of view', '70');
    pick('View', 'first');
    pick('Camera position', 'left');
    pick('Stick speed', '1.5');
    flips('Use a controller', 'controller');
    expect(store().settings).toMatchObject({
      fieldOfView: 70,
      cameraView: 'first',
      cameraSide: 'left',
      controllerSpeed: 1.5,
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Sound' }));
    pick('Everything', '0.1');
    pick('Campus ambience', '0.2');
    pick('Footsteps and effects', '0.3');
    pick("Other people's voices", '0.4');
    fireEvent.click(screen.getByRole('tab', { name: 'Comfort' }));
    flips('Larger text', 'largeText');
    flips('Names over people', 'showNameplates');
    flips('Minimap', 'showMinimap');
    expect(store().settings).toMatchObject({
      shadows: 'high',
      textures: 'low',
      crowdDensity: 'high',
      resolutionScale: 0.75,
      mouseSensitivity: 1.5,
      volumeMaster: 0.1,
      volumeAmbience: 0.2,
      volumeEffects: 0.3,
      volumeVoice: 0.4,
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Voice' }));
    if (screen.queryByText(/cannot do voice chat/)) throw new Error('voice should be available');
    flips('Push to talk', 'pushToTalk');
    act(() => store().resetSettings());
  });

  it('lists microphones by name and keeps a saved one that is unplugged', async () => {
    vi.stubGlobal('RTCPeerConnection', class {});
    vi.stubGlobal('AudioContext', FakeAudioContext);
    vi.stubGlobal('navigator', {
      ...navigator,
      mediaDevices: {
        getUserMedia: vi.fn(),
        enumerateDevices: async () => [
          { kind: 'audioinput', deviceId: 'mic-1', label: 'Desk microphone' },
          { kind: 'audioinput', deviceId: 'mic-2', label: '' },
        ],
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });
    store().updateSettings({ microphoneId: 'old-mic' });
    openPanel('settings');
    fireEvent.click(screen.getByRole('tab', { name: 'Voice' }));
    expect(await screen.findByRole('option', { name: 'Desk microphone' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Device 2' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /not connected/ })).toBeInTheDocument();
    expect(screen.getByText(/once you allow the microphone/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Microphone'), { target: { value: 'mic-1' } });
    expect(store().settings.microphoneId).toBe('mic-1');
    act(() => store().resetSettings());
  });

  it('keeps outfits under a name and changes back into them', () => {
    localStorage.clear();
    let look = DEFAULT_APPEARANCE;
    const onChange = vi.fn((next: typeof look) => {
      look = next;
      view.rerender(<AppearanceEditor look={look} onChange={onChange} inventory={{}} />);
    });
    const view = render(<AppearanceEditor look={look} onChange={onChange} inventory={{}} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Clothes' }));
    expect(screen.getByRole('button', { name: 'Keep outfit' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Outfit name'), { target: { value: 'Gym' } });
    fireEvent.click(screen.getByRole('button', { name: 'Keep outfit' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Layered hoodie and trousers' }));
    expect(look.outfit).toBe('m-adult-04');
    fireEvent.click(screen.getByRole('button', { name: 'Gym' }));
    expect(look.outfit).toBe(DEFAULT_APPEARANCE.outfit);
    fireEvent.click(screen.getByRole('button', { name: 'Remove outfit Gym' }));
    expect(screen.queryByRole('button', { name: 'Gym' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close up' }));
    expect(screen.getByRole('button', { name: 'Close up' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.change(screen.getByLabelText('Light'), { target: { value: 'evening' } });
    expect(screen.getByLabelText('Light')).toHaveValue('evening');
  });

  it('offers every part of a look, and only what has been earned', () => {
    let look = DEFAULT_APPEARANCE;
    const onChange = vi.fn((next: typeof look) => {
      look = next;
      view.rerender(<AppearanceEditor look={look} onChange={onChange} inventory={{}} />);
    });
    const view = render(<AppearanceEditor look={look} onChange={onChange} inventory={{}} />);
    expect(screen.getByText(/preview needs WebGL/)).toBeInTheDocument();
    const changed = new Set<string>();
    for (const tab of ['Face and hair', 'Body', 'Clothes', 'Extras']) {
      fireEvent.click(screen.getByRole('tab', { name: tab }));
      const groups = screen
        .getAllByRole('group')
        .filter((group) => within(group).queryAllByRole('radio').length > 0);
      expect(groups.length, tab).toBeGreaterThan(0);
      for (let i = 0; i < groups.length; i += 1) {
        const group = screen
          .getAllByRole('group')
          .filter((item) => within(item).queryAllByRole('radio').length > 0)[i];
        const other = within(group)
          .getAllByRole<HTMLInputElement>('radio')
          .filter((radio) => !radio.checked && !radio.disabled)
          .at(-1);
        if (!other) continue;
        const old = look;
        fireEvent.click(other);
        for (const key of Object.keys(look) as (keyof typeof look)[])
          if (look[key] !== old[key]) changed.add(key);
      }
    }
    fireEvent.click(screen.getByRole('tab', { name: 'Body' }));
    fireEvent.change(screen.getByLabelText('Height'), { target: { value: '1.05' } });
    expect(look.height).toBe(1.05);
    for (const key of [
      ...['person', 'outfit', 'keep', 'body', 'head', 'eyewear', 'back', 'wrist', 'accentColor'],
      ...['skin', 'hairColor', 'eyeColor', 'topColor', 'bottomColor', 'shoeColor'],
    ])
      expect(changed, key).toContain(key);
    // A face with another build brings clothes that fit.
    fireEvent.click(screen.getByRole('tab', { name: 'Face and hair' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Black curls and beard' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Black bob' }));
    expect(look).toMatchObject({ person: 'f-adult-05', outfit: 'f-adult-05' });
    fireEvent.click(screen.getByRole('tab', { name: 'Extras' }));
    const locked = screen.getAllByRole<HTMLInputElement>('radio').filter((radio) => radio.disabled);
    expect(locked.length).toBeGreaterThan(0);
    for (const name of ['Turn left', 'Wave', 'Turn right']) click(name);
    const before = look;
    click('Surprise me');
    expect(look).not.toEqual(before);
  });

  it('runs the journal: start, track, finished, and achievements', () => {
    const progress = emptyProgress();
    progress.quests.orientation = { status: 'active', step: 1, count: 0 } as never;
    progress.quests['move-in'] = { status: 'done', step: 4, count: 0 } as never;
    progress.achievements = ['first-steps'];
    set({ progress });
    openPanel('journal');
    expect(screen.getByRole('heading', { name: 'Campus Orientation' })).toBeInTheDocument();
    click('Track');
    expect(sent.at(-1)).toEqual({ t: 'quest', action: 'track', id: 'orientation' });
    fireEvent.click(screen.getByLabelText(/Show the way/));
    expect(store().followQuest).toBe(false);
    fireEvent.click(screen.getByRole('tab', { name: /Available/ }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Start' })[0]);
    expect(sent.at(-1)).toMatchObject({ t: 'quest', action: 'start' });
    fireEvent.click(screen.getByRole('tab', { name: /Finished/ }));
    expect(screen.getByRole('heading', { name: 'Move-In Day' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Achievements/ }));
    expect(screen.getAllByText('Not earned yet').length).toBeGreaterThan(3);
  });

  it('eats from the backpack and buys only what is affordable', () => {
    set({ inventory: { pasta: 2, 'bucket-hat': 1 } as never });
    const view = openPanel('backpack');
    fireEvent.click(screen.getAllByRole('button', { name: /Eat|Drink|Wear/ })[0]);
    expect(sent.length + Number(store().panel === 'wardrobe')).toBeGreaterThan(0);
    view.unmount();
    set({ progress: { ...emptyProgress(), feathers: 30 } });
    openPanel('shop');
    const buy = screen.getAllByRole('button', { name: /^Buy/ });
    const [cheap] = buy.filter((button) => !(button as HTMLButtonElement).disabled);
    fireEvent.click(cheap);
    expect(sent.at(-1)).toMatchObject({ t: 'buy' });
    expect(buy.some((button) => (button as HTMLButtonElement).disabled)).toBe(true);
  });

  it('sets a course from the events board, and plays an emote', () => {
    const view = openPanel('events');
    fireEvent.click(screen.getAllByRole('button', { name: /Show me where|Join in/ })[0]);
    expect(store().waypoint).toMatchObject({ zone: 'kennesaw', source: 'pin' });
    expect(store().panel).toBeNull();
    view.unmount();
    openPanel('emotes');
    click(/Dance/);
    expect(sent.at(-1)).toEqual({ t: 'emote', emote: 'dance' });
  });

  it('offers a gesture to whoever stands close, and none when nobody does', () => {
    const view = openPanel('emotes');
    expect(screen.getByRole('button', { name: 'High five' })).toBeDisabled();
    view.unmount();
    getClient()!.companion = () => ({ id: 'ada', name: 'Ada', player: true });
    openPanel('emotes');
    expect(screen.getByText('Ada is asked first.')).toBeTruthy();
    click('High five');
    expect(sent.at(-1)).toEqual({ t: 'gesture', kind: 'high-five', to: 'ada' });
    expect(store().toasts.at(-1)).toMatchObject({ title: 'High five?', body: 'Waiting for Ada.' });
    expect(store().panel).toBeNull();
  });

  it('changes clothes on campus and saves the look to the character', async () => {
    routes['PUT /api/characters/c1'] = () => ({ status: 500, body: { error: 'x', message: 'no' } });
    set({
      self: {
        id: 'me',
        entity: 1,
        name: 'Wren',
        appearance: DEFAULT_APPEARANCE,
        guest: false,
        staff: false,
      },
    });
    openPanel('wardrobe');
    fireEvent.click(screen.getByRole('tab', { name: 'Clothes' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Grey jacket and jeans' }));
    click('Wear this');
    expect(sent.at(-1)).toMatchObject({ t: 'appearance', appearance: { outfit: 'm-adult-07' } });
    await waitFor(() => expect(store().toasts.at(-1)?.title).toBe('That look was not saved'));
  });

  it('finds a place on the map and walks there', () => {
    openPanel('map');
    type('Find a place', 'sturgis');
    click(/Sturgis Library/);
    expect(screen.getByText(/Kennesaw Campus/, { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByText('You can go inside.')).toBeInTheDocument();
    expect(screen.getByText(/ m away, \d+ minutes? on foot/)).toBeInTheDocument();
    // What the map data says is kept apart from what the game made up.
    fireEvent.click(screen.getByText('About the real building'));
    const known = screen.getByRole('heading', { name: 'From public map data' });
    const invented = screen.getByRole('heading', { name: 'Made for the game' });
    expect(known.compareDocumentPosition(invented)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByText(/m above sea level/)).toBeInTheDocument();
    expect(screen.getByText(/This is not a floor plan/)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /on OpenStreetMap/ });
    expect(link.getAttribute('href')).toMatch(/^https:\/\/www\.openstreetmap\.org\/\?mlat=34\.0/);
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    click('Take me there');
    expect(store().waypoint?.label).toContain('Sturgis Library');
  });

  it('shows the other campus with the way to the shuttle, and turns to face north again', () => {
    openPanel('map');
    click(getCampus('marietta').name);
    expect(screen.queryByTestId('map-player')).toBeNull();
    type('Find a place', 'norton');
    click(/Norton Residence Hall/);
    expect(screen.getByText(/\d+ m on foot, .* with a shuttle ride/)).toBeInTheDocument();
    click('Take me there');
    expect(store().waypoint).toMatchObject({ zone: 'marietta' });
    openPanel('map');
    const shuttle = (): string | null =>
      screen.getAllByTestId('map-shuttle').at(-1)!.getAttribute('transform');
    const north = shuttle();
    fireEvent.click(screen.getAllByRole('button', { name: 'Turn the map' }).at(-1)!);
    expect(shuttle()).not.toBe(north);
    fireEvent.click(screen.getAllByRole('button', { name: 'North up' }).at(-1)!);
    expect(shuttle()).toBe(north);
  });

  it('opens floor plans, changes floor, and leads to a room', () => {
    openPanel('map');
    type('Find a place', 'sturgis');
    click(/Sturgis Library/);
    click('Floors and rooms');
    const interior = getInterior(LIBRARY);
    click('Floor 2');
    const plan = screen.getByTestId('floor-plan');
    expect(plan).toHaveAccessibleName(/^Floor 2 of/);
    const { minX, maxX, minZ, maxZ } = interior.bounds;
    const scale = Math.min(640 / (maxX - minX + 6), 440 / (maxZ - minZ + 6));
    const room = interior.rooms.find(
      (one) => one.floor === 1 && !one.locked && one.kind !== 'corridor',
    )!;
    const [area] = room.patches;
    const at = {
      clientX: 360 + ((area.minX + area.maxX) / 2 - (minX + maxX) / 2) * scale,
      clientY: 270 + ((area.minZ + area.maxZ) / 2 - (minZ + maxZ) / 2) * scale,
    };
    fireEvent.keyDown(plan, { key: '+' });
    fireEvent.keyDown(plan, { key: '-' });
    for (const type of ['pointerdown', 'pointerup'])
      fireEvent(
        plan,
        Object.assign(new MouseEvent(type, { bubbles: true, ...at }), { pointerId: 1 }),
      );
    expect(store().waypoint).toMatchObject({ zone: LIBRARY, floor: 1 });
  });

  it('rides the lift to another floor', () => {
    set({ lift: { floor: 0, floors: 3 } });
    openPanel('lift');
    expect(screen.getByRole('button', { name: 'Floor 1, you are here' })).toBeDisabled();
    click('Floor 3');
    expect(sent.at(-1)).toEqual({ t: 'lift', floor: 2 });
    expect(store().panel).toBeNull();
  });

  it('tells when the next shuttle comes, and leads to its stop', () => {
    openPanel('map');
    // Times count down between two answers from the server.
    expect(sent).toContainEqual({ t: 'shuttles' });
    expect(screen.getAllByText('No time yet').length).toBeGreaterThan(3);
    act(() =>
      set({
        arrivals: {
          campus: 'kennesaw',
          at: Date.now(),
          list: [
            { stop: 'green', vehicle: 0, seconds: 0 },
            { stop: 'commons', vehicle: 0, seconds: 40 },
            { stop: 'west', vehicle: 1, seconds: 300 },
          ],
          buses: [{ vehicle: 0, x: 4, z: -20 }],
        },
      }),
    );
    const times = within(screen.getByLabelText('Shuttle stops'));
    for (const text of ['Here now', 'Under a minute', '5 min', 'Closest to you'])
      expect(times.getByText(text)).toBeTruthy();
    expect(within(screen.getByTestId('campus-map')).getByText('Campus shuttle')).toBeTruthy();
    fireEvent.click(times.getByLabelText('Walk to Campus Green stop'));
    expect(store().waypoint).toMatchObject({ label: 'Campus Green shuttle stop' });
    expect(store().panel).toBeNull();
  });

  it('drops a pin, follows friends, zooms, drags, and filters the map', () => {
    SVGElement.prototype.setPointerCapture = () => undefined;
    const friend = (id: string, name: string, zone: string) => ({
      id,
      name,
      online: true,
      world: 'Maple',
      location: { zone, x: 62, y: 5, z: -8 },
    });
    set({
      friends: {
        friends: [friend('ada', 'Ada', 'kennesaw'), friend('bo', 'Bo', 'atlantis')],
        incoming: [],
        outgoing: [],
        blocked: [],
      } as unknown as FriendsView,
    });
    const view = openPanel('map');
    const map = screen.getByTestId('campus-map');
    const pointer = (type: string, x: number, y: number): void => {
      fireEvent(
        map,
        Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }), {
          pointerId: 1,
        }),
      );
    };
    const tap = (x: number, y: number): void => {
      pointer('pointerdown', x, y);
      pointer('pointerup', x, y);
    };
    const spot = (testId: string): [number, number] => {
      const [, x, y] = /translate\((\S+) (\S+)\)/.exec(
        screen.getByTestId(testId).getAttribute('transform')!,
      )!;
      return [Number(x), Number(y)];
    };
    const [px, py] = spot('map-player');
    tap(px + 20, py);
    expect(store().waypoint).toMatchObject({ zone: 'kennesaw', source: 'pin' });
    const { x, z } = store().waypoint!;
    expect(Math.hypot(x - 20 / 1.1, z - 80)).toBeLessThan(15);
    click('Clear');
    expect(store().waypoint).toBeNull();

    const whole = spot('map-shuttle');
    const apart = (): number => {
      const [a, b] = [spot('map-shuttle'), spot('map-player')];
      return Math.hypot(a[0] - b[0], a[1] - b[1]);
    };
    const wide = apart();
    click('Zoom in');
    fireEvent.wheel(map, { deltaY: -100 });
    expect(apart()).toBeGreaterThan(wide * 1.5);
    const near = spot('map-shuttle');
    pointer('pointermove', 0, 0);
    expect(spot('map-shuttle')).toEqual(near);
    pointer('pointerdown', 100, 100);
    pointer('pointermove', 102, 100);
    expect(spot('map-shuttle')).toEqual(near);
    pointer('pointermove', 60, 80);
    pointer('pointerup', 60, 80);
    expect(spot('map-shuttle')[0]).toBeCloseTo(near[0] - 40);
    expect(spot('map-shuttle')[1]).toBeCloseTo(near[1] - 20);
    expect(store().waypoint).toBeNull();
    fireEvent.keyDown(map, { key: 'ArrowRight' });
    expect(spot('map-shuttle')[0]).toBeLessThan(near[0] - 60);
    for (let i = 0; i < 12; i += 1) click('Zoom out');
    expect(apart()).toBeLessThan(wide);
    expect(spot('map-shuttle')).not.toEqual(whole);
    // Far past the edge of the campus there is nowhere to stand.
    tap(-3000, -3000);
    expect(store().toasts.at(-1)?.title).toBe('No way there');

    fireEvent.change(screen.getByLabelText('Kind of place'), { target: { value: 'dining' } });
    const listed = screen.getAllByRole('listitem').length;
    const dining = getPlaces('kennesaw').filter((place) => place.category === 'dining').length;
    expect(listed).toBeGreaterThanOrEqual(dining);
    expect(dining).toBeGreaterThan(0);
    type('Find a place', 'zzz');
    expect(screen.getByText('Nothing by that name.')).toBeInTheDocument();
    click('Walk to Bo');
    expect(store()).toMatchObject({ waypoint: null, panel: 'map' });
    click('Walk to Ada');
    expect(store()).toMatchObject({
      waypoint: { zone: 'kennesaw', x: 62, z: -8, label: 'Ada', source: 'friend' },
      panel: null,
    });
    view.unmount();
  });
});

describe('people', () => {
  const friends: FriendsView = {
    friends: [{ id: 'ada', name: 'Ada', online: true, world: 'Maple' }],
    incoming: [{ id: 'ben', name: 'Ben' }],
    outgoing: [{ id: 'cal', name: 'Cal' }],
    blocked: [{ id: 'dot', name: 'Dot' }],
  } as unknown as FriendsView;
  const groups: GroupsView = {
    group: {
      id: 'g1',
      name: 'Night Owls',
      owner: 'me',
      members: [
        { id: 'me', name: 'Wren', online: true },
        { id: 'eve', name: 'Eve', online: false },
      ],
    },
    invites: [{ id: 'g2', name: 'Early Birds', from: 'Ada' }],
  } as unknown as GroupsView;
  const ok: Handler = () => ({ body: { ok: true } });

  beforeEach(() => {
    set({ me: me() });
    routes['GET /api/friends'] = () => ({ body: friends });
    routes['GET /api/group'] = () => ({ body: groups });
    routes['GET /api/notifications'] = () => ({
      body: [
        {
          id: 'n1',
          text: 'Ben sent you a friend request',
          at: new Date().toISOString(),
          read: false,
        },
      ],
    });
    routes['POST /api/notifications/read'] = ok;
  });

  it('answers requests, messages friends, manages the group, and reads the inbox', async () => {
    for (const path of [
      'POST /api/friends/ben/accept',
      'DELETE /api/friends/cal',
      'DELETE /api/blocks/dot',
      'POST /api/group/invites',
      'DELETE /api/group/members/eve',
      'POST /api/group/invites/g2/accept',
    ])
      routes[path] = ok;
    openPanel('social');
    fireEvent.click(await screen.findByRole('tab', { name: /Friends/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Accept' }));
    click('Cancel request');
    click('Unblock');
    await waitFor(() => expect(calls.some((c) => c.path === '/api/blocks/dot')).toBe(true));
    fireEvent.click(screen.getByRole('tab', { name: /Group/ }));
    click('Join');
    click('Invite');
    await waitFor(() => expect(store().toasts.at(-1)?.title).toBe('Invitation sent'));
    click('Remove');
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Remove Eve?' })).getAllByRole('button')[0],
    );
    await waitFor(() => expect(calls.some((c) => c.path === '/api/group/members/eve')).toBe(true));
    fireEvent.click(screen.getByRole('tab', { name: /Inbox/ }));
    expect(await screen.findByText('Ben sent you a friend request')).toBeInTheDocument();
    await waitFor(() => expect(store().notifications[0].read).toBe(true));
    fireEvent.click(screen.getByRole('tab', { name: /Friends/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Message' }));
    expect(store()).toMatchObject({ chatOpen: true, chatChannel: { kind: 'dm', id: 'ada' } });
  });

  it('shows a profile with friend, mute, volume, block, and report', async () => {
    const profile: PlayerProfile = {
      id: 'ada',
      name: 'Ada',
      bio: 'Plays the cello.',
      level: 4,
      guest: false,
      staff: true,
      online: true,
      achievements: ['first-steps'],
      relationship: 'none',
    } as unknown as PlayerProfile;
    routes['GET /api/players/ada'] = () => ({ body: profile });
    routes['POST /api/friends'] = ok;
    routes['POST /api/blocks'] = ok;
    routes['POST /api/reports'] = () => ({ status: 201, body: { ok: true } });
    openPanel('profile', { id: 'ada', name: 'Ada' });
    expect(await screen.findByText('Plays the cello.')).toBeInTheDocument();
    click('Add friend');
    await waitFor(() => expect(store().toasts.at(-1)?.title).toBe('Friend request sent'));
    click('Mute');
    expect(store().mutedPlayers.ada).toBe(true);
    fireEvent.change(screen.getByLabelText('Their voice volume'), { target: { value: '0.5' } });
    expect(store().playerVolumes.ada).toBe(0.5);
    click('Block');
    fireEvent.click(
      within(screen.getByRole('group', { name: /^Block\?/ })).getAllByRole('button')[0],
    );
    await waitFor(() => expect(store().toasts.at(-1)?.title).toBe('Blocked'));
    click('Report');
    fireEvent.click(screen.getByLabelText('Spam'));
    fireEvent.click(screen.getByRole('button', { name: /Send/ }));
    await waitFor(() => expect(store().toasts.at(-1)?.title).toBe('Report sent'));
    expect(calls.at(-1)?.body).toMatchObject({ target: 'ada', reason: 'spam' });
  });

  it('tells solo players why the list is empty', () => {
    set({ online: false });
    openPanel('social');
    expect(screen.getByText(/playing solo/)).toBeInTheDocument();
  });
});

describe('account', () => {
  it('saves the profile, privacy, and password, and deletes the account', async () => {
    const ok: Handler = () => ({ body: { ok: true } });
    for (const path of [
      'PUT /api/me/profile',
      'PUT /api/me/privacy',
      'POST /api/me/password',
      'POST /api/me/verification',
    ])
      routes[path] = ok;
    routes['GET /api/session'] = () => ({
      body: { me: me({ emailVerified: false }), guests: true, verification: true },
    });
    routes['GET /api/me/activity'] = () => ({
      body: [
        { kind: 'quest', ref: 'orientation', at: new Date().toISOString() },
        { kind: 'minigame', ref: 'Pop quiz: 80', at: new Date().toISOString() },
        { kind: 'achievement', ref: 'first-steps', at: new Date().toISOString() },
        { kind: 'purchase', ref: 'pasta', at: new Date().toISOString() },
      ],
    });
    set({ me: me({ emailVerified: false }) });
    render(<Account onClose={vi.fn()} />);
    type('About you', 'Night owl.');
    click('Save profile');
    await waitFor(() => expect(store().toasts.at(-1)?.title).toBe('Profile saved'));
    click('Send the confirmation email again');
    await waitFor(() => expect(store().toasts.at(-1)?.title).toBe('Confirmation sent'));
    fireEvent.click(screen.getByRole('tab', { name: 'Privacy' }));
    fireEvent.change(screen.getByLabelText('Who can message me'), { target: { value: 'friends' } });
    await waitFor(() => expect(store().me?.privacy.directMessages).toBe('friends'));
    fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    expect(await screen.findByText('Finished Campus Orientation')).toBeInTheDocument();
    expect(screen.getByText('Played Pop quiz: 80')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Security' }));
    type('Current password', 'old-one-here-1');
    type('New password', 'new-one-here-1');
    click('Change password');
    await waitFor(() => expect(store().toasts.at(-1)?.title).toBe('Password changed'));
    routes['POST /api/me/delete'] = () => ({
      status: 400,
      body: {
        error: 'x',
        message: 'Check the highlighted fields.',
        fields: { confirm: 'Type DELETE.' },
      },
    });
    click('Delete my account');
    expect(await screen.findByText('Type DELETE.')).toBeInTheDocument();
    routes['POST /api/me/delete'] = ok;
    routes['GET /api/session'] = () => ({ body: { me: null, guests: true, verification: true } });
    click('Delete my account');
    await waitFor(() => expect(store().me).toBeNull());
  });

  it('upgrades a guest', async () => {
    routes['POST /api/me/upgrade'] = () => ({ body: { ok: true } });
    routes['GET /api/session'] = () => ({ body: { me: me(), guests: true, verification: false } });
    set({ me: me({ guest: true, email: null } as Partial<Me>) });
    render(<Account onClose={vi.fn()} />);
    type('Email', 'wren@example.test');
    type('Password', 'long-enough-words');
    click('Save my progress');
    await waitFor(() => expect(store().me?.guest).toBe(false));
  });
});

describe('admin', () => {
  it('shows health, handles a report, restricts, changes roles, and lists the audit log', async () => {
    const now = new Date().toISOString();
    routes['GET /api/admin/overview'] = () => ({
      body: {
        uptimeSeconds: 7300,
        version: '1.0.0',
        memoryMb: 120,
        cpuPercent: 3,
        database: 'ok',
        users: 4,
        openReports: 1,
        worlds: [
          { id: 'maple', name: 'Maple', players: 2, capacity: 50, tickMs: 0.4, tickMaxMs: 2 },
        ],
        sessions: [
          { id: 'ada', name: 'Ada', world: 'maple', zone: 'kennesaw', since: now, voice: true },
        ],
        traffic: { sentPerSecond: 2048, receivedPerSecond: 100, rejected: 0 },
        errors: [{ at: now, message: 'boom', where: 'GET /x' }],
      },
    });
    routes['GET /api/admin/reports?status=open'] = () => ({
      body: [
        {
          id: 'r1',
          target: { id: 'ben', name: 'Ben' },
          reporter: null,
          reason: 'spam',
          details: 'So many ads',
          evidence: [{ at: 1, text: 'buy now' }],
          status: 'open',
          createdAt: now,
        },
      ],
    });
    routes['GET /api/admin/users?q='] = () => ({
      body: [
        {
          id: 'ben',
          username: 'Ben',
          email: 'b@example.test',
          guest: false,
          role: 'player',
          status: 'active',
          online: true,
          openReports: 1,
          lastSeenAt: now,
          mutedUntil: null,
          suspendedUntil: null,
        },
      ],
    });
    routes['GET /api/admin/audit'] = () => ({
      body: [{ id: 'a1', at: now, actor: 'Wren', action: 'mute', target: 'Ben', details: 'spam' }],
    });
    const ok: Handler = () => ({ body: { ok: true } });
    routes['POST /api/admin/reports/r1'] = ok;
    routes['POST /api/admin/users/ben/restrict'] = ok;
    routes['POST /api/admin/users/ben/kick'] = ok;
    routes['POST /api/admin/users/ben/role'] = ok;
    set({ me: me({ role: 'admin' }), menu: 'admin' });
    render(<Menu />);
    expect(await screen.findByText('2 h')).toBeInTheDocument();
    expect(screen.getByText('boom')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Reports' }));
    expect(await screen.findByText('So many ads')).toBeInTheDocument();
    click('Mark as handled');
    await waitFor(() => expect(calls.some((c) => c.path === '/api/admin/reports/r1')).toBe(true));
    click('Restrict');
    type('Reason', 'Advertising');
    click('Apply');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.find((c) => c.path.endsWith('/restrict'))?.body).toMatchObject({
      action: 'mute',
      minutes: 1440,
      reason: 'Advertising',
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Players' }));
    fireEvent.change(await screen.findByLabelText('Role of Ben'), {
      target: { value: 'moderator' },
    });
    click('Kick');
    fireEvent.click(
      within(screen.getByRole('group', { name: 'End this visit?' })).getAllByRole('button')[0],
    );
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/kick'))).toBe(true));
    fireEvent.click(screen.getByRole('tab', { name: 'Audit log' }));
    expect(await screen.findByRole('cell', { name: 'spam' })).toBeInTheDocument();
  });
});

describe('private test', () => {
  it('makes and withdraws invitation codes', async () => {
    const entry = {
      id: 'i1',
      label: 'Ada',
      uses: 0,
      maxUses: 1,
      expiresAt: '2027-01-14T10:00:00Z',
    };
    routes['GET /api/admin/overview'] = () => ({ status: 500, body: { message: 'Down.' } });
    routes['GET /api/admin/invites'] = () => ({
      body: [
        { ...entry, state: 'open' },
        { ...entry, id: 'i2', label: 'Ben', state: 'expired' },
      ],
    });
    routes['POST /api/admin/invites'] = () => ({ status: 201, body: { code: 'ABCD-EFGH-JKMN' } });
    routes['DELETE /api/admin/invites/i1'] = () => ({ body: { ok: true } });
    set({ me: me({ role: 'admin' }), menu: 'admin' });
    render(<Menu />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Invitations' }));
    expect(await screen.findByRole('cell', { name: 'Expired' })).toBeInTheDocument();
    type('Who is it for?', 'Ada');
    click('Make a code');
    expect(await screen.findByText('ABCD-EFGH-JKMN')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      label: 'Ada',
      uses: 1,
      days: 14,
    });
    click('Withdraw');
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Stop this code?' })).getAllByRole('button')[0],
    );
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
  });

  it('hides invitations from moderators and shows them the feedback', async () => {
    routes['GET /api/admin/overview'] = () => ({ status: 500, body: { message: 'Down.' } });
    routes['GET /api/admin/feedback?status=open'] = () => ({
      body: [
        {
          id: 'f1',
          kind: 'bug',
          text: 'The door sticks.',
          version: '4.0.0',
          at: '2026-12-31T10:00:00Z',
          status: 'open',
          from: { id: 'ben', name: 'Ben' },
          context: {
            zone: 'kennesaw/library',
            position: [1, 0, 2],
            quality: 'high',
            fps: 60,
            screen: '1440 x 900',
            graphics: 'Card',
            browser: 'Browser',
          },
        },
      ],
    });
    routes['POST /api/admin/feedback/f1'] = () => ({ body: { ok: true } });
    set({ me: me({ role: 'moderator' }), menu: 'admin' });
    render(<Menu />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Feedback' }));
    expect(await screen.findByText('The door sticks.')).toBeInTheDocument();
    expect(screen.getByText(/kennesaw\/library/)).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Invitations' })).toBeNull();
    click('Close');
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/api/admin/feedback/f1')?.body).toEqual({
        status: 'closed',
      }),
    );
  });

  it('sends feedback with the details shown, or without them', async () => {
    routes['POST /api/feedback'] = () => ({ status: 201, body: { ok: true } });
    openPanel('feedback');
    expect(screen.getByText(/At kennesaw, 0, 0, 80/)).toBeInTheDocument();
    type(/What happened/, 'The door sticks.');
    click('Send');
    await waitFor(() => expect(store().panel).toBeNull());
    cleanup();
    openPanel('feedback');
    type(/What happened/, 'More people, please.');
    fireEvent.click(screen.getByLabelText('An idea'));
    fireEvent.click(screen.getByLabelText('Attach these details'));
    click('Send');
    await waitFor(() => expect(store().panel).toBeNull());
    expect(calls.map((c) => c.body)).toMatchObject([
      { kind: 'bug', version: '4.0.0', context: { zone: 'kennesaw', position: [0, 0, 80] } },
      { kind: 'idea', text: 'More people, please.', context: null },
    ]);
  });
});

describe('in play', () => {
  const escape = (): void => {
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
  };
  beforeEach(() => {
    set({
      phase: 'PLAYING',
      connection: 'open',
      me: me(),
      self: {
        id: 'me',
        entity: 1,
        name: 'Wren',
        appearance: DEFAULT_APPEARANCE,
        guest: false,
        staff: false,
      },
      world: { id: 'maple', name: 'Maple', capacity: 50 },
    });
  });

  it('shows the prompt, first steps, place, and pauses with Escape', () => {
    set({ prompt: { id: 'x', kind: 'npc', label: 'Rowan', verb: 'Talk' }, place: 'Welcome Gate' });
    render(<Game />);
    expect(screen.getByTestId('prompt')).toHaveTextContent('TalkRowan');
    expect(screen.getByTestId('first-steps')).toBeInTheDocument();
    expect(screen.getByTestId('place')).toHaveTextContent('Welcome Gate');
    escape();
    expect(store().phase).toBe('PAUSED');
    expect(screen.getByRole('button', { name: 'Resume' })).toHaveFocus();
    escape();
    expect(store().phase).toBe('PLAYING');
  });

  it('leads from the HUD to every panel and closes it with the same key', () => {
    set({ progress: { ...emptyProgress(), xp: 260, feathers: 12 }, seated: true });
    render(
      <>
        <Game />
        <Panels />
      </>,
    );
    expect(screen.getByText('Move to stand up')).toBeInTheDocument();
    for (const [name, panel, code] of [
      ['Journal', 'journal', 'KeyJ'],
      ['Backpack', 'backpack', 'KeyB'],
      ['People', 'social', 'KeyP'],
      ['Emotes', 'emotes', 'KeyG'],
    ] as const) {
      fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name }));
      expect(store().panel).toBe(panel);
      fireEvent.keyDown(window, { code, ctrlKey: true });
      expect(store().panel).toBe(panel);
      fireEvent.keyDown(window, { code });
      expect(store().panel).toBeNull();
    }
    click(/12 feathers/);
    expect(store().panel).toBe('journal');
    act(() => store().openPanel(null));
    click('Open the campus map');
    type('Find a place', 'm');
    fireEvent.keyDown(screen.getByLabelText('Find a place'), { code: 'KeyM' });
    expect(store().panel).toBe('map');
    act(() => store().openPanel(null));
    click('Voice settings');
    expect(store().panel).toBe('settings');
    act(() => store().openPanel(null));
    click('Pause game');
    click('Settings');
    expect(store()).toMatchObject({ phase: 'PAUSED', panel: 'settings' });
    act(() => store().openPanel(null));
    click('Account and privacy');
    expect(store().panel).toBe('account');
    act(() => store().openPanel(null));
    click('Go back to the plaza');
    expect(store().phase).toBe('PLAYING');
    click('Pause game');
    click('Return to menu');
    expect(store().phase).toBe('MAIN_MENU');
  });

  it('draws the minimap, route, and distance from a running game, inside and out', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-14T14:20:00Z'));
    const game = startSolo();
    set({ waypoint: { zone: 'kennesaw', x: 62, z: -8, floor: 0, label: 'Lawn', source: 'pin' } });
    act(() => game.run(1));
    render(<Game />);
    const metres = (): number =>
      Number(/(\d+) m/.exec(document.querySelector('.is-pin')?.textContent ?? '')?.[1]);
    const far = metres();
    expect(far).toBeGreaterThan(20);
    act(() => place(game, 'kennesaw', onGround('kennesaw', 52, -8)));
    act(() => game.run(1.2));
    expect(metres()).toBeLessThan(far - 10);
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext');
    act(() => place(game, LIBRARY, [0, 0, -2]));
    act(() => game.run(1.2));
    expect(screen.getByTestId('place')).toHaveTextContent('Sturgis Library');
    context.mockRestore();
    click('Clear destination');
    expect(store().waypoint).toBeNull();
    game.client.dispose();
    vi.useRealTimers();
  });

  it('holds V to talk, but not while typing, and lets go when the window loses focus', () => {
    const hold = vi.fn();
    const stop = vi.fn();
    vi.spyOn(session, 'getVoice').mockReturnValue({ hold, stop } as never);
    const turnOn = vi.spyOn(session, 'turnOnVoice').mockImplementation(() => undefined);
    set({ voice: 'off' });
    render(<Game />);
    click('Turn on voice chat');
    expect(turnOn).toHaveBeenCalledOnce();
    act(() => set({ voice: 'on', voiceMic: 'on', chatOpen: true }));
    fireEvent.keyDown(window, { code: 'KeyV' });
    expect(hold).toHaveBeenLastCalledWith(true);
    fireEvent.keyDown(window, { code: 'KeyV', repeat: true });
    expect(hold).toHaveBeenCalledOnce();
    fireEvent.keyUp(window, { code: 'KeyV' });
    expect(hold).toHaveBeenLastCalledWith(false);
    hold.mockClear();
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Message' }), { code: 'KeyV' });
    expect(hold).not.toHaveBeenCalled();
    fireEvent.blur(window);
    expect(hold).toHaveBeenLastCalledWith(false);
    act(() => set({ talking: true }));
    expect(screen.getByTestId('voice')).toHaveTextContent('You are talking');
    click('Leave');
    expect(stop).toHaveBeenCalledOnce();
  });

  it('takes and saves a picture, and leaves photo mode with Escape', async () => {
    const photograph = vi
      .fn<() => Promise<Blob | null>>()
      .mockResolvedValueOnce(new Blob(['png']))
      .mockResolvedValue(null);
    setViewport({ photograph, dispose: () => undefined } as unknown as Viewport);
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: () => 'blob:picture', revokeObjectURL: vi.fn() }),
    );
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    set({ photo: { drift: false, fov: 50 }, toasts: [] });
    render(<Game />);
    expect(screen.queryByTestId('hud')).toBeNull();
    fireEvent.change(screen.getByLabelText('Zoom'), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Camera' }));
    fireEvent.click(screen.getByLabelText('Moving camera'));
    expect(store().photo).toEqual({ drift: true, fov: 30, selfie: false });
    fireEvent.click(screen.getByRole('tab', { name: 'Pose' }));
    fireEvent.click(screen.getByRole('button', { name: 'Wave' }));

    fireEvent.click(screen.getByRole('button', { name: 'Take picture' }));
    await waitFor(() => expect(store().toasts.at(-1)?.title).toBe('Picture saved'));
    expect(click).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Take picture' }));
    await waitFor(() => expect(store().toasts.at(-1)?.kind).toBe('warning'));

    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyU' })));
    fireEvent.click(screen.getByRole('button', { name: 'Show the photo tools' }));
    escape();
    expect(store().photo).toBeNull();
    expect(screen.getByTestId('hud')).toBeTruthy();
    setViewport(null);
  });

  it('closes the topmost thing first', () => {
    set({ notice: { title: 'Sign', text: 'Hello' }, chatOpen: true });
    render(<Game />);
    escape();
    expect(store()).toMatchObject({ notice: null, chatOpen: true, phase: 'PLAYING' });
    escape();
    expect(store()).toMatchObject({ chatOpen: false, phase: 'PLAYING' });
    act(() =>
      set({
        dialogue: {
          t: 'dialogue',
          npc: 'rowan',
          name: 'Rowan',
          title: 'Guide',
          text: 'Hi',
          choices: ['Bye'],
        } as never,
      }),
    );
    escape();
    expect(sent.at(-1)).toEqual({ t: 'end-talk' });
  });

  it('answers dialogue and quizzes with number keys', () => {
    set({
      dialogue: {
        t: 'dialogue',
        npc: 'rowan',
        name: 'Rowan',
        title: 'Guide',
        text: 'Hi',
        choices: ['One', 'Two'],
      } as never,
    });
    const view = render(<Game />);
    fireEvent.keyDown(window, { key: '2' });
    expect(sent.at(-1)).toEqual({ t: 'choose', index: 1 });
    view.unmount();
    set({
      dialogue: null,
      minigame: {
        game: 'quiz',
        index: 0,
        total: 5,
        question: 'Why?',
        options: ['A', 'B', 'C'],
        previous: null,
      } as never,
    });
    render(<Game />);
    fireEvent.keyDown(window, { key: '3' });
    expect(sent.at(-1)).toEqual({ t: 'minigame', input: { kind: 'answer', option: 2 } });
    escape();
    expect(sent.at(-1)).toEqual({ t: 'quit-minigame' });
    act(() => set({ minigameResult: { t: 'minigame-end', game: 'quiz', score: 80, feathers: 8 } }));
    expect(screen.getByTestId('minigame-score')).toHaveTextContent('80');
  });

  it('plays the pattern and rhythm games', () => {
    vi.useFakeTimers();
    set({ minigame: { game: 'debug', round: 3, goal: 7, sequence: [0, 2, 1] } as never });
    const view = render(<Game />);
    act(() => void vi.advanceTimersByTime(4000));
    for (const pad of ['North', 'South', 'East'])
      fireEvent.click(screen.getByRole('button', { name: new RegExp(pad) }));
    expect(sent.at(-1)).toEqual({ t: 'minigame', input: { kind: 'sequence', pads: [0, 2, 1] } });
    view.unmount();
    set({ minigame: { game: 'workout', beats: [1000, 2000], window: 170 } as never });
    render(<Game />);
    act(() => void vi.advanceTimersByTime(1000));
    fireEvent.keyDown(window, { code: 'Space' });
    expect(sent.at(-1)).toMatchObject({ t: 'minigame', input: { kind: 'tap' } });
    act(() => void vi.advanceTimersByTime(2200));
    expect(sent.at(-1)).toEqual({ t: 'minigame', input: { kind: 'finish' } });
    vi.useRealTimers();
  });

  it('sends chat on the chosen channel, loads history, and shows unread counts', async () => {
    routes['GET /api/messages/dm/ada'] = () => ({
      body: [
        {
          id: 'old',
          channel: 'dm',
          from: { id: 'ada', name: 'Ada' },
          to: 'me',
          text: 'from yesterday',
          at: 5,
        },
      ],
    });
    set({
      chatOpen: true,
      chatChannel: { kind: 'dm', id: 'ada', name: 'Ada' },
      unread: { local: 2 },
    });
    render(<Chat />);
    expect(await screen.findByText('from yesterday')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), {
      target: { value: ' hey ' },
    });
    click('Send');
    expect(sent.at(-1)).toEqual({ t: 'chat', channel: 'dm', text: 'hey', to: 'ada' });
    expect(store().chatOpen).toBe(false);
    expect(screen.getByRole('button', { name: /Say something/ })).toHaveTextContent('2');
  });

  it('switches conversations, opens profiles, and lets old lines fade', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const line = (id: string, channel: string, from: string, text: string) => ({
      id,
      channel,
      from: { id: from.toLowerCase(), name: from },
      text,
      at: 1_000_000,
    });
    set({
      groups: { group: { id: 'g1', name: 'Night Owls', members: [] }, invites: [] } as never,
      chat: [
        line('1', 'local', 'Ada', 'hello there'),
        line('2', 'dm', 'Ben', 'psst'),
        line('3', 'group', 'Eve', 'meeting at noon'),
        line('4', 'local', 'Rude', 'ignore me'),
      ] as never,
      mutedPlayers: { rude: true },
      unread: { group: 1 },
    });
    render(<Chat />);
    const recent = screen.getByRole('list', { name: 'Recent messages' });
    expect(within(recent).getAllByRole('listitem')).toHaveLength(3);
    expect(recent).toHaveTextContent('private');
    act(() => void vi.advanceTimersByTime(10_000));
    expect(within(recent).queryAllByRole('listitem')).toHaveLength(0);
    click(/Say something/);
    const log = (): string | null => screen.getByRole('list', { name: 'Messages' }).textContent;
    expect(log()).toBe('Ada hello there');
    click(/Night Owls/);
    expect(log()).toContain('meeting at noon');
    expect(store().unread.group).toBe(0);
    expect(screen.getByPlaceholderText('Message Night Owls')).toBeInTheDocument();
    click('Ben');
    expect(log()).toContain('psst');
    click('Nearby');
    click('Ada');
    expect(store()).toMatchObject({ panel: 'profile', subject: { id: 'ada' } });
    fireEvent.submit(screen.getByRole('textbox', { name: 'Message' }));
    expect(sent).toEqual([]);
    expect(store().chatOpen).toBe(false);
    vi.useRealTimers();
  });

  it('shows reconnecting, voice states, and who is talking', () => {
    set({
      connection: 'reconnecting',
      retry: { attempt: 3, retryInMs: 100 },
      voice: 'on',
      voiceMic: 'denied',
    });
    render(<Game />);
    expect(screen.getByTestId('reconnecting')).toHaveTextContent('try 3');
    expect(screen.getByTestId('voice')).toHaveTextContent('Microphone blocked');
    act(() =>
      set({
        voiceMic: 'on',
        speakers: { ada: true },
        roster: {
          ada: {
            id: 'ada',
            entity: 2,
            name: 'Ada',
            appearance: DEFAULT_APPEARANCE,
            guest: false,
            staff: false,
          },
        },
      }),
    );
    expect(screen.getByTestId('voice')).toHaveTextContent('Ada talking nearby');
    click('Mute microphone');
    expect(store().voiceMuted).toBe(true);
  });

  it('covers loading and errors', () => {
    set({ phase: 'LOADING', loading: { fraction: 0.4, label: 'Planting trees' } });
    const view = render(<Game />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    view.unmount();
    vi.spyOn(document, 'createElement');
    set({ phase: 'BOOTING' });
    render(<App />);
    expect(screen.getByTestId('unsupported')).toHaveTextContent('WebGL 2');
  });

  it('boots to the menu, shows toasts, and offers a way out of an error', async () => {
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext');
    context.mockImplementation((() => ({})) as never);
    routes['GET /api/session'] = () => ({ body: { me: null, guests: true, verification: false } });
    set({ phase: 'BOOTING' });
    render(<App />);
    expect(screen.getByText('Opening OwlWorld')).toBeInTheDocument();
    await waitFor(() => expect(store().phase).toBe('MAIN_MENU'));
    vi.useFakeTimers();
    act(() => {
      store().toast('quest', 'New entry', 'Move-In Day');
      store().toast('warning', 'Second');
    });
    expect(screen.getByText('Move-In Day')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Dismiss' })[1]);
    expect(screen.queryByText('Second')).toBeNull();
    act(() => void vi.advanceTimersByTime(5000));
    expect(screen.queryByText('New entry')).toBeNull();
    vi.useRealTimers();
    act(() => store().fail('Lost the campus', 'The connection dropped.'));
    expect(screen.getByRole('heading', { name: 'Lost the campus' })).toHaveFocus();
    click('Back to the menu');
    expect(store()).toMatchObject({ phase: 'MAIN_MENU', error: null });
  });

  it('says so when 3D graphics cannot start', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    set({ phase: 'MAIN_MENU' });
    render(<World />).unmount();
    // Behind the menu, the still picture will do.
    expect(store()).toMatchObject({ phase: 'MAIN_MENU', stillMenu: true, error: null });
    set({ phase: 'LOADING' });
    render(<World />);
    expect(log).toHaveBeenCalled();
    expect(store().error?.title).toBe('The campus could not be drawn');
  });
});
