import { clamp } from '../../../shared/core/math';
import type { VehicleKind } from '../../../shared/traffic/kinds';
import { SOUND_SPEED } from '../../../shared/env/clock';
import { pathOf, Spot } from './acoustics';

/** What one vehicle sounds like at a moment. */
export interface EngineTone {
  /** Beats of the engine, or the whine of a motor, in hertz. */
  pitch: number;
  engine: number;
  /** Tyres and wind. */
  road: number;
  /** Highest note the body lets through. */
  cutoff: number;
}

/** Top speed of each gear in metres a second. */
const GEARS = [5, 9.5, 15, 24];

/** Speed and pull to sound. Pure, so it can be checked by ear or by a test. */
export function engineTone(kind: VehicleKind, speed: number, pull: number): EngineTone {
  const pace = Math.abs(speed);
  const effort = clamp(pull / 3, 0, 1);
  const road = clamp(pace / 14, 0, 1) ** 1.3;
  switch (kind) {
    case 'bike':
      return { pitch: 0, engine: 0, road: road * 0.35, cutoff: 2400 };
    case 'scooter':
    case 'cart':
      // An electric motor: silent at rest, and a whine that climbs with speed.
      return {
        pitch: 130 + pace * (kind === 'cart' ? 52 : 74),
        engine: pace < 0.2 ? 0 : 0.05 + effort * 0.05,
        road: road * 0.5,
        cutoff: 1800,
      };
    default: {
      const gear = GEARS.findIndex((top) => pace <= top);
      const top = GEARS[gear < 0 ? GEARS.length - 1 : gear];
      const low = gear > 0 ? GEARS[gear - 1] * 0.62 : 0;
      const turn = clamp((pace - low) / (top - low), 0, 1.15);
      const big = kind === 'shuttle';
      return {
        pitch: (big ? 27 : 31) + turn * (big ? 38 : 58) + effort * 6,
        engine: (big ? 0.3 : 0.17) + turn * 0.1 + effort * 0.14,
        road: road * (big ? 0.8 : 0.6),
        cutoff: (big ? 210 : 260) + turn * 240 + effort * 320,
      };
    }
  }
}

/** A vehicle as the ear needs it. */
export interface Rolling {
  index: number;
  kind: VehicleKind;
  x: number;
  y: number;
  z: number;
  speed: number;
}

export interface Ear {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Share of the way to a point that is free of walls, 0 to 1. */
  clear?: (x: number, y: number, z: number) => number;
}

const REACH = 75;
const VOICES = 6;
/** An engine left standing is switched off after this many seconds. */
const IDLE = 25;

interface Voice {
  spot: Spot;
  body: BiquadFilterNode;
  engine: OscillatorNode;
  under: OscillatorNode;
  power: GainNode;
  road: GainNode;
  stop: () => void;
  distance: number;
  speed: number;
  still: number;
  blocked: boolean;
  look: number;
  tick: number;
}

/** Everything with wheels nearby, each from its own place, with a pitch that drops as it passes. */
export class Engines {
  private readonly voices = new Map<number, Voice>();

  constructor(
    private readonly context: AudioContext,
    private readonly output: AudioNode,
    private readonly noise: AudioBuffer,
    /** One click of a freewheel. */
    private readonly click: (to: AudioNode, gain: number) => void,
  ) {}

  get count(): number {
    return this.voices.size;
  }

