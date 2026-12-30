/** What stands between a player and being heard, in the order it is worth checking. */
export type MicState =
  | 'off'
  | 'asking'
  | 'on'
  /** The page is not on HTTPS or localhost, where browsers hide the microphone altogether. */
  | 'insecure'
  | 'denied'
  | 'missing'
  /** Another program holds it, or the system refuses it to the browser. */
  | 'busy';

export const MIC_HELP: Record<Exclude<MicState, 'off' | 'asking' | 'on'>, string> = {
  insecure:
    'Browsers only allow the microphone on a secure address. Open the game through https, or at localhost on this computer.',
  denied:
    'This browser blocks the microphone here. Click the icon at the left of the address, allow the microphone, then try again.',
  missing: 'No microphone was found. Plug one in or turn on your headset, then try again.',
  busy: 'The microphone could not be opened. Close other programs that use it, and check that your system lets this browser use it.',
};

export const micProblem = (state: MicState): string | null =>
  state in MIC_HELP ? MIC_HELP[state as keyof typeof MIC_HELP] : null;

const CLEANUP = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

/** Opens a microphone, or the default one when the saved one is gone. */
export async function openMicrophone(deviceId: string): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia)
    throw new DOMException('No microphone access on this page', 'InsecureError');
  if (deviceId)
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: { ...CLEANUP, deviceId: { exact: deviceId } },
      });
    } catch (error) {
      if (micFailure(error) === 'denied') throw error;
    }
  return navigator.mediaDevices.getUserMedia({ audio: CLEANUP });
}

/** Turns what `openMicrophone` threw into something a player can act on. */
export function micFailure(error: unknown): MicState {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'InsecureError') return 'insecure';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
  return name === 'NotFoundError' || name === 'OverconstrainedError' ? 'missing' : 'busy';
}

/**
 * The shape of a mouth that would make this sound: how far open, and from rounded (-1) to
 * stretched (1). Hissing and "ee" cross zero far more often than "oo". The samples are looked at
 * and dropped; nothing is kept.
 */
export function mouthShape(
  analyser: AnalyserNode,
  into: Uint8Array<ArrayBuffer>,
): { open: number; wide: number } {
  const level = loudness(analyser, into);
  if (level < 0.012) return { open: 0, wide: 0 };
  let crossings = 0;
  for (let i = 1; i < into.length; i += 1)
    if (into[i] >= 128 !== into[i - 1] >= 128) crossings += 1;
  const pitch = (crossings / 2 / into.length) * analyser.context.sampleRate;
  return {
    open: Math.min(1, (level * 5.5) ** 0.7),
    wide: Math.max(-1, Math.min(1, (pitch - 1000) / 1100)),
  };
}

/** Loudness of whatever an analyser listens to, 0 to 1. Speech is about 0.02 to 0.3. */
export function loudness(analyser: AnalyserNode, into: Uint8Array<ArrayBuffer>): number {
  analyser.getByteTimeDomainData(into);
  let sum = 0;
  for (const sample of into) sum += ((sample - 128) / 128) ** 2;
  return Math.sqrt(sum / into.length);
}
