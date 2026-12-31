import { HIT } from '../character/poses';
import { clamp, lerp } from '../../../shared/core/math';
import {
  daylight,
  seasonAt,
  type Season,
  SOUND_SPEED,
  strikeAt,
  sunHour,
  weatherAt,
  worldTime,
} from '../../../shared/env/clock';
import { activeEvents } from '../../../shared/env/events';
import { floorAt } from '../../../shared/nav/route';
import { campusOf, getCampus, isOutdoors, onPath, onRoad } from '../../../shared/world/campus';
import { getInterior } from '../../../shared/world/interiors';
import { segmentDistance } from '../../../shared/world/polygon';
import type { RoomKind } from '../../../shared/world/interiors/types';
import type { CampusId, ZoneId } from '../../../shared/world/types';
import type { GameSound } from '../client/GameClient';
import { roomAt } from '../world/interior';
import { pathOf, Reverb, spaceAt, Spot } from './acoustics';
import { Engines, type Rolling } from './engines';
import { Recordings, type Clip, type Loop } from './recordings';

export interface AudioLevels {
  master: number;
  ambience: number;
  effects: number;
}

export interface AudioScene {
  zone: ZoneId;
  x: number;
  y: number;
  z: number;
  now: number;
  /** People nearby, for the background murmur. */
  crowd: number;
  /** The way the listener looks. */
  yaw?: number;
  /** Share of the way to a point that is free of walls, 0 to 1. */
  clear?: (x: number, y: number, z: number) => number;
  vehicles?: readonly Rolling[];
  walkers?: readonly Walker[];
  talkers?: readonly Talker[];
}

/** Somebody else on foot close by. */
export interface Walker {
  id: string;
  x: number;
  y: number;
  z: number;
  speed: number;
}

/** Somebody in conversation close by. */
export interface Talker {
  id: string;
  /** Decides how the voice sounds. */
  seed: number;
  x: number;
  y: number;
  z: number;
}

/** Conversations carry about this far before they are only part of the murmur. */
export const TALK_HEARD = 22;

/** Footsteps carry about this far. */
export const STEPS_HEARD = 15;

export type StepSurface = 'stone' | 'grass' | 'asphalt' | 'wood' | 'tile' | 'carpet' | 'rubber';

export function surfaceAt({
  zone,
  x,
  y,
  z,
}: Pick<AudioScene, 'zone' | 'x' | 'y' | 'z'>): StepSurface {
  if (!isOutdoors(zone)) {
    const finish = roomAt(getInterior(zone), floorAt(zone, y), x, z)?.finish ?? 'concrete';
    if (finish === 'court') return 'wood';
    return finish === 'concrete' ? 'stone' : finish;
  }
  if (onPath(zone, x, z)) return 'stone';
  return onRoad(zone, x, z) ? 'asphalt' : 'grass';
}

/** Metres from the middle of the nearest street, looked up once for each ten-metre square. */
const streets = new Map<string, number>();
export function streetDistance(id: CampusId, x: number, z: number): number {
  const [cx, cz] = [Math.round(x / 10) * 10, Math.round(z / 10) * 10];
  const key = `${id}:${cx},${cz}`;
  const known = streets.get(key);
  if (known !== undefined) return known;
  let nearest = Infinity;
  for (const { name, points } of getCampus(id).roads) {
    if (!name) continue; // Lanes inside car parks are quiet.
    for (let i = 1; i < points.length; i += 1) {
      const [a, b] = [points[i - 1], points[i]];
      nearest = Math.min(nearest, segmentDistance(cx, cz, a[0], a[1], b[0], b[1]));
    }
  }
  streets.set(key, nearest);
  return nearest;
}

export type RoomSound = 'plates' | 'keys' | 'pages' | 'ball' | 'weights' | 'chalk' | 'machine';

const ROOM_SOUNDS: Partial<Record<RoomKind, RoomSound>> = {
  servery: 'plates',
  dining: 'plates',
  cafe: 'plates',
  kitchen: 'plates',
  'computer-lab': 'keys',
  office: 'keys',
  reception: 'keys',
  reading: 'pages',
  stacks: 'pages',
  'study-room': 'pages',
  bookstore: 'pages',
  classroom: 'chalk',
  lecture: 'chalk',
  court: 'ball',
  arena: 'ball',
  games: 'ball',
  fitness: 'weights',
  'science-lab': 'machine',
  workshop: 'machine',
  laundry: 'machine',
};

/** How loud the air comes out of the ceiling. Labs and kitchens pull the most, reading rooms least. */
const AIR: Partial<Record<RoomKind, number>> = {
  'science-lab': 0.3,
  workshop: 0.26,
  kitchen: 0.3,
  servery: 0.22,
  laundry: 0.24,
  restroom: 0.22,
  'computer-lab': 0.2,
  arena: 0.2,
  court: 0.2,
  fitness: 0.18,
  reading: 0.08,
  stacks: 0.07,
  'study-room': 0.09,
  bedroom: 0.06,
};
export function airflow({ zone, x, y, z }: Pick<AudioScene, 'zone' | 'x' | 'y' | 'z'>): number {
  if (isOutdoors(zone)) return 0;
  const room = roomAt(getInterior(zone), floorAt(zone, y), x, z);
  return (room && AIR[room.kind]) ?? 0.13;
}

/** Dry leaves in the wind: most in autumn, none left in winter. */
const RUSTLE: Record<Season, number> = { spring: 0.5, summer: 0.6, autumn: 1, winter: 0.08 };

