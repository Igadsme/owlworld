/** Short sounds in public/assets/sounds/clips.mp3. `scripts/assets/sounds.py` cuts them. */
export type Clip =
  'stone' | 'grass' | 'wood' | 'snow' | 'gravel' | 'open' | 'close' | 'plates' | 'pages';
export type Loop = 'rain' | 'birds' | 'crickets';

export interface ClipIndex {
  /** Start and length in seconds of every version of a sound. */
  clips: Record<Clip, [number, number][]>;
  /** Length in seconds. Half a second more follows, the same as the beginning. */
  loops: Record<Loop, number>;
}

const FOLDER = '/assets/sounds';
/** MP3 readers may add a few milliseconds in front, so loops turn inside the repeated part. */
const TURN = 0.25;

export interface ClipOptions {
  gain: number;
  rate?: number;
  /** Hertz above which it is dulled, as through a sole on carpet. */
  cutoff?: number;
  at?: number;
  onEnd?: () => void;
}

/** Recorded sounds. Until they have arrived, or if they never do, the engine makes its own. */
export class Recordings {
  private index: ClipIndex | null = null;
  private clips: AudioBuffer | null = null;
  private readonly loops = new Map<Loop, AudioBufferSourceNode>();
  private readonly last = new Map<Clip, number>();
  private closed = false;

  constructor(private readonly context: AudioContext) {}

  /** Fetches everything, and hands over each loop once it plays. */
  async load(onLoop: (name: Loop, node: AudioNode) => void): Promise<void> {
    const answer = await fetch(`${FOLDER}/clips.json`);
    if (!answer.ok) return;
    const index = (await answer.json()) as ClipIndex;
    const clips = await this.sound('clips');
    if (this.closed) return;
    this.index = index;
    this.clips = clips;
    for (const name of Object.keys(index.loops) as Loop[]) {
      const buffer = await this.sound(name);
      if (this.closed) return;
      const source = this.context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = TURN;
      source.loopEnd = TURN + index.loops[name];
      source.start(0, Math.random() * index.loops[name]);
      this.loops.set(name, source);
      onLoop(name, source);
    }
  }

  private async sound(name: string): Promise<AudioBuffer> {
    const answer = await fetch(`${FOLDER}/${name}.mp3`);
    if (!answer.ok) throw new Error(`${name}.mp3: ${answer.status}`);
    return this.context.decodeAudioData(await answer.arrayBuffer());
  }

  has(name: Loop): boolean {
    return this.loops.has(name);
  }

  /** Plays one version of a sound, never the same twice in a row. False if there is none yet. */
  play(
    out: AudioNode,
    name: Clip,
    { gain, rate = 1, cutoff, at = 0, onEnd }: ClipOptions,
  ): boolean {
    const takes = this.index?.clips[name];
    if (!this.clips || !takes?.length) return false;
    let take = Math.floor(Math.random() * takes.length);
    if (take === this.last.get(name)) take = (take + 1) % takes.length;
    this.last.set(name, take);
    const [start, length] = takes[take];
    const source = this.context.createBufferSource();
    source.buffer = this.clips;
    source.playbackRate.value = rate;
    const volume = this.context.createGain();
    volume.gain.value = gain;
    let last: AudioNode = source;
    if (cutoff) {
      const filter = this.context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = cutoff;
      last = source.connect(filter);
    }
    last.connect(volume).connect(out);
    // A little silence follows each one, which leaves room for what a reader puts in front.
    source.start(this.context.currentTime + at, start, length + 0.05);
    source.onended = () => {
      volume.disconnect();
      onEnd?.();
    };
    return true;
  }

  dispose(): void {
    this.closed = true;
    for (const source of this.loops.values()) source.stop();
    this.loops.clear();
    this.clips = null;
  }
}
