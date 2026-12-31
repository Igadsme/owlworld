import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getCampus } from '../../../shared/world/campus';
import { getInterior, INTERIOR_IDS } from '../../../shared/world/interiors';
import {
  DAY_MS,
  seasonAt,
  SOUND_SPEED,
  strikeAt,
  WEATHER_SLOT_MS,
  weatherAt,
  weatherKindAt,
} from '../../../shared/env/clock';
import {
  airflow,
  ambienceMix,
  AudioEngine,
  roomSound,
  streetDistance,
  surfaceAt,
} from '../../../src/game/audio/AudioEngine';
import { around, OPEN_AIR, pathOf, spaceAt } from '../../../src/game/audio/acoustics';
import { engineTone } from '../../../src/game/audio/engines';
import type { GameSound } from '../../../src/game/client/GameClient';
import { LIBRARY } from '../../support/places';
import { FakeAudioContext } from './support';

const FOUNTAIN = getCampus('kennesaw').landmarks.find((mark) => mark.kind === 'fountain')!;
const PLAZA = getCampus('kennesaw').anchors.plaza;
const at = (hour: number) => (hour / 24) * DAY_MS;
const scene = (hour: number, patch = {}) => ({
  zone: 'kennesaw' as const,
  x: PLAZA.x,
  y: 0,
  z: PLAZA.z,
  now: at(hour),
  crowd: 0,
  ...patch,
});

describe('ambience', () => {
  it('has birds by day, crickets by night, and neither indoors', () => {
    expect(ambienceMix(scene(12)).birds).toBeGreaterThan(0.3);
    expect(ambienceMix(scene(12)).crickets).toBeLessThan(0.05);
    expect(ambienceMix(scene(0.5)).birds).toBeLessThan(0.05);
    expect(ambienceMix(scene(0.5)).crickets).toBeGreaterThan(0.05);
    const library = ambienceMix(scene(12, { zone: LIBRARY }));
    expect(library.birds + library.water + library.music).toBe(0);
    expect(library.room).toBeGreaterThan(0);
  });
  it('has air from the ceiling indoors, more in a laboratory than among books', () => {
    expect(ambienceMix(scene(12)).air).toBe(0);
    const inRoom = (kind: string): number => {
      for (const zone of INTERIOR_IDS) {
        const { rooms, floorHeight } = getInterior(zone);
        const room = rooms.find((each) => each.kind === kind);
        if (room)
          return airflow({
            zone,
            x: room.center[0],
            y: room.floor * floorHeight,
            z: room.center[1],
          });
      }
      return 0;
    };
    expect(inRoom('stacks')).toBeGreaterThan(0);
    expect(inRoom('science-lab')).toBeGreaterThan(inRoom('stacks') * 2);
  });
  it('rustles with dry leaves in autumn and hardly at all in winter', () => {
    const found = (season: string): number => {
      for (let day = 0; day < 40; day += 1)
        if (seasonAt(day * DAY_MS) === season && weatherAt(day * DAY_MS).kind === 'clear')
          return ambienceMix(scene(0, { now: day * DAY_MS })).leaves;
      return -1;
    };
    expect(found('winter')).toBeGreaterThan(-1);
    expect(found('autumn')).toBeGreaterThan(found('winter') * 3);
  });
  it('gets louder toward the fountain and in a crowd', () => {
    const near = ambienceMix(scene(12, { x: FOUNTAIN.x, z: FOUNTAIN.z + 5 }));
    const far = ambienceMix(scene(12, { x: FOUNTAIN.x, z: FOUNTAIN.z + 60 }));
    expect(near.water).toBeGreaterThan(0.2);
    expect(far.water).toBe(0);
    expect(ambienceMix(scene(12, { crowd: 10 })).murmur).toBeGreaterThan(near.murmur);
  });
  it('hears the street close by, less at night, and the shuttle at its stop', () => {
    const { roads, anchors } = getCampus('kennesaw');
    const [x, z] = roads.find((way) => way.name)!.points[0];
    expect(streetDistance('kennesaw', x, z)).toBeLessThan(10);
    const street = ambienceMix(scene(12, { x, z }));
    expect(street.traffic).toBeGreaterThan(ambienceMix(scene(12)).traffic);
    expect(street.traffic).toBeGreaterThan(ambienceMix(scene(1, { x, z })).traffic);
    const { shuttle } = anchors;
    expect(ambienceMix(scene(12, { x: shuttle.x, z: shuttle.z })).shuttle).toBeGreaterThan(0.2);
    expect(ambienceMix(scene(12, { zone: LIBRARY })).traffic).toBe(0);
  });
  it('hears what people do in each kind of room, and nothing in an empty one', () => {
    const { rooms, floorHeight } = getInterior(LIBRARY);
    const room = rooms.find((each) => each.kind === 'reading')!;
    const spot = {
      zone: LIBRARY,
      x: room.center[0],
      y: room.floor * floorHeight,
      z: room.center[1],
    };
    expect(roomSound(scene(12, { ...spot, crowd: 3 }))).toBe('pages');
    expect(roomSound(scene(12, spot))).toBeNull();
    expect(roomSound(scene(12, { crowd: 3 }))).toBeNull();
  });
  it('knows what is underfoot', () => {
    const { roads, areas } = getCampus('kennesaw');
    const outside = (x: number, z: number) => surfaceAt({ zone: 'kennesaw', x, y: 0, z });
    expect(outside(PLAZA.x, PLAZA.z)).toBe('stone');
    const road = roads.find((way) => way.width > 6)!;
    expect(outside(road.points[1][0], road.points[1][1])).toBe('asphalt');
    const lawns = areas
      .filter((area) => area.kind === 'lawn')
      .map((area) => outside(area.center[0], area.center[1]));
    expect(lawns).toContain('grass');
    const inside = (y: number) => surfaceAt({ zone: LIBRARY, x: 0, y, z: -2 });
    expect(['carpet', 'wood', 'tile', 'rubber', 'stone']).toContain(inside(0));
    expect(['carpet', 'wood', 'tile', 'rubber', 'stone']).toContain(inside(4));
  });
});