/** What the people in the player's room are heard doing. An empty room is silent. */
export function roomSound({ zone, x, y, z, crowd }: AudioScene): RoomSound | null {
  if (isOutdoors(zone) || crowd === 0) return null;
  const room = roomAt(getInterior(zone), floorAt(zone, y), x, z);
  return (room && ROOM_SOUNDS[room.kind]) ?? null;
}

/** Loudness of each ambience layer for a place and time. Pure, so it can be checked without audio. */
export function ambienceMix(scene: AudioScene): Record<Layer, number> {
  const { hour } = worldTime(scene.now);
  const day = daylight(sunHour(hour, seasonAt(scene.now)));
  const weather = weatherAt(scene.now);
  const outside = isOutdoors(scene.zone) ? 1 : 0;
  const { landmarks, anchors } = getCampus(campusOf(scene.zone));
  const muffled = outside ? 1 : 0.16;
  const falloff = (x: number, z: number, reach: number): number =>
    outside * clamp(1 - Math.hypot(scene.x - x, scene.z - z) / reach, 0, 1) ** 2;
  const show = activeEvents(scene.now).some((event) => event.id === 'sunset-sessions');
  const stage = anchors.terrace?.stage;
  const street = streetDistance(campusOf(scene.zone), scene.x, scene.z);
  const awake = 0.15 + day * 0.85;
  return {
    wind: (0.1 + weather.cloud * 0.06 + weather.wind * 0.26) * muffled * (1 - weather.snow * 0.5),
    rain: weather.rain * (outside ? 0.5 : 0.14),
    // Snow swallows sound, and crickets wait for warm nights.
    birds: day * (1 - weather.rain) * (1 - weather.snow) * outside,
    crickets:
      seasonAt(scene.now) === 'winter' ? 0 : (1 - day) * (1 - weather.rain * 0.8) * outside * 0.5,
    water:
      Math.max(
        0,
        ...landmarks
          .filter((landmark) => landmark.kind === 'fountain')
          .map((fountain) => falloff(fountain.x, fountain.z, 34)),
      ) * 0.5,
    murmur: (outside ? 0.05 : 0.22) * clamp(scene.crowd / 14, 0, 1),
    room: outside ? 0 : 0.1,
    air: airflow(scene),
    leaves:
      outside *
      RUSTLE[seasonAt(scene.now)] *
      (0.015 + weather.wind * 0.11) *
      (1 - weather.rain * 0.7) *
      (1 - weather.snow),
    traffic: outside * awake * (0.03 + 0.2 * clamp(1 - street / 90, 0, 1) ** 2),
    shuttle: falloff(anchors.shuttle.x, anchors.shuttle.z, 26) * 0.4,
    music: show && stage ? falloff(stage[0], stage[1], 62) * 0.5 : 0,
  };
}

type Layer =
  | 'wind'
  | 'rain'
  | 'birds'
  | 'crickets'
  | 'water'
  | 'murmur'
  | 'room'
  | 'air'
  | 'leaves'
  | 'traffic'
  | 'shuttle'
  | 'music';

/** Heel and sole in hertz, seconds, and how loud each part is. */
const STEPS: Record<
  StepSurface,
  { heel: number; sole: number; length: number; gain: number; thump: number; grit: number }
> = {
  stone: { heel: 1250, sole: 2300, length: 0.055, gain: 0.2, thump: 0.08, grit: 0.03 },
  asphalt: { heel: 850, sole: 1700, length: 0.06, gain: 0.17, thump: 0.08, grit: 0.05 },
  grass: { heel: 420, sole: 2600, length: 0.09, gain: 0.12, thump: 0.07, grit: 0 },
  wood: { heel: 430, sole: 900, length: 0.09, gain: 0.32, thump: 0.13, grit: 0 },
  tile: { heel: 1700, sole: 2900, length: 0.045, gain: 0.22, thump: 0.06, grit: 0 },
  carpet: { heel: 300, sole: 520, length: 0.08, gain: 0.17, thump: 0.08, grit: 0 },
  rubber: { heel: 420, sole: 760, length: 0.07, gain: 0.2, thump: 0.1, grit: 0 },
};

/** The two resonances, in hertz, that tell one vowel from another. */
const VOWELS = [
  [730, 1090],
  [530, 1840],
  [270, 2290],
  [570, 840],
  [300, 870],
  [640, 1190],
  [490, 1350],
] as const;

const NOWHERE = { x: 0, y: 0, z: 0, yaw: 0 };

const CHORDS = [
  [220, 261.6, 329.6],
  [174.6, 220, 261.6],
  [130.8, 196, 261.6, 329.6],
  [196, 246.9, 293.7],
];
const MELODY = [659.3, 587.3, 523.3, 440, 523.3, 587.3, 392, 440];

/** Which recorded steps a floor uses, how fast, and what a soft floor swallows. */
const TREAD: Record<StepSurface, { clip: Clip; rate: number; gain: number; cutoff?: number }> = {
  stone: { clip: 'stone', rate: 1, gain: 0.34 },
  asphalt: { clip: 'stone', rate: 0.88, gain: 0.27, cutoff: 4200 },
  grass: { clip: 'grass', rate: 1, gain: 0.26 },
  wood: { clip: 'wood', rate: 0.95, gain: 0.42 },
  tile: { clip: 'stone', rate: 1.14, gain: 0.3 },
  carpet: { clip: 'wood', rate: 0.82, gain: 0.3, cutoff: 800 },
  rubber: { clip: 'wood', rate: 0.9, gain: 0.36, cutoff: 1700 },
};
/** How loud a recorded loop plays in its layer. */
const LOOPS: Record<Loop, number> = { rain: 2.6, birds: 0.35, crickets: 0.3 };

