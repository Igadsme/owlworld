import { loudness, openMicrophone } from './microphone';
import { sendTo, type IceSettings } from './voice';

/** Plays two notes through the chosen speakers. Resolves once they are over. */
export async function playTestSound(speakerId: string, volume: number): Promise<void> {
  const context = new AudioContext();
  try {
    await context.resume();
    await sendTo(context, speakerId);
    const gain = context.createGain();
    gain.gain.value = 0.25 * volume;
    gain.connect(context.destination);
    for (const [i, pitch] of [523, 784].entries()) {
      const note = context.createOscillator();
      note.frequency.value = pitch;
      note.connect(gain);
      note.start(context.currentTime + i * 0.35);
      note.stop(context.currentTime + i * 0.35 + 0.3);
    }
    await new Promise((resolve) => setTimeout(resolve, 800));
  } finally {
    await context.close().catch(() => undefined);
  }
}

/** A microphone opened only to look at its level, or to hear oneself. Nothing is sent or kept. */
export class MicrophoneTest {
  private readonly samples = new Uint8Array(256);
  private echo: DelayNode | null = null;

  private constructor(
    private readonly stream: MediaStream,
    private readonly context: AudioContext,
    private readonly source: MediaStreamAudioSourceNode,
    private readonly analyser: AnalyserNode,
  ) {}

  static async open(microphoneId: string, speakerId: string): Promise<MicrophoneTest> {
    const context = new AudioContext();
    try {
      const stream = await openMicrophone(microphoneId);
      void context.resume();
      await sendTo(context, speakerId);
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      return new MicrophoneTest(stream, context, source, analyser);
    } catch (error) {
      void context.close().catch(() => undefined);
      throw error;
    }
  }

  get name(): string {
    return this.stream.getAudioTracks()[0]?.label ?? '';
  }

  level(): number {
    return loudness(this.analyser, this.samples);
  }

  /** Plays the microphone back three quarters of a second late, so it is not taken for an echo. */
  hearMyself(on: boolean): void {
    this.echo?.disconnect();
    this.echo = null;
    if (!on) return;
    this.echo = this.context.createDelay(1);
    this.echo.delayTime.value = 0.75;
    this.source.connect(this.echo).connect(this.context.destination);
  }

  close(): void {
    this.stream.getTracks().forEach((track) => track.stop());
    this.hearMyself(false);
    void this.context.close().catch(() => undefined);
  }
}

export interface Routes {
  /** Whether the relay answered and gave out an address. `none` means the server has no relay. */
  relay: 'works' | 'fails' | 'none';
  /** Whether a STUN server could tell this computer its outside address. */
  outside: boolean;
}

/** Finds out which ways lead out of this network, without calling anybody. */
export async function checkRoutes(ice: IceSettings, patience = 8000): Promise<Routes> {
  const hasRelay = ice.iceServers.some(({ urls }) => /(^|,)turns?:/.test(String(urls)));
  const connection = new RTCPeerConnection({ iceServers: ice.iceServers });
  try {
    connection.addTransceiver('audio');
    const kinds = new Set<string>();
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, patience);
      connection.onicecandidate = ({ candidate }) => {
        const kind = / typ (\w+)/.exec(candidate?.candidate ?? '')?.[1];
        if (kind) kinds.add(kind);
        if (candidate && !kinds.has('relay')) return;
        clearTimeout(timer);
        resolve();
      };
      void connection.setLocalDescription().catch(() => resolve());
    });
    return {
      relay: kinds.has('relay') ? 'works' : hasRelay ? 'fails' : 'none',
      outside: kinds.has('srflx') || kinds.has('relay'),
    };
  } finally {
    connection.onicecandidate = null;
    connection.close();
  }
}
