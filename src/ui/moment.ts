import { useEffect, useState } from 'react';
import type { WeatherKind } from '../../shared/env/clock';
import type { IconName } from './icons';

/** Re-renders on a slow timer: world time and distances change constantly but not visibly. */
export function useTicker(ms: number): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTick((value) => value + 1), ms);
    return () => window.clearInterval(timer);
  }, [ms]);
  return tick;
}

export const SKY: Record<WeatherKind, [name: string, icon: IconName | null]> = {
  clear: ['Clear', null],
  cloudy: ['Cloudy', 'cloud'],
  rain: ['Rain', 'rain'],
  storm: ['Thunderstorm', 'storm'],
  fog: ['Fog', 'fog'],
  snow: ['Snow', 'snow'],
};