/**
 * Footsteps, doors, dishes, pages, rain, birds, and crickets are recordings. The rest is made in
 * the browser: filtered noise for wind and engines, short tones for what the game itself says.
 * Until the recordings have arrived, those are made here too.
 */
export class AudioEngine {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private ambience: GainNode | null = null;
  private effects: GainNode | null = null;
  private reverb: Reverb | null = null;
  private engines: Engines | null = null;
  private recordings: Recordings | null = null;
  private readonly beds = new Map<Layer, AudioBufferSourceNode>();
  private readonly strides = new Map<string, { left: number; foot: boolean }>();
  private readonly voices = new Map<string, number>();
  private leaves = 0;
  private wet = 0;
  private snow = 0;
  private look = 0;
  private noise: AudioBuffer | null = null;
  private readonly layers = new Map<Layer, GainNode>();
  private readonly mix: Partial<Record<Layer, number>> = {};
  private levels: AudioLevels = { master: 0.8, ambience: 0.6, effects: 0.8 };
  private timers = { birds: 1, crickets: 0, music: 0, room: 2, car: 5 };
  private beat = 0;
  private lastHour = -1;
  private lastStrike = 0;
  private foot = false;
  private disposed = false;

  /** Browsers only allow sound after a gesture; call this from one. */
  unlock(): void {
    if (this.disposed) return;
    if (!this.context) {
      if (typeof AudioContext === 'undefined') return;
      try {
        this.build();
      } catch {
        this.context = null;
        return;
      }
    }
    if (this.context?.state === 'suspended') void this.context.resume().catch(() => undefined);
  }

  get running(): boolean {
    return this.context?.state === 'running';
  }

  private build(): void {
    const context = new AudioContext({ latencyHint: 'interactive' });
    this.context = context;
    this.master = context.createGain();
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -10;
    this.master.connect(limiter).connect(context.destination);
    this.ambience = context.createGain();
    this.effects = context.createGain();
    this.ambience.connect(this.master);
    this.effects.connect(this.master);
    const length = context.sampleRate * 3;
    this.noise = context.createBuffer(1, length, context.sampleRate);
    const data = this.noise.getChannelData(0);
    let seed = 22222;
    for (let i = 0; i < length; i += 1) {
      seed = (seed * 16807) % 2147483647;
      data[i] = (seed / 2147483647) * 2 - 1;
    }
    this.reverb = new Reverb(context, this.master);
    this.effects.connect(this.reverb.input);
    this.engines = new Engines(context, this.ambience, this.noise, (to, gain) =>
      this.hit(to, { type: 'highpass', frequency: 3400, length: 0.02, gain }),
    );
    this.bed('wind', 'lowpass', 420, 0.6, 0.13);
    this.bed('rain', 'highpass', 1700, 0.3, 0);
    this.bed('water', 'bandpass', 950, 0.5, 0.4);
    this.bed('room', 'lowpass', 150, 0.4, 0);
    this.bed('air', 'bandpass', 620, 0.25, 0);
    this.bed('leaves', 'highpass', 3100, 0.3, 0.19);
    this.bed('traffic', 'lowpass', 210, 0.5, 0.07);
    this.bed('shuttle', 'lowpass', 85, 3, 6.5);
    this.murmur();
    for (const layer of ['birds', 'crickets', 'music'] as const) this.layer(layer);
    this.setLevels(this.levels);
    this.recordings = new Recordings(context);
    this.recordings
      .load((name, node) => {
        const gain = context.createGain();
        gain.gain.value = LOOPS[name];
        node.connect(gain).connect(this.layers.get(name) as GainNode);
        this.beds.get(name)?.stop();
        this.beds.delete(name);
      })
      // The made sounds stay.
      .catch(() => undefined);
  }

  private layer(name: Layer): GainNode {
    const gain = (this.context as AudioContext).createGain();
    gain.gain.value = 0;
    gain.connect(this.ambience as GainNode);
    this.layers.set(name, gain);
    return gain;
  }

  /** Endless filtered noise with an optional slow swell. */
  private bed(
    name: Layer,
    type: BiquadFilterType,
    frequency: number,
    q: number,
    swell: number,
  ): void {
    const context = this.context as AudioContext;
    const source = context.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    source.connect(filter).connect(this.layer(name));
    if (swell > 0) {
      const lfo = context.createOscillator();
      const depth = context.createGain();
      lfo.frequency.value = swell;
      depth.gain.value = frequency * 0.4;
      lfo.connect(depth).connect(filter.frequency);
      lfo.start();
    }
    source.start();
    this.beds.set(name, source);
  }

  /** Several voices' worth of formants that never form words. */
  private murmur(): void {
    const context = this.context as AudioContext;
    const out = this.layer('murmur');
    for (const [frequency, rate] of [
      [320, 2.3],
      [560, 3.1],
      [880, 4.4],
      [240, 1.7],
    ]) {
      const source = context.createBufferSource();
      source.buffer = this.noise;
      source.loop = true;
      source.playbackRate.value = 0.7 + rate * 0.07;
      const filter = context.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = frequency;
      filter.Q.value = 5;
      const voice = context.createGain();
      voice.gain.value = 0.5;
      const lfo = context.createOscillator();
      const depth = context.createGain();
      lfo.frequency.value = rate;
      depth.gain.value = 0.45;
      lfo.connect(depth).connect(voice.gain);
      lfo.start();
      source.connect(filter).connect(voice).connect(out);
      source.start();
    }
  }

  setLevels(levels: AudioLevels): void {
    this.levels = levels;
    if (!this.context) return;
    const at = this.context.currentTime;
    this.master?.gain.setTargetAtTime(levels.master, at, 0.04);
    this.ambience?.gain.setTargetAtTime(levels.ambience, at, 0.04);
    this.effects?.gain.setTargetAtTime(levels.effects, at, 0.04);
  }

