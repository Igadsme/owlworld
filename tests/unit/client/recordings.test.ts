import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getCampus } from '../../../shared/world/campus';
import { DAY_MS } from '../../../shared/env/clock';
import { AudioEngine } from '../../../src/game/audio/AudioEngine';
import type { ClipIndex } from '../../../src/game/audio/recordings';
import { LIBRARY } from '../../support/places';
import { FakeAudioContext } from './support';

const FOLDER = 'public/assets/sounds';
const INDEX = JSON.parse(fs.readFileSync(`${FOLDER}/clips.json`, 'utf8')) as ClipIndex;
const PLAZA = getCampus('kennesaw').anchors.plaza;
const here = { zone: 'kennesaw' as const, x: PLAZA.x, y: 0, z: PLAZA.z };
const scene = { ...here, now: DAY_MS / 2, crowd: 0 };

const serve = (broken = false) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => ({
      ok: !broken || url.endsWith('.json'),
      status: broken ? 404 : 200,
      json: async () => INDEX,
      arrayBuffer: async () => new ArrayBuffer(8),
    })),
  );
const settled = () => new Promise((done) => setTimeout(done, 5));

beforeEach(() => vi.stubGlobal('AudioContext', FakeAudioContext));
afterEach(() => vi.unstubAllGlobals());

describe('recorded sounds', () => {
  it('has takes that follow one another inside the file', () => {
    let end = 0;
    for (const takes of Object.values(INDEX.clips)) {
      expect(takes.length).toBeGreaterThan(2);
      for (const [start, length] of takes) {
        expect(start).toBeGreaterThan(end);
        expect(length).toBeGreaterThan(0.05);
        end = start + length;
      }
    }
    // 80 kilobits a second tell how long the file is.
    const seconds = (fs.statSync(`${FOLDER}/clips.mp3`).size * 8) / 80_000;
    expect(end).toBeLessThan(seconds);
    for (const [name, length] of Object.entries(INDEX.loops))
      expect((fs.statSync(`${FOLDER}/${name}.mp3`).size * 8) / 80_000).toBeGreaterThan(
        length + 0.25,
      );
  });

  it('take over from the made ones, and never repeat a take at once', async () => {
    serve();
    const engine = new AudioEngine();
    engine.unlock();
    await settled();
    const audio = FakeAudioContext.last;
    expect(audio.nodes.filter((node) => node.loopStart !== undefined)).toHaveLength(3);
    engine.update(scene, 0);
    // Real birds sing, so nobody whistles.
    let before = audio.nodes.length;
    engine.update(scene, 5);
    expect(audio.nodes.slice(before).filter((node) => node.kind === 'oscillator')).toHaveLength(0);

    before = audio.nodes.length;
    for (let i = 0; i < 12; i += 1) engine.play({ type: 'step', run: false }, here);
    const steps = audio.nodes.slice(before).filter((node) => node.kind === 'noise');
    expect(audio.nodes.slice(before).filter((node) => node.kind === 'oscillator')).toHaveLength(0);
    const starts = steps.map((node) => (node.start as ReturnType<typeof vi.fn>).mock.calls[0][1]);
    for (let i = 1; i < starts.length; i += 1) expect(starts[i]).not.toBe(starts[i - 1]);

    before = audio.nodes.length;
    engine.play({ type: 'door' }, here);
    expect(audio.started(before)).toBe(2);
    before = audio.nodes.length;
    engine.play({ type: 'step', run: true }, { ...here, zone: LIBRARY });
    expect(audio.started(before)).toBeGreaterThan(0);
    for (const node of audio.nodes) (node.onended as (() => void) | undefined)?.();
    engine.dispose();
  });

  it('are done without when they cannot be fetched', async () => {
    serve(true);
    const engine = new AudioEngine();
    engine.unlock();
    await settled();
    const audio = FakeAudioContext.last;
    const before = audio.nodes.length;
    engine.play({ type: 'step', run: false }, here);
    engine.play({ type: 'door' }, here);
    expect(audio.nodes.slice(before).filter((node) => node.kind === 'oscillator')).toHaveLength(3);
    engine.dispose();
  });

  it('stay away once the page has closed the sound', async () => {
    serve();
    const engine = new AudioEngine();
    engine.unlock();
    engine.dispose();
    await settled();
    expect(FakeAudioContext.last.nodes.filter((node) => node.loopStart !== undefined)).toEqual([]);
  });
});
