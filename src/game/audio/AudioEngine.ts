import { clamp, lerp } from '../../../shared/core/math';
import { daylight, weatherAt, worldTime } from '../../../shared/env/clock';
import { activeEvents } from '../../../shared/env/events';
import { floorAt } from '../../../shared/nav/route';
import { campusOf, getCampus, isOutdoors, onPath, onRoad } from '../../../shared/world/campus';
import { getInterior } from '../../../shared/world/interiors';
import type { ZoneId } from '../../../shared/world/types';
import type { GameSound } from '../client/GameClient';
import { roomAt } from '../world/interior';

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
}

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

/** Loudness of each ambience layer for a place and time. Pure, so it can be checked without audio. */
export function ambienceMix(scene: AudioScene): Record<Layer, number> {
  const { hour } = worldTime(scene.now);
  const day = daylight(hour);
  const weather = weatherAt(scene.now);
  const outside = isOutdoors(scene.zone) ? 1 : 0;
  const { landmarks, anchors } = getCampus(campusOf(scene.zone));
  const muffled = outside ? 1 : 0.16;
  const falloff = (x: number, z: number, reach: number): number =>
    outside * clamp(1 - Math.hypot(scene.x - x, scene.z - z) / reach, 0, 1) ** 2;
  const show = activeEvents(scene.now).some((event) => event.id === 'sunset-sessions');
  const stage = anchors.terrace?.stage;
  return {
    wind: (0.12 + weather.cloud * 0.16) * muffled,
    rain: weather.rain * (outside ? 0.5 : 0.14),
    birds: day * (1 - weather.rain) * outside,
    crickets: (1 - day) * (1 - weather.rain * 0.8) * outside * 0.5,
    water:
      Math.max(
        0,
        ...landmarks
          .filter((landmark) => landmark.kind === 'fountain')
          .map((fountain) => falloff(fountain.x, fountain.z, 34)),
      ) * 0.5,
    murmur: (outside ? 0.05 : 0.22) * clamp(scene.crowd / 14, 0, 1),
    room: outside ? 0 : 0.1,
    music: show && stage ? falloff(stage[0], stage[1], 62) * 0.5 : 0,
  };
}

type Layer = 'wind' | 'rain' | 'birds' | 'crickets' | 'water' | 'murmur' | 'room' | 'music';

const CHORDS = [
  [220, 261.6, 329.6],
  [174.6, 220, 261.6],
  [130.8, 196, 261.6, 329.6],
  [196, 246.9, 293.7],
];
const MELODY = [659.3, 587.3, 523.3, 440, 523.3, 587.3, 392, 440];

/**
 * All sound is synthesised in the browser: filtered noise for wind, rain, and footsteps, short
 * tones for everything else. No recordings, so nothing to download or license.
 */
export class AudioEngine {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private ambience: GainNode | null = null;
  private effects: GainNode | null = null;
  private echo: ConvolverNode | null = null;
  private echoSend: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private readonly layers = new Map<Layer, GainNode>();
  private readonly mix: Partial<Record<Layer, number>> = {};
  private levels: AudioLevels = { master: 0.8, ambience: 0.6, effects: 0.8 };
  private timers = { birds: 1, crickets: 0, music: 0 };
  private beat = 0;
  private lastHour = -1;
  private zone: ZoneId = 'kennesaw';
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
    this.echo = context.createConvolver();
    this.echo.buffer = this.impulse(context, 1.5);
    this.echoSend = context.createGain();
    this.echoSend.gain.value = 0;
    this.effects.connect(this.echoSend).connect(this.echo).connect(this.master);
    this.bed('wind', 'lowpass', 420, 0.6, 0.13);
    this.bed('rain', 'highpass', 1700, 0.3, 0);
    this.bed('water', 'bandpass', 950, 0.5, 0.4);
    this.bed('room', 'lowpass', 150, 0.4, 0);
    this.murmur();
    for (const layer of ['birds', 'crickets', 'music'] as const) this.layer(layer);
    this.setLevels(this.levels);
  }

  private impulse(context: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(context.sampleRate * seconds);
    const buffer = context.createBuffer(2, length, context.sampleRate);
    for (let channel = 0; channel < 2; channel += 1) {
      const data = buffer.getChannelData(channel);
      for (let i = 0; i < length; i += 1)
        data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3.4;
    }
    return buffer;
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
      : { wind: 0.08, rain: 0, birds: 0.6, crickets: 0, water: 0.05, murmur: 0, room: 0, music: 0 };
    for (const [layer, node] of this.layers) {
      const value = mix[layer];
      if (Math.abs((this.mix[layer] ?? -1) - value) < 0.004) continue;
      this.mix[layer] = value;
      node.gain.setTargetAtTime(value, context.currentTime, 0.5);
    }
    this.zone = scene?.zone ?? 'kennesaw';
    this.echoSend?.gain.setTargetAtTime(isOutdoors(this.zone) ? 0 : 0.3, context.currentTime, 0.2);
    this.timers.birds -= dt;
    if (this.timers.birds <= 0) {
      this.timers.birds = lerp(0.8, 4.2, Math.random());
      if (mix.birds > 0.05) this.bird();
    }
    this.timers.crickets -= dt;
    if (this.timers.crickets <= 0) {
      this.timers.crickets = 0.62 + Math.random() * 0.3;
      if (mix.crickets > 0.05) this.cricket();
    }
    this.timers.music -= dt;
    if (this.timers.music <= 0) {
      this.timers.music = 0.3;
      if (mix.music > 0.01) this.music();
    }
    if (scene) {
      const { hour } = worldTime(scene.now);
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
    oscillator.onended = () => panner.disconnect();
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
    envelope.gain.setValueAtTime(options.gain, start);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + options.length);
    source.connect(filter).connect(envelope).connect(to);
    source.start(start, Math.random() * 2.5, options.length + 0.05);
    source.onended = () => envelope.disconnect();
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
      case 'step': {
        this.foot = !this.foot;
        const surface = surfaceAt(scene);
        const [frequency, length, gain] = {
          stone: [1250, 0.06, 0.2],
          asphalt: [900, 0.06, 0.18],
          grass: [2600, 0.1, 0.1],
          wood: [520, 0.09, 0.32],
          tile: [1700, 0.05, 0.22],
          carpet: [380, 0.08, 0.2],
          rubber: [460, 0.07, 0.22],
        }[surface];
        const power = sound.run ? 1.35 : 1;
        this.hit(out, {
          type: surface === 'grass' ? 'highpass' : 'bandpass',
          frequency: frequency * (this.foot ? 1 : 1.12),
          length,
          gain: gain * power,
        });
        this.tone(out, { from: 105, to: 55, length: 0.07, gain: 0.09 * power });
        return;
      }
      case 'jump':
        this.tone(out, { from: 190, to: 330, length: 0.13, gain: 0.09 });
        return;
      case 'land':
        this.tone(out, { from: 130, to: 48, length: 0.15, gain: 0.24 });
        this.hit(out, { type: 'lowpass', frequency: 700, length: 0.1, gain: 0.2 });
        return;
      case 'door':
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
