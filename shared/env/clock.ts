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

export const WEEKDAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;
/** Day of the campus week, 0 for Monday. */
export const weekday = (day: number): number => ((day % 7) + 7) % 7;
export const WORKDAYS: readonly number[] = [0, 1, 2, 3, 4];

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

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];
/** Each season lasts this many campus days, so a full year passes in a little over a real day. */
export const SEASON_DAYS = 8;

/** Hours by which mornings come later and evenings earlier than on an average day. */
const SHORTER: Record<Season, number> = { spring: 0, summer: -0.6, autumn: 0.4, winter: 1.1 };

const wrap = (n: number, size: number): number => ((n % size) + size) % size;

export function seasonAt(epochMs: number): Season {
  return SEASONS[wrap(Math.floor(epochMs / (DAY_MS * SEASON_DAYS)), SEASONS.length)];
}

/**
 * The hour the sky shows. Winter days are short and summer days are long, while classes, events,
 * and people keep to the clock.
 */
export function sunHour(hour: number, season: Season): number {
  const shift = SHORTER[season];
  const rise = 6 + shift;
  const set = 20 - shift;
  if (hour >= rise && hour <= set) return 6 + ((hour - rise) / (set - rise)) * 14;
  const night = 24 - (set - rise);
  return (20 + (wrap(hour - set, 24) / night) * 10) % 24;
}

export const WEATHER_KINDS = ['clear', 'cloudy', 'rain', 'storm', 'fog', 'snow'] as const;
export type WeatherKind = (typeof WEATHER_KINDS)[number];

export interface Weather {
  kind: WeatherKind;
  /** 0..1 sky cover. */
  cloud: number;
  /** 0..1 rainfall. */
  rain: number;
  /** 0..1 how wet the ground looks; dries slowly. */
  wetness: number;
  /** 0..1 how thick the fog is. */
  fog: number;
  /** 0..1 falling snow. */
  snow: number;
  /** 0..1 snow lying on the ground; it melts slowly. */
  cover: number;
  /** 0..1 how hard it blows. */
  wind: number;
}

/** The weather is decided anew this often. */
export const WEATHER_SLOT_MS = 8 * 60_000;
const WEATHER_MS = WEATHER_SLOT_MS;
const TRANSITION_MS = 75_000;
type Target = Pick<Weather, 'cloud' | 'rain' | 'fog' | 'snow' | 'wind'>;
const target = (cloud: number, wind: number, rest: Partial<Target> = {}): Target => ({
  cloud,
  wind,
  rain: 0,
  fog: 0,
  snow: 0,
  ...rest,
});
const TARGETS: Record<WeatherKind, Target> = {
  clear: target(0.15, 0.15),
  cloudy: target(0.8, 0.4),
  rain: target(1, 0.45, { rain: 0.7, fog: 0.08 }),
  storm: target(1, 1, { rain: 1, fog: 0.12 }),
  fog: target(0.75, 0.05, { fog: 1 }),
  snow: target(0.95, 0.3, { snow: 1, fog: 0.22 }),
};

/** Chance of each kind, by season. Georgia sees thunder in summer and little snow in winter. */
const ODDS: Record<Season, Partial<Record<WeatherKind, number>>> = {
  spring: { clear: 0.5, cloudy: 0.22, rain: 0.14, storm: 0.08, fog: 0.06 },
  summer: { clear: 0.58, cloudy: 0.18, rain: 0.08, storm: 0.16 },
  autumn: { clear: 0.52, cloudy: 0.22, rain: 0.13, fog: 0.13 },
  winter: { clear: 0.42, cloudy: 0.24, rain: 0.1, fog: 0.09, snow: 0.15 },
};

export function weatherKindAt(segment: number): WeatherKind {
  let roll = createRng(segment * 7919 + 17)();
  const odds = ODDS[seasonAt(segment * WEATHER_MS)];
  for (const kind of WEATHER_KINDS) {
    roll -= odds[kind] ?? 0;
    if (roll < 0) return kind;
  }
  return 'clear';
}

