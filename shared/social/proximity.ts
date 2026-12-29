import { clamp } from '../core/math';

/** Distances in metres. Inside `full` a voice is at full volume; past `silent` it is inaudible. */
export const VOICE = { full: 3, silent: 22, connect: 26, disconnect: 32, maxPeers: 8 } as const;
export const LOCAL_CHAT_RANGE = 28;

/** Smooth rolloff that reaches exactly zero, so leaving earshot never clips. */
export function voiceGain(distance: number): number {
  if (!Number.isFinite(distance)) return 0;
  const t = clamp((distance - VOICE.full) / (VOICE.silent - VOICE.full), 0, 1);
  return (1 - t) * (1 - t);
}

/** Left/right balance of a source relative to the listener's camera yaw, -1..1. */
export function voicePan(dx: number, dz: number, listenerYaw: number): number {
  const distance = Math.sqrt(dx * dx + dz * dz);
  if (distance < 0.5) return 0;
  const right = dx * Math.cos(listenerYaw) - dz * Math.sin(listenerYaw);
  return clamp((right / distance) * Math.min(1, distance / 4), -1, 1);
}

export interface VoiceCandidate {
  id: string;
  distance: number;
  connected: boolean;
}

/** Picks who should be connected, with hysteresis so people at the edge do not flap. */
export function selectVoicePeers(candidates: readonly VoiceCandidate[]): string[] {
  return candidates
    .filter(
      (candidate) => candidate.distance <= (candidate.connected ? VOICE.disconnect : VOICE.connect),
    )
    .sort(
      (a, b) =>
        a.distance - (a.connected ? 3 : 0) - (b.distance - (b.connected ? 3 : 0)) ||
        a.id.localeCompare(b.id),
    )
    .slice(0, VOICE.maxPeers)
    .map((candidate) => candidate.id);
}