  /** Called every frame; schedules birdsong, music, and the hourly bell. */
  update(scene: AudioScene | null, dt: number): void {
    const { context } = this;
    if (!context || context.state !== 'running') return;
    const mix = scene
      ? ambienceMix(scene)
      : {
          wind: 0.08,
          rain: 0,
          birds: 0.6,
          crickets: 0,
          water: 0.05,
          murmur: 0,
          room: 0,
          air: 0,
          leaves: 0.02,
          traffic: 0.04,
          shuttle: 0,
          music: 0,
        };
    for (const [layer, node] of this.layers) {
      const value = mix[layer];
      if (Math.abs((this.mix[layer] ?? -1) - value) < 0.004) continue;
      this.mix[layer] = value;
      node.gain.setTargetAtTime(value, context.currentTime, 0.5);
    }
    if (scene) this.surround(scene, dt);
    else this.engines?.update([], NOWHERE, dt);
    this.timers.birds -= dt;
    if (this.timers.birds <= 0) {
      this.timers.birds = lerp(0.8, 4.2, Math.random());
      if (mix.birds > 0.05 && !this.recordings?.has('birds')) this.bird();
    }
    this.timers.crickets -= dt;
    if (this.timers.crickets <= 0) {
      this.timers.crickets = 0.62 + Math.random() * 0.3;
      if (mix.crickets > 0.05 && !this.recordings?.has('crickets')) this.cricket();
    }
    this.timers.music -= dt;
    if (this.timers.music <= 0) {
      this.timers.music = 0.3;
      if (mix.music > 0.01) this.music();
    }
    if (scene) {
      this.timers.room -= dt;
      if (this.timers.room <= 0) {
        this.timers.room = lerp(0.6, 5, Math.random()) / clamp(scene.crowd / 5, 0.5, 2);
        const kind = roomSound(scene);
        if (kind) this.busy(kind, scene.yaw ?? 0);
      }
      this.timers.car -= dt;
      if (this.timers.car <= 0) {
        this.timers.car = lerp(9, 26, Math.random());
        // Cars close by are heard for themselves.
        if (mix.traffic > 0.08 && !this.engines?.count) this.car(mix.traffic);
      }
      const { hour } = worldTime(scene.now);
      this.thunder(scene);
      const whole = Math.floor(hour);
      if (this.lastHour >= 0 && whole !== this.lastHour) this.bell(whole % 12 || 12, scene);
      this.lastHour = whole;
    }
  }