const dampSegments = new Map<number, boolean>();
/** Whether the weather of these hours sends people indoors. */
export function isFoul(epochMs: number): boolean {
  const segment = Math.floor(epochMs / WEATHER_MS);
  let foul = dampSegments.get(segment);
  if (foul === undefined) {
    foul = ['rain', 'storm', 'snow'].includes(weatherKindAt(segment));
    if (dampSegments.size > 64) dampSegments.clear();
    dampSegments.set(segment, foul);
  }
  return foul;
}

const soaked = ({ rain }: Target): number => (rain > 0 ? 1 : 0);

/** Weather is a pure function of time, so every client and server agree without messages. */
export function weatherAt(epochMs: number, force?: WeatherKind): Weather {
  if (force) {
    const now = TARGETS[force];
    return { kind: force, ...now, wetness: soaked(now), cover: now.snow };
  }
  const segment = Math.floor(epochMs / WEATHER_MS);
  const elapsed = epochMs - segment * WEATHER_MS;
  const kind = weatherKindAt(segment);
  const before = TARGETS[weatherKindAt(segment - 1)];
  const now = TARGETS[kind];
  const t = smoothstep(0, TRANSITION_MS, elapsed);
  const mix = (name: keyof Target): number => lerp(before[name], now[name], t);
  const drying = 1 - smoothstep(TRANSITION_MS, TRANSITION_MS * 3, elapsed);
  // Snow settles over a few minutes, and what melts leaves the ground wet.
  const settled = smoothstep(0, WEATHER_MS * 0.6, elapsed);
  const melting = 1 - smoothstep(TRANSITION_MS, WEATHER_MS * 0.85, elapsed);
  const cover = now.snow > 0 ? Math.max(settled, before.snow) : before.snow * melting;
  const melt = before.snow > 0 && now.snow === 0 ? smoothstep(0.05, 0.4, 1 - cover) * drying : 0;
  return {
    kind,
    cloud: mix('cloud'),
    rain: mix('rain'),
    fog: mix('fog'),
    snow: mix('snow'),
    wind: mix('wind'),
    cover,
    wetness: Math.max(melt, now.rain > 0 ? Math.max(t, soaked(before)) : soaked(before) * drying),
  };
}

export interface Strike {
  /** When the light is seen, in world time. */
  at: number;
  /** Metres away, which decides how long the thunder takes. */
  distance: number;
  /** Direction it is heard from, -1 left to 1 right. */
  side: number;
}

const STRIKE_MS = 11_000;
export const SOUND_SPEED = 343;

/** The latest lightning at a time, if there is a storm. The same for everyone. */
export function strikeAt(epochMs: number, storm: boolean): Strike | null {
  if (!storm) return null;
  const slot = Math.floor(epochMs / STRIKE_MS);
  for (const n of [slot, slot - 1]) {
    const rng = createRng(n * 6151 + 5);
    if (rng() < 0.35) continue;
    const at = n * STRIKE_MS + rng() * STRIKE_MS;
    if (at <= epochMs) return { at, distance: 500 + rng() * 3200, side: rng() * 2 - 1 };
  }
  return null;
}

/** 0..1 light of a strike: two soft pulses, well under a second. */
export function flash(strike: Strike | null, epochMs: number): number {
  if (!strike) return 0;
  const t = (epochMs - strike.at) / 1000;
  if (t < 0 || t > 0.9) return 0;
  const pulse = (start: number, size: number): number =>
    t < start ? 0 : size * Math.exp(-(t - start) * 9);
  return Math.min(1, pulse(0, 0.7) + pulse(0.16, 0.6)) * (1 - strike.distance / 5200);
}

export const lampsOn = (hour: number, cloud = 0): boolean =>
  daylight(hour) < 0.35 || (cloud > 0.9 && daylight(hour) < 0.8);
