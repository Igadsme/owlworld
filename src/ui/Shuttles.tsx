import { useEffect } from 'react';
import { distance2d } from '../../shared/core/math';
import { getFleet } from '../../shared/traffic/fleet';
import type { CampusId } from '../../shared/world/types';
import { getClient } from '../game/client/GameClient';
import { useGameStore, type GameStore } from '../state/store';
import { useTicker } from './moment';

/** Keeps arrival times fresh for as long as something shows them. */
export function useShuttles(campus: CampusId): GameStore['arrivals'] {
  useTicker(1000);
  const arrivals = useGameStore((state) => state.arrivals);
  useEffect(() => {
    const ask = (): void => getClient()?.send({ t: 'shuttles' });
    ask();
    const timer = window.setInterval(ask, 5000);
    return () => window.clearInterval(timer);
  }, []);
  return arrivals?.campus === campus ? arrivals : null;
}

export const waiting = (seconds: number): string => {
  if (seconds <= 4) return 'Here now';
  return seconds < 55 ? 'Under a minute' : `${Math.round(seconds / 60)} min`;
};

/** Every stop of a campus in the order the shuttle visits them, with the next arrival. */
export function ShuttleTimes({
  campus,
  onGo,
}: {
  campus: CampusId;
  onGo: (stop: { x: number; z: number; name: string }) => void;
}) {
  const arrivals = useShuttles(campus);
  const client = getClient();
  const [x, , z] = client?.position ?? [0, 0, 0];
  const { stops } = getFleet(campus);
  const nearest =
    client?.zone === campus
      ? [...stops].sort((a, b) => distance2d(a.x, a.z, x, z) - distance2d(b.x, b.z, x, z))[0]
      : null;
  const age = arrivals ? (Date.now() - arrivals.at) / 1000 : 0;
  return (
    <ul className="shuttle-times" aria-label="Shuttle stops">
      {stops.map((stop) => {
        const next = arrivals?.list.find((item) => item.stop === stop.id);
        return (
          <li key={stop.id}>
            <button
              type="button"
              onClick={() => onGo(stop)}
              aria-label={`Walk to ${stop.name} stop`}
            >
              <span>
                {stop.name}
                {stop === nearest && <small> Closest to you</small>}
              </span>
              <span>{next ? waiting(next.seconds - age) : 'No time yet'}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