describe('acoustics', () => {
  const spaces = INTERIOR_IDS.flatMap((zone) => {
    const { rooms, floorHeight } = getInterior(zone);
    return rooms.map((room) => ({
      room,
      ...spaceAt(zone, room.center[0], room.floor * floorHeight, room.center[1]),
    }));
  });
  const average = (kind: string): number => {
    const all = spaces.filter(({ room }) => room.kind === kind).map(({ seconds }) => seconds);
    return all.reduce((sum, seconds) => sum + seconds, 0) / all.length;
  };

  it('hears the size and finish of a room', () => {
    expect(spaceAt('kennesaw', 0, 0, 0)).toEqual(OPEN_AIR);
    for (const { seconds, wet, room } of spaces) {
      expect(seconds, room.name).toBeGreaterThanOrEqual(0.25);
      expect(seconds, room.name).toBeLessThanOrEqual(3);
      expect(wet).toBeGreaterThan(0);
    }
    // A sports hall rings, books swallow everything.
    expect(average('court')).toBeGreaterThan(1.5);
    expect(average('stacks')).toBeLessThan(0.6);
    expect(average('classroom')).toBeLessThan(average('court') / 2);
  });

  it('puts sounds where the listener hears them', () => {
    const close = (a: readonly number[], b: number[]) =>
      a.forEach((value, i) => expect(value).toBeCloseTo(b[i]));
    close(around(5, 0, 0, 0), [5, 0, 0]);
    close(around(-5, 1, 0, 0), [-5, 1, 0]);
    close(around(0, 0, -5, 0), [0, 0, -5]);
    close(around(5, 0, 0, Math.PI), [-5, 0, 0]);
    close(around(-5, 0, 0, Math.PI / 2), [0, 0, -5]);
    close(around(0.1, 0, 0, 0), [0, 0, -1]);
  });

  it('muffles what is far away or behind a wall', () => {
    expect(pathOf(1, false).cutoff).toBeGreaterThan(15_000);
    expect(pathOf(60, false).cutoff).toBeLessThan(pathOf(10, false).cutoff);
    expect(pathOf(5, true)).toEqual({ gain: 0.5, cutoff: 750 });
  });

  it('gives every vehicle its own engine', () => {
    const tone = (kind: Parameters<typeof engineTone>[0], speed: number, pull = 0) =>
      engineTone(kind, speed, pull);
    expect(tone('sedan', 0).engine).toBeGreaterThan(0);
    expect(tone('sedan', 4).pitch).toBeGreaterThan(tone('sedan', 0).pitch + 20);
    // Changing up lets the pitch drop.
    expect(tone('sedan', 5.2).pitch).toBeLessThan(tone('sedan', 4.9).pitch);
    expect(tone('sedan', 8, 3).engine).toBeGreaterThan(tone('sedan', 8).engine);
    expect(tone('shuttle', 0).pitch).toBeLessThan(tone('suv', 0).pitch);
    expect(tone('scooter', 0).engine).toBe(0);
    expect(tone('cart', 5).pitch).toBeGreaterThan(300);
    expect(tone('bike', 5)).toMatchObject({ engine: 0 });
    expect(tone('bike', 5).road).toBeGreaterThan(0);
  });
});

