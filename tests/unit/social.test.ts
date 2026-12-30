import { describe, expect, it } from 'vitest';
import { selectVoicePeers, VOICE, voiceGain, voicePan } from '../../shared/social/proximity';
import { cleanText, maskProfanity, nameKey, nameProblem } from '../../shared/social/text';
import {
  daylight,
  formatHour,
  HOUR_MS,
  lampsOn,
  lightDirection,
  weatherAt,
  weatherKindAt,
  WEATHER_KINDS,
  SEASONS,
  SEASON_DAYS,
  seasonAt,
  sunHour,
  strikeAt,
  flash,
  worldTime,
  DAY_MS,
} from '../../shared/env/clock';
import { activeEvents, nextEvent } from '../../shared/env/events';

describe('proximity voice', () => {
  it('is full volume up close, fades steadily, and is silent past the limit', () => {
    expect(voiceGain(0)).toBe(1);
    expect(voiceGain(VOICE.full)).toBe(1);
    let previous = 1;
    for (let d = VOICE.full + 1; d <= VOICE.silent; d += 1) {
      expect(voiceGain(d)).toBeLessThan(previous);
      previous = voiceGain(d);
    }
    expect(voiceGain(VOICE.silent)).toBe(0);
    expect(voiceGain(500)).toBe(0);
    expect(voiceGain(Infinity)).toBe(0);
    expect(voiceGain(NaN)).toBe(0);
  });
  it('pans relative to where the camera looks', () => {
    expect(voicePan(5, 0, 0)).toBeCloseTo(1);
    expect(voicePan(-5, 0, 0)).toBeCloseTo(-1);
    expect(voicePan(0, -5, 0)).toBeCloseTo(0);
    expect(voicePan(5, 0, Math.PI)).toBeCloseTo(-1);
    expect(voicePan(0.1, 0, 0)).toBe(0);
  });
  it('connects the nearest peers with hysteresis and a hard cap', () => {
    const edge = (VOICE.connect + VOICE.disconnect) / 2;
    expect(selectVoicePeers([{ id: 'a', distance: edge, connected: false }])).toEqual([]);
    expect(selectVoicePeers([{ id: 'a', distance: edge, connected: true }])).toEqual(['a']);
    const many = Array.from({ length: 20 }, (_, i) => ({
      id: `p${i}`,
      distance: 20 - i,
      connected: false,
    }));
    const chosen = selectVoicePeers(many);
    expect(chosen).toHaveLength(VOICE.maxPeers);
    expect(chosen[0]).toBe('p19');
  });
});

describe('text rules', () => {
  it('strips control characters, bidi overrides, and stacked marks', () => {
    expect(cleanText('  hi\u0000\u202e  there\n\nfriend ')).toBe('hi there friend');
    expect(cleanText('a'.repeat(500))).toHaveLength(240);
    expect(cleanText('Z' + '\u0335'.repeat(40)).length).toBeLessThan(5);
  });
  it('masks slurs and common dodges without touching ordinary words', () => {
    expect(maskProfanity('oh sh1t')).toBe('oh ****');
    expect(maskProfanity('classic assessment in Scunthorpe')).toContain('classic assessment');
  });
  it('accepts normal names and refuses impersonation', () => {
    for (const name of ['Rowan', "D'Arcy", 'Mary Ann', 'J.R. 2nd'])
      expect(nameProblem(name)).toBeNull();
    for (const name of [
      'x',
      'a'.repeat(21),
      'Adm1n',
      'a d m i n',
      'MODERATOR',
      '<b>hi</b>',
      '1234',
      ' ',
    ])
      expect(nameProblem(name), name).not.toBeNull();
    expect(nameKey('R0wan')).toBe(nameKey('rowan'));
    expect(nameKey('Bill')).toBe(nameKey('BiII'));
  });
});

