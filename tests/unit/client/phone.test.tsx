import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COURSES, courseKey } from '../../../shared/activities/classes';
import { emptyProgress } from '../../../shared/activities/quests';
import { DEFAULT_APPEARANCE } from '../../../shared/core/appearance';
import { DAY_MS, HOUR_MS } from '../../../shared/env/clock';
import { clubKey, EVENTS } from '../../../shared/env/events';
import type { ChatMessage, ClientMessage, PublicPlayer } from '../../../shared/protocol/messages';
import { type GameClient, setClient } from '../../../src/game/client/GameClient';
import * as Viewport from '../../../src/game/scene/Viewport';
import {
  GALLERY_LIMIT,
  keepPicture,
  listPictures,
  removePicture,
} from '../../../src/state/gallery';
import {
  dueReminders,
  momentOf,
  NOTE_LIMIT,
  readNotes,
  writeNotes,
} from '../../../src/state/planner';
import { freshSession, type PhoneApp, useGameStore } from '../../../src/state/store';
import { Phone, useReminders } from '../../../src/ui/Phone';
import { PhotoMode } from '../../../src/ui/Photo';

const store = () => useGameStore.getState();
const set = (patch: Parameters<ReturnType<typeof store>['set']>[0]) => store().set(patch);
const player = (id: string, name: string): PublicPlayer => ({
  id,
  entity: 1,
  name,
  appearance: DEFAULT_APPEARANCE,

  guest: false,
  staff: false,
});
const line = (from: PublicPlayer, text: string, extra: Partial<ChatMessage> = {}): ChatMessage =>
  ({
    id: `m-${text}`,
    channel: 'dm',
    from: { id: from.id, name: from.name },
    text,
    at: 1,
    ...extra,
  }) as ChatMessage;

let sent: ClientMessage[];
/** Tuesday, noon. */
let now: number;
const wren = player('w', 'Wren');
const click = (name: string | RegExp): void =>
  void fireEvent.click(screen.getByRole('button', { name }));
const show = (app: PhoneApp | null = null, onClose = vi.fn()) => {
  set({ panel: 'phone', phoneApp: app });
  render(<Phone onClose={onClose} />);
  return onClose;
};