describe('AudioEngine', () => {
  beforeEach(() => vi.stubGlobal('AudioContext', FakeAudioContext));
  afterEach(() => vi.unstubAllGlobals());

  it('stays silent until unlocked, and survives a browser without audio', () => {
    const engine = new AudioEngine();
    engine.play({ type: 'ui' }, { zone: 'kennesaw', x: 0, y: 0, z: 0 });
    engine.update(null, 1);
    expect(engine.running).toBe(false);
    vi.stubGlobal('AudioContext', undefined);
    engine.unlock();
    expect(engine.running).toBe(false);
    vi.stubGlobal(
      'AudioContext',
      class {
        constructor() {
          throw new Error('too many contexts');
        }
      },
    );
    engine.unlock();
    expect(engine.running).toBe(false);
  });

  it('makes a sound for every game event', () => {
    const engine = new AudioEngine();
    engine.unlock();
    engine.unlock();
    const audio = FakeAudioContext.last;
    const sounds: GameSound[] = [
      { type: 'step', run: false },
      { type: 'step', run: true },
      { type: 'jump' },
      { type: 'land' },
      { type: 'door' },
      { type: 'shuttle' },
      { type: 'pickup' },
      { type: 'quest' },
      { type: 'achievement' },
      { type: 'goal' },
      { type: 'chat' },
      { type: 'ui' },
      { type: 'warning' },
      { type: 'bounce', kind: 'basketball', distance: 2 },
      { type: 'bounce', kind: 'beach', distance: 9 },
      { type: 'horn', kind: 'cart', distance: 3, at: [3, 0, 0] },
      { type: 'horn', kind: 'shuttle', distance: 30, at: [30, 0, 0] },
      { type: 'horn', kind: 'bike', distance: 0, at: [0, 0, 0] },
      { type: 'emote', emote: 'clap' },
      { type: 'emote', emote: 'wave' },
      { type: 'gesture', kind: 'high-five' },
      { type: 'gesture', kind: 'fist-bump' },
      { type: 'gesture', kind: 'hug' },
    ];
    for (const sound of sounds) {
      const before = audio.nodes.length;
      engine.play(sound, { zone: 'kennesaw', x: PLAZA.x, y: 0, z: PLAZA.z });
      expect(audio.started(before), sound.type).toBeGreaterThan(0);
    }
    for (const node of audio.nodes) (node.onended as (() => void) | undefined)?.();
  });

  it('lets thunder follow its lightning, once, and never outside a storm', () => {
    const engine = new AudioEngine();
    engine.unlock();
    const audio = FakeAudioContext.last;
    const segment = Array.from({ length: 4000 }, (_, i) => i).find(
      (i) => weatherKindAt(i) === 'storm',
    )!;
    const from = segment * 8 * 60_000 + 120_000;
    const strike = Array.from({ length: 60 }, (_, i) => strikeAt(from + i * 1000, true)).find(
      (found) => found && found.at > from,
    )!;
    const arrives = strike.at + (strike.distance / SOUND_SPEED) * 1000;
    const low = (since: number): number =>
      audio.nodes.slice(since).filter((node) => node.kind === 'filter' && node.type === 'lowpass')
        .length;
    engine.update({ ...scene(12), now: strike.at + 1 }, 0);
    let before = audio.nodes.length;
    engine.update({ ...scene(12), now: arrives - 500 }, 0);
    expect(low(before)).toBe(5);
    before = audio.nodes.length;
    engine.update({ ...scene(12), now: arrives - 400 }, 0);
    expect(low(before)).toBe(0);
  });

  it('is busy in every kind of room that has a sound', () => {
    const engine = new AudioEngine();
    engine.unlock();
    const audio = FakeAudioContext.last;
    const heard = new Set<string>();
    engine.update(scene(12.2), 0);
    for (const zone of INTERIOR_IDS) {
      const { rooms, floorHeight } = getInterior(zone);
      for (const room of rooms) {
        const [x, z] = room.center;
        const spot = { zone, x, z, y: room.floor * floorHeight, crowd: 4, now: at(12.2) };
        const kind = roomSound(spot);
        if (!kind || heard.has(kind)) continue;
        heard.add(kind);
        const before = audio.nodes.length;
        engine.update(spot, 11);
        expect(audio.started(before), kind).toBeGreaterThan(0);
      }
    }
    expect([...heard].sort()).toEqual([
      'ball',
      'chalk',
      'keys',
      'machine',
      'pages',
      'plates',
      'weights',
    ]);
    engine.dispose();
  });

  it('sends a car past now and then beside a street', () => {
    const engine = new AudioEngine();
    engine.unlock();
    const audio = FakeAudioContext.last;
    const [x, z] = getCampus('kennesaw').roads.find((way) => way.name)!.points[0];
    engine.update(scene(12.2, { x, z }), 0);
    const passes = (dt: number): number => {
      const before = audio.nodes.length;
      engine.update(scene(12.2, { x, z }), dt);
      return audio.nodes.slice(before).filter((node) => node.loop === true).length;
    };
    expect(passes(0.01)).toBe(0);
    expect(passes(30)).toBe(1);
    engine.dispose();
  });

  it('starts engines of passing vehicles, bends their pitch, and lets them go', () => {
    const engine = new AudioEngine();
    engine.unlock();
    const audio = FakeAudioContext.last;
    const car = (x: number, speed = 10) => ({
      index: 1,
      kind: 'sedan' as const,
      x: PLAZA.x + x,
      y: 0,
      z: PLAZA.z,
      speed,
    });
    const pitch = (): number => {
      const [motor] = audio.nodes.filter((node) => node.type === 'sawtooth');
      return (motor.frequency as { value: number }).value;
    };
    const drive = (x: number, speed = 10, extra = {}) =>
      engine.update(scene(12.2, { yaw: 0, vehicles: [car(x, speed)], ...extra }), 0.1);
    drive(30, 0);
    expect(audio.nodes.filter((node) => node.type === 'sawtooth')).toHaveLength(0);
    drive(30);
    drive(29);
    const coming = pitch();
    drive(30);
    expect(pitch()).toBeLessThan(coming);
    // A building in between takes the high notes.
    const muffle = (): number[] =>
      audio.nodes
        .filter((node) => node.outputs.some((to) => (to as { kind: string }).kind === 'spot'))
        .map((node) => (node.frequency as { value: number }).value);
    expect(Math.min(...muffle())).toBeGreaterThan(5000);
    for (let i = 0; i < 5; i += 1) drive(30, 10, { clear: () => 0.4 });
    expect(Math.min(...muffle())).toBe(750);
    const spots = audio.nodes.filter((node) => node.kind === 'spot').length;
    drive(200);
    drive(30);
    expect(audio.nodes.filter((node) => node.kind === 'spot').length).toBe(spots + 1);
    engine.update(scene(12.2, { vehicles: [{ ...car(5), index: 2, kind: 'bike' as const }] }), 0.1);
    engine.dispose();
  });

  it('hears other people walk by, and changes echo with the room', () => {
    const engine = new AudioEngine();
    engine.unlock();
    const audio = FakeAudioContext.last;
    const walker = (away: number, speed = 1.5) => ({
      id: 'ada',
      x: PLAZA.x + away,
      y: 0,
      z: PLAZA.z,
      speed,
    });
    const steps = (away: number, speed?: number): number => {
      const before = audio.nodes.length;
      for (let i = 0; i < 40; i += 1)
        engine.update(scene(12.2, { walkers: [walker(away, speed)] }), 0.05);
      return audio.nodes.slice(before).filter((node) => node.kind === 'spot').length;
    };
    expect(steps(4)).toBeGreaterThanOrEqual(3);
    expect(steps(4)).toBeLessThanOrEqual(5);
    expect(steps(4, 0)).toBe(0);
    expect(steps(40)).toBe(0);
    for (const node of audio.nodes) (node.onended as (() => void) | undefined)?.();

    const echoes = () => audio.nodes.filter((node) => node.kind === 'convolver').length;
    expect(echoes()).toBe(0);
    engine.update(scene(12.2, { zone: LIBRARY, x: 0, z: -3 }), 1);
    expect(echoes()).toBe(1);
    engine.update(scene(12.2, { zone: LIBRARY, x: 0, z: -3 }), 1);
    expect(echoes()).toBe(1);
    engine.dispose();
  });

  it('overhears people talking close by, from where they stand', () => {
    const engine = new AudioEngine();
    engine.unlock();
    const audio = FakeAudioContext.last;
    const phrases = (away: number): number => {
      const before = audio.nodes.length;
      const talkers = [{ id: 'bo', seed: 4, x: PLAZA.x + away, y: 1.5, z: PLAZA.z }];
      for (let i = 0; i < 400; i += 1) engine.update(scene(12.2, { talkers }), 0.05);
      return audio.nodes.slice(before).filter((node) => node.kind === 'spot').length;
    };
    const near = phrases(5);
    expect(near).toBeGreaterThanOrEqual(2);
    expect(near).toBeLessThanOrEqual(12);
    expect(phrases(40)).toBe(0);
    for (const node of audio.nodes) (node.onended as (() => void) | undefined)?.();
    engine.dispose();
  });

  it('crunches in snow and splashes in the rain', () => {
    const engine = new AudioEngine();
    engine.unlock();
    const audio = FakeAudioContext.last;
    const parts = (kind: 'clear' | 'rain' | 'snow'): number => {
      const slot = Array.from({ length: 9000 }, (_, i) => i).find((i) => {
        const mid = i * WEATHER_SLOT_MS + WEATHER_SLOT_MS * 0.8;
        const { wetness, cover } = weatherAt(mid);
        return kind === 'clear'
          ? wetness + cover < 0.05
          : kind === 'rain'
            ? wetness > 0.6 && cover < 0.05
            : cover > 0.6;
      })!;
      engine.update(scene(0, { now: slot * WEATHER_SLOT_MS + WEATHER_SLOT_MS * 0.8 }), 1);
      const before = audio.nodes.length;
      engine.play({ type: 'step', run: false }, { zone: 'kennesaw', x: PLAZA.x, y: 0, z: PLAZA.z });
      return audio.started(before);
    };
    const dry = parts('clear');
    expect(parts('rain')).toBe(dry + 1);
    expect(parts('snow')).toBeGreaterThan(dry + 1);
    engine.dispose();
  });

  it('schedules birdsong, crickets, music, and the bell on the hour', () => {
    const engine = new AudioEngine();
    engine.unlock();
    const audio = FakeAudioContext.last;
    const heard = (now: number, extra = {}): number => {
      const before = audio.nodes.length;
      engine.update(scene(0, { now, ...extra }), 10);
      return audio.started(before);
    };
    expect(heard(at(12.2))).toBeGreaterThan(0);
    expect(heard(at(0.4))).toBeGreaterThan(0);
    const quiet = heard(at(3.5), { zone: LIBRARY });
    expect(quiet).toBeGreaterThan(0); // the hour changed, so the bell rings
    expect(heard(at(3.6), { zone: LIBRARY })).toBe(0);
    engine.update(null, 0.1);
    engine.setLevels({ master: 0, ambience: 0, effects: 0 });
    audio.state = 'suspended';
    engine.unlock();
    expect(audio.resume).toHaveBeenCalled();
    engine.dispose();
    expect(audio.state).toBe('closed');
    engine.unlock();
    expect(engine.running).toBe(false);
  });
});
