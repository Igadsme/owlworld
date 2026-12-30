import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getCampus } from '../../../shared/world/campus';
import { DAY_MS } from '../../../shared/env/clock';
import { ambienceMix, AudioEngine, surfaceAt } from '../../../src/game/audio/AudioEngine';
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
  it('gets louder toward the fountain and in a crowd', () => {
    const near = ambienceMix(scene(12, { x: FOUNTAIN.x, z: FOUNTAIN.z + 5 }));
    const far = ambienceMix(scene(12, { x: FOUNTAIN.x, z: FOUNTAIN.z + 60 }));
    expect(near.water).toBeGreaterThan(0.2);
    expect(far.water).toBe(0);
    expect(ambienceMix(scene(12, { crowd: 10 })).murmur).toBeGreaterThan(near.murmur);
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
      { type: 'pickup' },
      { type: 'quest' },
      { type: 'achievement' },
      { type: 'goal' },
      { type: 'chat' },
      { type: 'ui' },
      { type: 'warning' },
      { type: 'emote', emote: 'clap' },
      { type: 'emote', emote: 'wave' },
    ];
    for (const sound of sounds) {
      const before = audio.nodes.length;
      engine.play(sound, { zone: 'kennesaw', x: PLAZA.x, y: 0, z: PLAZA.z });
      expect(audio.started(before), sound.type).toBeGreaterThan(0);
    }
    for (const node of audio.nodes) (node.onended as (() => void) | undefined)?.();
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
