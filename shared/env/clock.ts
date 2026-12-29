import { clamp, createRng, lerp, smoothstep } from '../core/math';

/** One campus day lasts 48 real minutes, so an in-game hour is two minutes. */
export const DAY_MS = 48 * 60_000;
export const HOUR_MS = DAY_MS / 24;

export interface WorldTime {
  /** 0..24 */
  hour: number;
  day: number;
}

export function worldTime(epochMs: number): WorldTime {
  const day = Math.floor(epochMs / DAY_MS);
  return { day, hour: ((epochMs - day * DAY_MS) / DAY_MS) * 24 };
}

export function formatHour(hour: number): string {
  const total = Math.floor(hour * 60) % 1440;
  const h = Math.floor(total / 60);
  const minutes = String(Math.floor((total % 60) / 10) * 10).padStart(2, '0');
  return `${h % 12 === 0 ? 12 : h % 12}:${minutes} ${h < 12 ? 'AM' : 'PM'}`;
}

/** 0 at night, 1 in full daylight, with soft sunrise (5:30-7:30) and sunset (18:30-20:30). */
export function daylight(hour: number): number {
  return smoothstep(5.5, 7.5, hour) * (1 - smoothstep(18.5, 20.5, hour));
}

/** Peaks at sunrise and sunset. */
export function goldenHour(hour: number): number {
  const near = (center: number): number => clamp(1 - Math.abs(hour - center) / 1.5, 0, 1);
  return Math.max(near(6.6), near(19.3));
}

/** Unit vector pointing at the sun, or at the moon overnight. */
export function lightDirection(hour: number): [number, number, number] {
  const day = hour >= 6 && hour <= 20;
  const t = day ? (hour - 6) / 14 : ((hour + 24 - 20) % 24) / 10;
  const angle = Math.PI * t;
  const x = Math.cos(angle);
  const y = Math.max(0.16, Math.sin(angle));
  const z = 0.42;
  const length = Math.sqrt(x * x + y * y + z * z);
  return [x / length, y / length, z / length];
}

export type WeatherKind = 'clear' | 'cloudy' | 'rain';

export interface Weather {
  kind: WeatherKind;
  /** 0..1 sky cover. */
  cloud: number;
  /** 0..1 rainfall. */
  rain: number;
  /** 0..1 how wet the ground looks; dries slowly. */
  wetness: number;
}

const WEATHER_MS = 8 * 60_000;
const TRANSITION_MS = 75_000;
const TARGETS: Record<WeatherKind, { cloud: number; rain: number }> = {
  clear: { cloud: 0.15, rain: 0 },
  cloudy: { cloud: 0.8, rain: 0 },
  rain: { cloud: 1, rain: 1 },
};

export function weatherKindAt(segment: number): WeatherKind {
  const roll = createRng(segment * 7919 + 17)();
  if (roll < 0.56) return 'clear';
  return roll < 0.8 ? 'cloudy' : 'rain';
}

/** Weather is a pure function of time, so every client and server agree without messages. */
export function weatherAt(epochMs: number, force?: WeatherKind): Weather {
  if (force) {
    const target = TARGETS[force];
    return { kind: force, ...target, wetness: target.rain };
  }
  const segment = Math.floor(epochMs / WEATHER_MS);
  const elapsed = epochMs - segment * WEATHER_MS;
  const kind = weatherKindAt(segment);
  const before = TARGETS[weatherKindAt(segment - 1)];
  const now = TARGETS[kind];
  const t = smoothstep(0, TRANSITION_MS, elapsed);
  const drying = 1 - smoothstep(TRANSITION_MS, TRANSITION_MS * 3, elapsed);
  return {
    kind,
    cloud: lerp(before.cloud, now.cloud, t),
    rain: lerp(before.rain, now.rain, t),
    wetness: now.rain > 0 ? Math.max(t, before.rain) : before.rain * drying,
  };
}

export const lampsOn = (hour: number, cloud = 0): boolean =>
  daylight(hour) < 0.35 || (cloud > 0.9 && daylight(hour) < 0.8);