  private tone(
    to: AudioNode,
    options: {
      type?: OscillatorType;
      from: number;
      to?: number;
      at?: number;
      length: number;
      gain: number;
      pan?: number;
      attack?: number;
      onEnd?: () => void;
    },
  ): void {
    const context = this.context as AudioContext;
    const start = context.currentTime + (options.at ?? 0);
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = options.type ?? 'sine';
    oscillator.frequency.setValueAtTime(options.from, start);
    if (options.to)
      oscillator.frequency.exponentialRampToValueAtTime(options.to, start + options.length);
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(options.gain, start + (options.attack ?? 0.008));
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + options.length);
    const panner = context.createStereoPanner();
    panner.pan.value = options.pan ?? 0;
    oscillator.connect(envelope).connect(panner).connect(to);
    oscillator.start(start);
    oscillator.stop(start + options.length + 0.05);
    oscillator.onended = () => {
      panner.disconnect();
      options.onEnd?.();
    };
  }

  private hit(
    to: AudioNode,
    options: {
      type: BiquadFilterType;
      frequency: number;
      q?: number;
      length: number;
      gain: number;
      at?: number;
      pan?: number;
      attack?: number;
    },
  ): void {
    const context = this.context as AudioContext;
    const start = context.currentTime + (options.at ?? 0);
    const source = context.createBufferSource();
    source.buffer = this.noise;
    const filter = context.createBiquadFilter();
    filter.type = options.type;
    filter.frequency.value = options.frequency;
    filter.Q.value = options.q ?? 1;
    const envelope = context.createGain();
    if (options.attack) {
      envelope.gain.setValueAtTime(0.0001, start);
      envelope.gain.exponentialRampToValueAtTime(options.gain, start + options.attack);
    } else envelope.gain.setValueAtTime(options.gain, start);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + options.length);
    const panner = context.createStereoPanner();
    panner.pan.value = options.pan ?? 0;
    source.loop = options.length > 0.4;
    source.connect(filter).connect(envelope).connect(panner).connect(to);
    source.start(start, Math.random() * 2.5, options.length + 0.05);
    source.onended = () => panner.disconnect();
  }

  /** The room around the listener, and everything that moves near them. */
  private surround(scene: AudioScene, dt: number): void {
    const { x, z, yaw = 0, vehicles = [], walkers = [], clear } = scene;
    const y = scene.y + 1.6;
    this.look -= dt;
    if (this.look <= 0) {
      this.look = 0.25;
      this.reverb?.set(spaceAt(scene.zone, x, scene.y, z));
      const weather = weatherAt(scene.now);
      const outside = isOutdoors(scene.zone);
      this.wet = outside ? weather.wetness : 0;
      this.snow = outside ? weather.cover : 0;
      this.leaves = outside && seasonAt(scene.now) === 'autumn' ? 1 - weather.wetness * 0.7 : 0;
    }
    this.engines?.update(vehicles, { x, y, z, yaw, ...(clear ? { clear } : {}) }, dt);
    const seen = new Set<string>();
    for (const walker of walkers) {
      const distance = Math.hypot(walker.x - x, walker.y - scene.y, walker.z - z);
      if (distance > STEPS_HEARD || walker.speed < 0.4) continue;
      seen.add(walker.id);
      const run = walker.speed > 3;
      const stride = this.strides.get(walker.id) ?? { left: Math.random() * 0.7, foot: false };
      this.strides.set(walker.id, stride);
      stride.left -= walker.speed * dt;
      if (stride.left > 0) continue;
      stride.left = run ? 1.32 : 0.74;
      stride.foot = !stride.foot;
      const blocked = (clear?.(walker.x, walker.y + 0.4, walker.z) ?? 1) < 0.97;
      const path = pathOf(distance, blocked);
      const spot = this.spot().place(walker.x - x, walker.y - y, walker.z - z, yaw, path.cutoff);
      const loud = path.gain * (1 - distance / STEPS_HEARD) * (1 / (1 + distance / 3));
      this.footstep(
        spot.input,
        surfaceAt({ ...walker, zone: scene.zone }),
        loud * (run ? 1.3 : 0.9),
        stride.foot,
        () => spot.free(),
      );
    }
    for (const id of this.strides.keys()) if (!seen.has(id)) this.strides.delete(id);
    this.conversations(scene, dt);
  }

  /** People who talk take turns. What they say has the melody of speech and no words. */
  private conversations({ x, y, z, yaw = 0, clear, talkers = [] }: AudioScene, dt: number): void {
    const present = new Set<string>();
    for (const talker of talkers) {
      const [dx, dy, dz] = [talker.x - x, talker.y - y, talker.z - z];
      const distance = Math.hypot(dx, dy, dz);
      if (distance > TALK_HEARD) continue;
      present.add(talker.id);
      const wait = (this.voices.get(talker.id) ?? Math.random() * 5) - dt;
      this.voices.set(talker.id, wait);
      if (wait > 0) continue;
      const syllables = 4 + Math.floor(Math.random() * 9);
      const length = syllables * 0.17;
      this.voices.set(talker.id, length + 1.5 + Math.random() * 6);
      const blocked = (clear?.(talker.x, talker.y + 1.5, talker.z) ?? 1) < 0.97;
      const path = pathOf(distance, blocked);
      const spot = this.spot().place(dx, dy, dz, yaw, Math.min(path.cutoff, 3400));
      const loud = path.gain * (1 - distance / TALK_HEARD) ** 1.4 * 0.16;
      this.phrase(spot.input, talker.seed, syllables, loud, () => spot.free());
    }
    for (const id of this.voices.keys()) if (!present.has(id)) this.voices.delete(id);
  }

  /** One breath of speech: a voice through two moving resonances, a syllable at a time. */
  private phrase(
    to: AudioNode,
    seed: number,
    syllables: number,
    gain: number,
    onEnd: () => void,
  ): void {
    const context = this.context as AudioContext;
    const pitch = seed % 2 ? 105 + (seed % 23) : 185 + (seed % 37);
    const size = seed % 2 ? 1 : 1.16;
    const voice = context.createOscillator();
    voice.type = 'sawtooth';
    const level = context.createGain();
    const start = context.currentTime;
    level.gain.setValueAtTime(0.0001, start);
    const resonances = [context.createBiquadFilter(), context.createBiquadFilter()];
    resonances.forEach((filter, i) => {
      filter.type = 'bandpass';
      filter.Q.value = i ? 7 : 4;
      voice.connect(filter).connect(level);
    });
    level.connect(to);
    let at = start + 0.02;
    for (let i = 0; i < syllables; i += 1) {
      const long = 0.11 + Math.random() * 0.12;
      const [first, second] = VOWELS[Math.floor(Math.random() * VOWELS.length)];
      // The voice falls towards the end of a sentence.
      const tune = 1.12 - (i / syllables) * 0.24 + (Math.random() - 0.5) * 0.14;
      voice.frequency.setTargetAtTime(pitch * tune, at, 0.04);
      resonances[0].frequency.setTargetAtTime(first * size, at, 0.025);
      resonances[1].frequency.setTargetAtTime(second * size, at, 0.025);
      level.gain.setTargetAtTime(gain * (0.6 + Math.random() * 0.4), at, 0.018);
      level.gain.setTargetAtTime(gain * 0.06, at + long * 0.75, 0.02);
      at += long + (Math.random() < 0.15 ? 0.14 : 0);
    }
    level.gain.setTargetAtTime(0.0001, at, 0.04);
    voice.start(start);
    voice.stop(at + 0.3);
    voice.onended = () => {
      level.disconnect();
      onEnd();
    };
  }

  /** Sleeves and trouser legs brush past each other. */
  private cloth(out: AudioNode, power: number, vary: number): void {
    this.hit(out, {
      type: 'bandpass',
      frequency: 2400 * vary,
      q: 0.6,
      length: 0.17,
      gain: 0.022 * power,
      at: 0.09,
      attack: 0.07,
    });
  }

  /** A place in the room for a sound that comes and goes. */
  private spot(): Spot {
    return new Spot(this.context as AudioContext, this.effects as GainNode);
  }

  /** Heel, then sole, on whatever is underfoot, with water or snow on top of it. */
  private footstep(
    out: AudioNode,
    surface: StepSurface,
    power: number,
    foot: boolean,
    onEnd?: () => void,
  ): void {
    // No two steps are the same.
    const vary = (foot ? 1 : 1.1) * (0.94 + Math.random() * 0.12);
    const { heel, sole, length, gain, thump, grit } = STEPS[surface];
    const snow = surface === 'grass' || surface === 'stone' ? this.snow : this.snow * 0.5;
    const hard = power * (1 - snow * 0.8);
    this.cloth(out, power, vary);
    // Dry leaves crackle.
    if (surface === 'grass' && this.leaves > 0.3 && snow < 0.2)
      for (const at of [0.02, 0.06, 0.11])
        this.hit(out, {
          type: 'highpass',
          frequency: (2600 + Math.random() * 2400) * vary,
          length: 0.045,
          gain: 0.07 * this.leaves * power * (0.5 + Math.random()),
          at,
        });
    if (this.tread(out, surface, power, vary, snow, onEnd)) return;
    this.hit(out, {
      type: 'bandpass',
      frequency: heel * vary,
      q: 1.4,
      length: length * 0.6,
      gain: gain * hard,
    });
    this.hit(out, {
      type: surface === 'grass' ? 'highpass' : 'bandpass',
      frequency: sole * vary,
      q: 0.7,
      length: length * 1.5,
      gain: gain * 0.5 * hard,
      at: 0.055,
      attack: 0.012,
    });
    if (grit > 0 && snow < 0.5)
      this.hit(out, {
        type: 'highpass',
        frequency: 3800 * vary,
        length: 0.07,
        gain: grit * power,
        at: 0.04,
        attack: 0.02,
      });
    this.splash(out, power, vary, snow);
    if (snow > 0.2)
      for (const at of [0, 0.05, 0.095])
        this.hit(out, {
          type: 'bandpass',
          frequency: (1500 + at * 9000) * vary,
          q: 1.1,
          length: 0.07,
          gain: 0.16 * snow * power,
          at,
          attack: 0.015,
        });
    this.tone(out, {
      from: 105 * vary,
      to: 52,
      length: 0.08,
      gain: thump * power,
      ...(onEnd ? { onEnd } : {}),
    });
  }

  /** A recorded step. False while there is none. */
  private tread(
    out: AudioNode,
    surface: StepSurface,
    power: number,
    vary: number,
    snow: number,
    onEnd?: () => void,
  ): boolean {
    const { clip, rate, gain, cutoff } = TREAD[surface];
    const played = this.recordings?.play(out, clip, {
      gain: gain * power * (1 - snow * 0.85),
      rate: rate * vary,
      ...(cutoff ? { cutoff } : {}),
      // Snow lasts the longest, so it is the one to say when the place is free again.
      ...(onEnd && snow <= 0.2 ? { onEnd } : {}),
    });
    if (!played) return false;
    if (surface === 'asphalt' && snow < 0.5)
      this.recordings?.play(out, 'gravel', { gain: 0.05 * power, rate: 1.2 * vary });
    if (snow > 0.2)
      this.recordings?.play(out, 'snow', {
        gain: 0.34 * snow * power,
        rate: vary,
        ...(onEnd ? { onEnd } : {}),
      });
    this.splash(out, power, vary, snow);
    return true;
  }

  /** Water underfoot. */
  private splash(out: AudioNode, power: number, vary: number, snow: number): void {
    if (this.wet > 0.25 && snow < 0.3)
      this.hit(out, {
        type: 'bandpass',
        frequency: 2100 * vary,
        q: 0.8,
        length: 0.16,
        gain: 0.13 * this.wet * power,
        at: 0.03,
        attack: 0.03,
      });
  }

  /** One small sound from somebody else in the room, somewhere around the listener. */
  private busy(kind: RoomSound, yaw: number): void {
    const angle = Math.random() * Math.PI * 2;
    const away = 2 + Math.random() * 7;
    const spot = this.spot().place(
      Math.sin(angle) * away,
      -0.4,
      Math.cos(angle) * away,
      yaw,
      pathOf(away, false).cutoff,
    );
    const out = spot.input;
    window.setTimeout(() => spot.free(), 6000);
    const pan = 0;
    const far = 1.15 - away / 12;
    const times = (count: number, gap: number, each: (at: number, i: number) => void): void => {
      for (let i = 0; i < count; i += 1) each(i * gap * (0.7 + Math.random() * 0.6), i);
    };
    if (
      (kind === 'plates' || kind === 'pages') &&
      this.recordings?.play(out, kind, { gain: 0.16 * far, rate: 0.92 + Math.random() * 0.16 })
    )
      return;
    switch (kind) {
      case 'plates':
        times(1 + Math.floor(Math.random() * 3), 0.16, (at) => {
          const from = 2300 + Math.random() * 1900;
          this.tone(out, { type: 'triangle', from, at, length: 0.12, gain: 0.05 * far, pan });
          this.tone(out, { from: from * 1.52, at, length: 0.2, gain: 0.025 * far, pan });
        });
        return;
      case 'keys':
        times(4 + Math.floor(Math.random() * 7), 0.13, (at) =>
          this.hit(out, {
            type: 'bandpass',
            frequency: 2600 + Math.random() * 900,
            q: 2,
            length: 0.025,
            gain: 0.16 * far,
            at,
            pan,
          }),
        );
        return;
      case 'pages':
        this.hit(out, {
          type: 'highpass',
          frequency: 2900,
          length: 0.32,
          gain: 0.05 * far,
          attack: 0.16,
          pan,
        });
        return;
      case 'chalk':
        times(2 + Math.floor(Math.random() * 4), 0.24, (at) =>
          this.hit(out, {
            type: 'bandpass',
            frequency: 3300,
            q: 1.5,
            length: 0.15,
            gain: 0.04 * far,
            attack: 0.05,
            at,
            pan,
          }),
        );
        return;
      case 'ball':
        times(2 + Math.floor(Math.random() * 3), 0.42, (at) => {
          this.tone(out, { from: 170, to: 82, at, length: 0.13, gain: 0.3 * far, pan });
          this.hit(out, {
            type: 'lowpass',
            frequency: 850,
            length: 0.05,
            gain: 0.2 * far,
            at,
            pan,
          });
        });
        return;
      case 'weights':
        this.tone(out, { type: 'triangle', from: 610, length: 0.35, gain: 0.05 * far, pan });
        this.hit(out, { type: 'lowpass', frequency: 300, length: 0.14, gain: 0.3 * far, pan });
        return;
      case 'machine':
        this.tone(out, {
          type: 'sawtooth',
          from: 96,
          length: 1.5,
          gain: 0.02 * far,
          attack: 0.4,
          pan,
        });
        return;
    }
  }

  /** A car goes by on the nearest street. */
  private car(gain: number): void {
    const pan = Math.random() < 0.5 ? -0.6 : 0.6;
    this.hit(this.ambience as GainNode, {
      type: 'lowpass',
      frequency: 480,
      length: 4.5,
      gain,
      attack: 2.1,
      pan,
    });
  }

  private bird(): void {
    const out = this.layers.get('birds') as GainNode;
    const pan = Math.random() * 1.6 - 0.8;
    const base = 2100 + Math.random() * 2100;
    const notes = 2 + Math.floor(Math.random() * 5);
    for (let i = 0; i < notes; i += 1)
      this.tone(out, {
        from: base * (1 + Math.random() * 0.25),
        to: base * (0.8 + Math.random() * 0.6),
        at: i * (0.09 + Math.random() * 0.06),
        length: 0.08 + Math.random() * 0.07,
        gain: 0.045,
        pan,
      });
  }

  private cricket(): void {
    const out = this.layers.get('crickets') as GainNode;
    const pan = Math.random() * 1.8 - 0.9;
    for (let i = 0; i < 3; i += 1)
      this.tone(out, {
        from: 4300 + Math.random() * 120,
        at: i * 0.055,
        length: 0.045,
        gain: 0.05,
        pan,
      });
  }

  private music(): void {
    const out = this.layers.get('music') as GainNode;
    const chord = CHORDS[Math.floor(this.beat / 8) % CHORDS.length];
    const step = this.beat % 8;
    this.tone(out, { type: 'triangle', from: chord[step % chord.length], length: 0.5, gain: 0.2 });
    if (step === 0)
      this.tone(out, { type: 'triangle', from: chord[0] / 2, length: 1.3, gain: 0.34 });
    if (step % 2 === 0)
      this.hit(out, { type: 'highpass', frequency: 6500, length: 0.05, gain: 0.07 });
    if (step === 2 || step === 6)
      this.hit(out, { type: 'bandpass', frequency: 1700, length: 0.11, gain: 0.16 });
    if (this.beat % 32 >= 16 && step % 2 === 0)
      this.tone(out, {
        from: MELODY[((this.beat / 2) % 8) | 0],
        length: 0.55,
        gain: 0.16,
        attack: 0.03,
      });
    this.beat += 1;
  }

  /** Arrives as long after the flash as sound takes, and rolls longer from far away. */
  private thunder(scene: AudioScene): void {
    const strike = strikeAt(scene.now, weatherAt(scene.now).kind === 'storm');
    if (!strike || strike.at === this.lastStrike) return;
    const wait = (strike.at - scene.now) / 1000 + strike.distance / SOUND_SPEED;
    if (wait > 1.5) return;
    this.lastStrike = strike.at;
    if (wait < -2) return;
    const out = this.ambience as GainNode;
    const near = 1 - strike.distance / 4200;
    const loud = (isOutdoors(scene.zone) ? 1 : 0.4) * (0.35 + near * 0.75);
    const start = Math.max(0, wait);
    const pan = strike.side * 0.6;
    if (near > 0.45)
      this.hit(out, {
        type: 'bandpass',
        frequency: 900,
        q: 0.4,
        length: 0.5,
        gain: loud * near * 0.7,
        at: start,
        pan,
      });
    for (let i = 0; i < 5; i += 1)
      this.hit(out, {
        type: 'lowpass',
        frequency: 170 - i * 18 + near * 120,
        length: 2.2 + i * 0.6 + (1 - near) * 1.4,
        gain: loud * (1.5 - i * 0.22),
        attack: 0.05 + i * 0.12 + (1 - near) * 0.3,
        at: start + i * 0.42,
        pan: pan * (1 - i * 0.15),
      });
  }

  private bell(count: number, scene: AudioScene): void {
    // The hour strikes over the plaza where people arrive.
    const { plaza } = getCampus(campusOf(scene.zone)).anchors;
    const distance = isOutdoors(scene.zone)
      ? Math.hypot(scene.x - plaza.x, scene.z - plaza.z)
      : 160;
    const loud = 0.24 / (1 + distance / 45);
    for (let i = 0; i < Math.min(count, 4); i += 1)
      for (const [ratio, gain, length] of [
        [1, 1, 3.4],
        [2.01, 0.5, 2.2],
        [2.98, 0.26, 1.3],
      ])
        this.tone(this.ambience as GainNode, {
          from: 294 * ratio,
          at: i * 1.5,
          length,
          gain: loud * gain,
        });
  }

  play(sound: GameSound, scene: Pick<AudioScene, 'zone' | 'x' | 'y' | 'z'>): void {
    const out = this.effects;
    if (!out || !this.context || this.context.state !== 'running') return;
    switch (sound.type) {
      case 'step':
        this.foot = !this.foot;
        this.footstep(out, surfaceAt(scene), sound.run ? 1.35 : 1, this.foot);
        return;
      case 'jump':
        this.tone(out, { from: 190, to: 330, length: 0.13, gain: 0.09 });
        return;
      case 'land':
        this.tone(out, { from: 130, to: 48, length: 0.15, gain: 0.24 });
        this.hit(out, { type: 'lowpass', frequency: 700, length: 0.1, gain: 0.2 });
        return;
      case 'door':
        if (this.recordings?.play(out, 'open', { gain: 0.5 })) {
          this.recordings.play(out, 'close', { gain: 0.42, at: 0.75 });
          return;
        }
        this.hit(out, { type: 'bandpass', frequency: 2300, q: 5, length: 0.04, gain: 0.45 });
        this.tone(out, {
          type: 'sawtooth',
          from: 150,
          to: 205,
          at: 0.05,
          length: 0.3,
          gain: 0.018,
          attack: 0.08,
        });
        this.tone(out, { from: 95, to: 52, at: 0.34, length: 0.2, gain: 0.32 });
        this.hit(out, { type: 'lowpass', frequency: 500, length: 0.13, gain: 0.32, at: 0.34 });
        return;
      case 'lift':
        for (const [from, at] of [
          [1318.5, 0.1],
          [1046.5, 0.42],
        ]) {
          this.tone(out, { from, at, length: 1.1, gain: 0.09 });
          this.tone(out, { from: from * 2.76, at, length: 0.35, gain: 0.02 });
        }
        // The doors roll open.
        this.hit(out, {
          type: 'lowpass',
          frequency: 420,
          length: 1.1,
          gain: 0.16,
          at: 0.5,
          attack: 0.3,
        });
        return;
      case 'bounce': {
        const near = 1 / (1 + sound.distance / 5);
        const hard = sound.kind === 'basketball';
        this.tone(out, {
          from: hard ? 145 : 210,
          to: hard ? 72 : 120,
          length: hard ? 0.13 : 0.09,
          gain: (hard ? 0.42 : 0.16) * near,
        });
        this.hit(out, {
          type: 'lowpass',
          frequency: hard ? 900 : 1500,
          length: 0.05,
          gain: 0.2 * near,
        });
        return;
      }
      case 'horn': {
        const near = 1 / (1 + sound.distance / 14);
        if (sound.kind === 'bike' || sound.kind === 'scooter')
          for (const at of [0, 0.13])
            for (const [from, gain] of [
              [2350, 0.12],
              [3820, 0.05],
            ])
              this.tone(out, { from, at, length: 0.55, gain: gain * near });
        else
          for (const from of sound.kind === 'shuttle' ? [262, 330] : [392, 494])
            this.tone(out, {
              type: 'sawtooth',
              from,
              length: 0.42,
              gain: 0.07 * near,
              attack: 0.015,
            });
        return;
      }
      case 'shuttle':
        this.tone(out, {
          type: 'sawtooth',
          from: 48,
          to: 92,
          length: 2.4,
          gain: 0.07,
          attack: 0.5,
        });
        this.hit(out, { type: 'lowpass', frequency: 320, length: 2.8, gain: 0.3, attack: 0.9 });
        this.hit(out, { type: 'highpass', frequency: 3200, length: 0.6, gain: 0.12, at: 2.7 });
        return;
      case 'pickup':
        [784, 1046.5, 1318.5].forEach((from, i) =>
          this.tone(out, { type: 'triangle', from, at: i * 0.07, length: 0.3, gain: 0.13 }),
        );
        return;
      case 'quest':
        [523.3, 659.3, 784].forEach((from, i) =>
          this.tone(out, { type: 'triangle', from, at: i * 0.11, length: 0.5, gain: 0.14 }),
        );
        return;
      case 'achievement':
      case 'goal':
        [523.3, 659.3, 784, 1046.5].forEach((from, i) => {
          this.tone(out, { type: 'triangle', from, at: i * 0.1, length: 0.75, gain: 0.15 });
          this.tone(out, { from: from * 1.5, at: i * 0.1 + 0.02, length: 0.6, gain: 0.05 });
        });
        if (sound.type === 'goal')
          this.hit(out, { type: 'bandpass', frequency: 1100, q: 0.4, length: 1.6, gain: 0.24 });
        return;
      case 'chat':
        this.tone(out, { from: 740, to: 880, length: 0.12, gain: 0.08 });
        return;
      case 'ui':
        this.tone(out, { type: 'triangle', from: 540, to: 620, length: 0.06, gain: 0.07 });
        return;
      case 'warning':
        this.tone(out, { type: 'triangle', from: 330, to: 262, length: 0.24, gain: 0.12 });
        return;
      case 'gesture': {
        // Palms and fists meet when the picture shows it; hugs and handshakes are cloth.
        const { kind } = sound;
        const soft = kind === 'hug' || kind === 'handshake';
        this.hit(out, {
          type: 'bandpass',
          at: kind === 'high-five' ? HIT.palm : kind === 'fist-bump' ? HIT.fist : 0.4,
          length: soft ? 0.25 : 0.05,
          gain: soft ? 0.08 : 0.5,
          frequency: kind === 'high-five' ? 1900 : soft ? 700 : 480,
        });
        return;
      }
      case 'emote':
        if (sound.emote === 'clap')
          for (let i = 0; i < 5; i += 1)
            this.hit(out, {
              type: 'bandpass',
              frequency: 1500,
              length: 0.06,
              gain: 0.4,
              at: 0.2 + i * 0.32,
            });
        else this.tone(out, { type: 'triangle', from: 440, to: 660, length: 0.16, gain: 0.08 });
        return;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.engines?.dispose();
    this.recordings?.dispose();
    void this.context?.close().catch(() => undefined);
    this.context = null;
    this.layers.clear();
  }
}

let shared: AudioEngine | null = null;
/** One engine for the life of the page; menus and game share it. */
export function getAudio(): AudioEngine {
  shared ??= new AudioEngine();
  return shared;
}
