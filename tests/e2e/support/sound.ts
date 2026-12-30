import type { BrowserContext, Page } from '@playwright/test';

/**
 * Stands in for a person at a microphone: every `getUserMedia` answers with a steady tone, or is
 * refused. A tone survives the codec, so the other side can be checked for this very sound rather
 * than for any sound.
 */
export async function giveMicrophone(
  context: BrowserContext,
  sound: { pitch: number } | 'refused',
): Promise<void> {
  await context.addInitScript((sound) => {
    if (!navigator.mediaDevices) return;
    navigator.mediaDevices.getUserMedia = async () => {
      if (sound === 'refused') throw new DOMException('Permission denied', 'NotAllowedError');
      const audio = new AudioContext();
      const tone = audio.createOscillator();
      tone.frequency.value = sound.pitch;
      const volume = audio.createGain();
      volume.gain.value = 0.4;
      const out = audio.createMediaStreamDestination();
      tone.connect(volume).connect(out);
      tone.start();
      return out.stream;
    };
  }, sound);
}

export interface Heard {
  /** Strongest frequency in hertz. */
  pitch: number;
  /** Loudness in each ear. */
  left: number;
  right: number;
}

/** What comes out of the game for this player: everybody's voice after distance and direction. */
export const listen = (page: Page): Promise<Heard> =>
  page.evaluate(async () => {
    const mix = window.__owlworld!.voice()?.mix;
    if (!mix) return { pitch: 0, left: 0, right: 0 };
    const { context } = mix;
    const ears = context.createChannelSplitter(2);
    mix.connect(ears);
    const analysers = [0, 1].map((ear) => {
      const analyser = context.createAnalyser();
      analyser.fftSize = 8192;
      ears.connect(analyser, ear);
      return analyser;
    });
    await new Promise((resolve) => setTimeout(resolve, 400));
    const loudness = analysers.map((analyser) => {
      const wave = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(wave);
      return Math.sqrt(wave.reduce((sum, value) => sum + value * value, 0) / wave.length);
    });
    const spectrum = new Float32Array(analysers[0].frequencyBinCount);
    analysers[loudness[0] > loudness[1] ? 0 : 1].getFloatFrequencyData(spectrum);
    const peak = spectrum.indexOf(Math.max(...spectrum));
    mix.disconnect(ears);
    return {
      pitch: Math.round((peak * context.sampleRate) / 8192),
      left: loudness[0],
      right: loudness[1],
    };
  });