describe('world clock', () => {
  it('turns real time into campus time', () => {
    expect(worldTime(DAY_MS * 4 + HOUR_MS * 6.5)).toEqual({ day: 4, hour: 6.5 });
    expect(formatHour(0)).toBe('12:00 AM');
    expect(formatHour(13.75)).toBe('1:40 PM');
  });
  it('is bright at noon, dark at midnight, and lights lamps at night', () => {
    expect(daylight(12)).toBe(1);
    expect(daylight(0)).toBe(0);
    expect(lampsOn(23)).toBe(true);
    expect(lampsOn(12)).toBe(false);
    for (let hour = 0; hour < 24; hour += 0.5) expect(lightDirection(hour)[1]).toBeGreaterThan(0.1);
  });
  it('changes weather smoothly and visits every kind', () => {
    const year = Array.from({ length: 48 * 4 }, (_, i) => weatherKindAt(i));
    expect([...new Set(year)].sort()).toEqual([...WEATHER_KINDS].sort());
    let previous = weatherAt(0);
    for (let t = 1000; t < 3 * 3600_000; t += 1000) {
      const now = weatherAt(t);
      expect(Math.abs(now.cloud - previous.cloud)).toBeLessThan(0.05);
      expect(Math.abs(now.rain - previous.rain)).toBeLessThan(0.05);
      previous = now;
    }
    expect(weatherAt(0, 'rain')).toMatchObject({ kind: 'rain', wetness: 1 });
    expect(weatherAt(0, 'snow')).toMatchObject({ rain: 0, snow: 1, cover: 1 });
  });
  it('lets snow settle and melt without a jump, and only in winter', () => {
    const step = 8 * 60_000;
    for (let i = 0; i < 4000; i += 1)
      if (weatherKindAt(i) === 'snow') expect(seasonAt(i * step)).toBe('winter');
    const first = Array.from({ length: 4000 }, (_, i) => i).find(
      (i) => weatherKindAt(i) === 'snow' && weatherKindAt(i + 1) !== 'snow',
    )!;
    let previous = weatherAt(first * step - 1000);
    let deepest = 0;
    for (let t = first * step; t < (first + 3) * step; t += 1000) {
      const now = weatherAt(t);
      for (const key of ['cover', 'fog', 'snow', 'wetness', 'wind'] as const) {
        expect(Math.abs(now[key] - previous[key]), key).toBeLessThan(0.06);
        expect(now[key]).toBeGreaterThanOrEqual(0);
      }
      deepest = Math.max(deepest, now.cover);
      previous = now;
    }
    expect(deepest).toBeGreaterThan(0.95);
    expect(weatherAt((first + 2) * step).cover).toBe(0);
  });
  it('moves sunrise and sunset with the seasons, and never the clock', () => {
    const seasons = SEASONS.map((_, i) => seasonAt((i * SEASON_DAYS + 1) * DAY_MS));
    expect(seasons).toEqual([...SEASONS]);
    for (const season of SEASONS) {
      expect(daylight(sunHour(13, season))).toBe(1);
      expect(daylight(sunHour(1, season))).toBe(0);
      let last = sunHour(0, season);
      for (let hour = 0.1; hour < 24; hour += 0.1) {
        const now = sunHour(hour, season);
        expect((now - last + 24) % 24).toBeLessThan(0.2);
        last = now;
      }
    }
    expect(sunHour(13, 'spring')).toBeCloseTo(13);
    expect(daylight(sunHour(18.8, 'winter'))).toBeLessThan(daylight(sunHour(18.8, 'summer')));
  });
  it('strikes the same lightning for everyone, softly, and only in a storm', () => {
    expect(strikeAt(5e9, false)).toBeNull();
    let strikes = 0;
    let last = 0;
    for (let t = 5e9; t < 5e9 + 300_000; t += 50) {
      const strike = strikeAt(t, true);
      expect(flash(strike, t)).toBeLessThanOrEqual(1);
      if (strike && strike.at !== last) {
        expect(strike.at).toBeLessThanOrEqual(t);
        last = strike.at;
        strikes += 1;
      }
    }
    expect(strikes).toBeGreaterThan(8);
    expect(strikes).toBeLessThan(32);
    expect(flash(null, 0)).toBe(0);
    expect(flash({ at: 1000, distance: 600, side: 0 }, 1010)).toBeGreaterThan(0.4);
    expect(flash({ at: 1000, distance: 600, side: 0 }, 3000)).toBe(0);
  });
  it('knows what is on now and next', () => {
    expect(activeEvents(19 * HOUR_MS).map((event) => event.id)).toEqual(['sunset-sessions']);
    expect(activeEvents(4 * HOUR_MS)).toEqual([]);
    expect(nextEvent(9.5 * HOUR_MS).event.id).toBe('midday-market');
    expect(nextEvent(23.8 * HOUR_MS).event.id).toBe('sunrise-stretch');
  });
});