beforeEach(() => {
  localStorage.clear();
  sent = [];
  now = DAY_MS + 12 * HOUR_MS;
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ messages: [], friends: [], incoming: [], outgoing: [] })),
  );
  URL.createObjectURL = vi.fn(() => 'blob:picture');
  URL.revokeObjectURL = vi.fn();
  set({
    ...freshSession(),
    phase: 'PLAYING',
    online: true,
    self: player('me', 'Robin'),
    zone: 'kennesaw',
    friends: null,
    groups: null,
    notifications: [],
    mutedPlayers: {},
    toasts: [],
    notes: [],
    progress: emptyProgress(),
  });
  setClient({
    send: (message: ClientMessage) => sent.push(message),
    emote: (emote: string) => sent.push({ t: 'emote', emote } as ClientMessage),
    now: () => now,
    dispose: vi.fn(),
    zone: 'kennesaw',
    position: [57, 0, 16],
  } as unknown as GameClient);
});
afterEach(() => {
  cleanup();
  setClient(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('phone', () => {
  it('opens every app and finds its way back home', () => {
    const onClose = show();
    expect(screen.getByRole('dialog', { name: 'Phone' })).toHaveTextContent('Tuesday');
    for (const name of [
      'Maps',
      'Messages',
      'Camera',
      'Friends',
      'Calendar',
      'Shuttle',
      'Weather',
      'Settings',
    ]) {
      click(name);
      expect(screen.getByRole('heading', { name, level: 2 })).toBeInTheDocument();
      click(name === 'Maps' ? 'Back' : 'Home screen');
    }
    click('Put the phone away');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('says what is next for this player', () => {
    set({ progress: { ...emptyProgress(), stats: { [courseKey('field-ecology')]: 1 } } });
    show();
    expect(screen.getByTestId('phone-screen')).toHaveTextContent(/In \d+ minutes?/);
    click(/^In /);
    expect(store().phoneApp).toBe('calendar');
  });

  it('leads to a place somebody searches for', () => {
    show('maps');
    fireEvent.change(screen.getByLabelText('Where to'), { target: { value: 'burruss' } });
    click(/^Burruss Building/);
    expect(store()).toMatchObject({
      panel: null,
      waypoint: { zone: 'kennesaw', label: 'Burruss Building', source: 'pin' },
    });
    cleanup();
    show('maps');
    expect(screen.getByText(/Heading to/)).toHaveTextContent('Burruss Building');
    click('Stop');
    expect(store().waypoint).toBeNull();
    fireEvent.change(screen.getByLabelText('Where to'), { target: { value: 'zzz' } });
    expect(screen.getByText('Nothing by that name.')).toBeInTheDocument();
  });

  it('reads and writes messages', () => {
    const robin = store().self!;
    set({
      chat: [
        line(wren, 'Lunch?', { to: 'me' } as Partial<ChatMessage>),
        line(robin, 'On my way', { to: 'w' } as Partial<ChatMessage>),
      ],
      dms: [{ id: 'w', name: 'Wren' }],
      unread: { 'dm:w': 1 },
    } as Partial<ReturnType<typeof store>>);
    show('messages');
    click(/^Wren/);
    const talk = screen.getByRole('list', { name: 'Messages' });
    expect(
      within(talk)
        .getAllByRole('listitem')
        .map((it) => it.className),
    ).toEqual(['', 'is-mine']);
    const box = screen.getByLabelText('Message');
    fireEvent.change(box, { target: { value: '  Save me a seat ' } });
    click('Send');
    click('Send');
    expect(sent).toEqual([{ t: 'chat', channel: 'dm', text: 'Save me a seat', to: 'w' }]);
    expect(box).toHaveValue('');
    click('Back');
    expect(screen.getByRole('button', { name: /^Wren/ })).toBeInTheDocument();
  });

  it('explains itself when nobody else is around', () => {
    set({ online: false });
    show('messages');
    expect(screen.getByText(/playing solo/)).toBeInTheDocument();
  });

  it('lists friends, and leads to the ones who share where they are', () => {
    set({
      friends: {
        friends: [
          { ...wren, online: true, location: { zone: 'kennesaw', x: 5, z: 6 } },
          { ...player('i', 'Ivy'), online: false, location: null },
        ],
        incoming: [],
        outgoing: [],
        blocked: [],
      } as unknown as ReturnType<typeof store>['friends'],
    });
    show('friends');
    expect(screen.queryByRole('button', { name: 'Join Ivy' })).toBeNull();
    click('Write to Ivy');
    expect(screen.getByRole('heading', { name: 'Ivy' })).toBeInTheDocument();
    cleanup();
    show('friends');
    click('Join Wren');
    expect(store().waypoint).toMatchObject({ x: 5, z: 6, label: 'Wren', source: 'friend' });
  });

  it('shows the shuttle, the weather, and the settings', () => {
    show('shuttle');
    click('Show me the stop');
    expect(store().waypoint?.label).toBe('Shuttle to the Marietta Campus');
    cleanup();
    show('weather');
    expect(screen.getByTestId('phone-screen')).toHaveTextContent('It is spring on campus.');
    cleanup();
    show('settings');
    click(/^Voice/);
    expect(store()).toMatchObject({ panel: 'settings', settingsTab: 'voice' });
  });
});

describe('calendar', () => {
  it('shows another day, keeps a note, and forgets it again', () => {
    show('calendar');
    expect(screen.getByRole('button', { name: 'Today, Tuesday' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.queryByText('Career Fair')).toBeNull();
    click('Wednesday');
    click('Go to Career Fair');
    expect(store().waypoint?.label).toBe('Career Fair');
    cleanup();
    show('calendar');
    click('Wednesday');
    fireEvent.change(screen.getByLabelText('Something to remember'), {
      target: { value: 'Return the book' },
    });
    fireEvent.change(screen.getByLabelText('Hour'), { target: { value: '9' } });
    click('Add');
    expect(readNotes()).toMatchObject([{ title: 'Return the book', at: 2 * DAY_MS + 9 * HOUR_MS }]);
    click('Remove Return the book');
    expect(readNotes()).toEqual([]);
  });

  it('signs up for classes and clubs', () => {
    set({
      progress: {
        ...emptyProgress(),
        stats: { [courseKey(COURSES[1].id)]: 1, [courseKey(COURSES[2].id)]: 3 },
      },
    });
    show('calendar');
    fireEvent.click(screen.getByRole('tab', { name: 'Classes' }));
    expect(screen.getByText('Finished')).toBeInTheDocument();
    click(`Sign up for ${COURSES[0].name}`);
    click(`Drop ${COURSES[1].name}`);
    fireEvent.click(screen.getByRole('tab', { name: 'Clubs' }));
    click('Join Film Club');
    expect(sent).toEqual([
      { t: 'join', what: 'class', id: COURSES[0].id, on: true },
      { t: 'join', what: 'class', id: COURSES[1].id, on: false },
      { t: 'join', what: 'club', id: 'film-club', on: true },
    ]);
  });
});

describe('gatherings on the phone', () => {
  const meet = () => {
    show('calendar');
    fireEvent.click(screen.getByRole('tab', { name: /^Meet/ }));
  };
  it('starts one, ends it, and leads to those of others', () => {
    meet();
    fireEvent.change(screen.getByLabelText('What for'), { target: { value: 'picnic' } });
    click('Start here');
    expect(sent).toEqual([{ t: 'gather', kind: 'picnic', audience: 'everyone' }]);
    const at = { zone: 'kennesaw' as const, x: 60, y: 0, z: 10, until: now + 300_000 };
    act(() =>
      set({
        gatherings: [
          { host: 'me', name: 'Robin', kind: 'picnic', audience: 'everyone', here: 1, ...at },
          { host: 'w', name: 'Wren', kind: 'study', audience: 'everyone', here: 3, ...at },
        ],
      }),
    );
    expect(screen.getByTestId('phone-screen')).toHaveTextContent('Picnic with 1 person here');
    click('End it');
    expect(sent.at(-1)).toMatchObject({ t: 'gather', kind: null });
    click("Go to Wren's study group");
    expect(store().waypoint).toMatchObject({ x: 60, z: 10, label: 'Study group with Wren' });
  });
});

describe('reminders', () => {
  it('come half a campus hour ahead, for what the player signed up to', () => {
    const [course] = COURSES;
    const start = course.start * HOUR_MS;
    const stats = { [courseKey(course.id)]: 0 };
    const titles = (at: number, mine: Record<string, number> = stats) =>
      dueReminders(at, [], mine).map(({ title }) => title);
    expect(titles(start - 0.6 * HOUR_MS)).toEqual([]);
    expect(titles(start - 0.4 * HOUR_MS)).toEqual([`${course.name} starts soon`]);
    expect(titles(start - 0.4 * HOUR_MS, { [courseKey(course.id)]: 3 })).toEqual([]);
    const ramble = EVENTS.find(({ club }) => club === 'trail-club')!;
    // A week later, in the summer term. The first Saturday of the year is exam time.
    const before = (ramble.days![0] + 7) * DAY_MS + (ramble.start - 0.2) * HOUR_MS;
    expect(titles(before, {})).toEqual([]);
    expect(titles(before, { [clubKey('trail-club')]: 1 })).toHaveLength(1);
  });

  it('are said once, and old notes make room', () => {
    vi.useFakeTimers();
    const Reminding = () => {
      useReminders();
      return null;
    };
    set({
      notes: [
        { id: 'a', title: 'Water the plants', at: momentOf(now, 0, 12.3) },
        { id: 'b', title: 'Long ago', at: now - 2 * DAY_MS },
      ],
    });
    render(<Reminding />);
    act(() => void vi.advanceTimersByTime(6000));
    expect(store().toasts.filter(({ title }) => title === 'Water the plants')).toHaveLength(1);
    expect(store().notes.map(({ id }) => id)).toEqual(['a']);
  });

  it('survive a damaged or missing store', () => {
    localStorage.setItem('owlworld.planner.v1', '[{"id":4}]');
    expect(readNotes()).toEqual([]);
    localStorage.setItem('owlworld.planner.v1', '{');
    expect(readNotes()).toEqual([]);
    writeNotes(
      Array.from({ length: NOTE_LIMIT + 1 }, (_, i) => ({ id: `${i}`, title: 'x', at: 0 })),
    );
    expect(readNotes()).toEqual([]);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(() => writeNotes([])).not.toThrow();
  });
});

describe('camera', () => {
  it('keeps pictures on the phone, shows one, and deletes it', async () => {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await keepPicture(new Blob(['x']), 'Campus Green');
    show('camera');
    fireEvent.click(await screen.findByRole('button', { name: 'Picture from Campus Green' }));
    expect(screen.getByRole('img', { name: 'Taken at Campus Green' })).toBeInTheDocument();
    click('Download');
    click('Delete');
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Delete this picture?' })).getByRole('button', {
        name: 'Yes',
      }),
    );
    expect(await screen.findByText('Pictures you take show up here.')).toBeInTheDocument();
    click('Selfie');
    expect(store()).toMatchObject({ panel: null, photo: { selfie: true, drift: false } });
  });

  it('lets the oldest picture go once the gallery is full', async () => {
    for (const { id } of await listPictures()) await removePicture(id);
    let at = 1;
    vi.spyOn(Date, 'now').mockImplementation(() => at);
    for (; at <= GALLERY_LIMIT + 2; at += 1) await keepPicture(new Blob(['x']), `${at}`);
    const places = (await listPictures()).map(({ place }) => place);
    expect(places).toHaveLength(GALLERY_LIMIT);
    expect([places[0], places.at(-1)]).toEqual([`${GALLERY_LIMIT + 2}`, '3']);
  });

  it('counts down to a group picture that everyone close by hears about', async () => {
    const photograph = vi.fn(async () => new Blob(['x']));
    vi.spyOn(Viewport, 'getViewport').mockReturnValue({ photograph } as unknown as ReturnType<
      typeof Viewport.getViewport
    >);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    set({ panel: null, photo: { drift: true, fov: 60 } });
    render(<PhotoMode />);
    fireEvent.click(screen.getByRole('tab', { name: 'Camera' }));
    fireEvent.click(screen.getByLabelText(/Turn the camera on yourself/));
    expect(store().photo).toMatchObject({ selfie: true, drift: false });
    click('Group picture');
    expect(sent).toEqual([{ t: 'photo-call' }]);
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(photograph).not.toHaveBeenCalled();
    await waitFor(() => expect(photograph).toHaveBeenCalledTimes(1), { timeout: 5000 });
  });

  it('shows other light and weather, remembers views, and saves in 4K', async () => {
    const photograph = vi.fn(async () => new Blob(['x']));
    const mark = vi.fn(() => ({ at: [1, 2, 3], yaw: 0, pitch: 0 }));
    vi.spyOn(Viewport, 'getViewport').mockReturnValue({
      photograph,
      mark,
    } as unknown as ReturnType<typeof Viewport.getViewport>);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    set({ panel: null, photo: { drift: false, fov: 60 } });
    render(<PhotoMode />);
    const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));
    fireEvent.change(screen.getByLabelText('Picture size'), { target: { value: '4k' } });
    tab('Light');
    fireEvent.change(screen.getByLabelText('Time of day'), { target: { value: '19.5' } });
    fireEvent.change(screen.getByLabelText('Weather'), { target: { value: 'storm' } });
    expect(store().photo).toMatchObject({ hour: 19.5, weather: 'storm' });
    fireEvent.change(screen.getByLabelText('Weather'), { target: { value: 'now' } });
    expect(store().photo?.weather).toBeUndefined();
    click('Back to now');
    expect(store().photo?.hour).toBeUndefined();
    tab('Camera');
    for (let i = 0; i < 6; i += 1) click('Add this view');
    expect(store().photo).toMatchObject({ shot: 'marks' });
    expect(screen.getByRole('button', { name: 'Add this view' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Tilt'), { target: { value: '-10' } });
    fireEvent.click(screen.getByLabelText('Lines in thirds'));
    fireEvent.click(screen.getByLabelText('Moving camera'));
    fireEvent.change(screen.getByLabelText('Movement'), { target: { value: 'rise' } });
    expect(store().photo).toMatchObject({ tilt: -10, grid: true, drift: true, shot: 'rise' });
    click('Take picture');
    await waitFor(() => expect(photograph).toHaveBeenCalledWith(3840));
  });
});