  update(vehicles: readonly Rolling[], ear: Ear, dt: number): void {
    const near = vehicles
      .map((it) => ({ it, distance: Math.hypot(it.x - ear.x, it.y - ear.y, it.z - ear.z) }))
      .filter(({ distance }) => distance < REACH)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, VOICES);
    const kept = new Set(near.map(({ it }) => it.index));
    for (const [index, voice] of this.voices)
      if (!kept.has(index)) {
        voice.stop();
        this.voices.delete(index);
      }
    for (const { it, distance } of near) this.sound(it, distance, ear, dt);
  }

  private sound(it: Rolling, distance: number, ear: Ear, dt: number): void {
    let voice = this.voices.get(it.index);
    // Whatever has not moved since we came near is parked.
    if (!voice && Math.abs(it.speed) < 0.3 && it.kind !== 'shuttle') return;
    voice ??= this.start(it, distance);
    const at = this.context.currentTime;
    const pull = dt > 0 ? (Math.abs(it.speed) - Math.abs(voice.speed)) / dt : 0;
    const tone = engineTone(it.kind, it.speed, pull);
    const closing = dt > 0 ? clamp((voice.distance - distance) / dt, -30, 30) : 0;
    const shift = SOUND_SPEED / (SOUND_SPEED - closing);
    voice.speed = it.speed;
    voice.distance = distance;
    voice.still = Math.abs(it.speed) < 0.2 ? voice.still + dt : 0;
    voice.look -= dt;
    if (voice.look <= 0) {
      voice.look = 0.4;
      voice.blocked = (ear.clear?.(it.x, it.y + 1, it.z) ?? 1) < 0.97;
    }
    const path = pathOf(distance, voice.blocked);
    const fade = clamp(1 - distance / REACH, 0, 1);
    const loud = (path.gain * fade) / (1 + distance / 9);
    const off = voice.still > IDLE && it.kind !== 'shuttle';
    if (tone.pitch > 0) {
      voice.engine.frequency.setTargetAtTime(tone.pitch * shift, at, 0.08);
      voice.under.frequency.setTargetAtTime(tone.pitch * shift * 0.5, at, 0.08);
    }
    voice.body.frequency.setTargetAtTime(tone.cutoff, at, 0.1);
    voice.power.gain.setTargetAtTime(off ? 0 : tone.engine * loud, at, 0.1);
    voice.road.gain.setTargetAtTime(tone.road * loud, at, 0.1);
    voice.spot.move(it.x - ear.x, it.y + 0.6 - ear.y, it.z - ear.z, ear.yaw, path.cutoff);
    if (it.kind !== 'bike' || pull > 0.2 || Math.abs(it.speed) < 1) return;
    // A bicycle that rolls without pedalling ticks.
    voice.tick -= dt * Math.abs(it.speed);
    if (voice.tick > 0) return;
    voice.tick = 0.32;
    this.click(voice.spot.input, 0.12 * loud);
  }

  private start(it: Rolling, distance: number): Voice {
    const { context } = this;
    const spot = new Spot(context, this.output);
    const body = context.createBiquadFilter();
    body.type = 'lowpass';
    const power = context.createGain();
    power.gain.value = 0;
    const electric = it.kind === 'cart' || it.kind === 'scooter';
    const engine = context.createOscillator();
    engine.type = electric ? 'triangle' : 'sawtooth';
    const under = context.createOscillator();
    under.type = electric ? 'sine' : 'square';
    engine.connect(body);
    under.connect(body);
    body.connect(power).connect(spot.input);
    const tyres = context.createBufferSource();
    tyres.buffer = this.noise;
    tyres.loop = true;
    const tread = context.createBiquadFilter();
    tread.type = 'bandpass';
    tread.frequency.value = it.kind === 'shuttle' ? 420 : 640;
    tread.Q.value = 0.5;
    const road = context.createGain();
    road.gain.value = 0;
    tyres.connect(tread).connect(road).connect(spot.input);
    for (const source of [engine, under, tyres]) source.start();
    const stop = (): void => {
      const at = context.currentTime;
      power.gain.setTargetAtTime(0, at, 0.05);
      road.gain.setTargetAtTime(0, at, 0.05);
      for (const source of [engine, under, tyres]) source.stop(at + 0.4);
      tyres.onended = () => spot.free();
    };
    const voice: Voice = {
      spot,
      body,
      engine,
      under,
      power,
      road,
      stop,
      distance,
      speed: it.speed,
      still: 0,
      blocked: false,
      look: 0,
      tick: 0,
    };
    this.voices.set(it.index, voice);
    return voice;
  }

  dispose(): void {
    for (const voice of this.voices.values()) voice.stop();
    this.voices.clear();
  }
}
