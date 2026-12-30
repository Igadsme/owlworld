import { useEffect, useRef } from 'react';
import { wrapAngle } from '../../shared/core/math';
import { getClient } from '../game/client/GameClient';
import { useGameStore } from '../state/store';

/** Degrees from one edge of the strip to the other. */
const SPAN = 150;
const WINDS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const FRIENDS = 6;

/** Clockwise from north, for something `dx` east and `dz` south of here. */
export const bearing = (dx: number, dz: number): number => Math.atan2(dx, -dz);

/** Where a bearing sits on the strip, from 0 to 1, or null when it is off the side. */
export function onStrip(at: number, heading: number, pinned = false): number | null {
  const off = (wrapAngle(at - heading) * 180) / Math.PI / SPAN;
  if (Math.abs(off) <= 0.5) return 0.5 + off;
  return pinned ? 0.5 + Math.sign(off) * 0.5 : null;
}

function put(node: HTMLElement | null | undefined, at: number | null): void {
  if (!node) return;
  node.hidden = at === null;
  if (at === null) return;
  node.style.left = `${at * 100}%`;
  // Fades towards the ends, where a pinned goal still has to be seen.
  node.style.opacity = String(Math.max(0.45, Math.min(1, (0.5 - Math.abs(at - 0.5)) * 7)));
}

/** A strip of the horizon with the goal and friends on it. Moves by itself, outside React. */
export function Compass() {
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = strip.current;
    if (!node) return;
    const winds = [...node.querySelectorAll<HTMLElement>('[data-wind]')];
    const friendly = [...node.querySelectorAll<HTMLElement>('.compass-friend')];
    const goal = node.querySelector<HTMLElement>('.compass-goal');
    let frame = 0;
    const draw = (): void => {
      frame = requestAnimationFrame(draw);
      const client = getClient();
      if (!client) return;
      const heading = -client.camera.yaw;
      winds.forEach((wind, i) => put(wind, onStrip((i * Math.PI) / 4, heading)));
      const [x, , z] = client.position;
      const to = client.route?.goal;
      put(goal, to ? onStrip(bearing(to[0] - x, to[1] - z), heading, true) : null);
      const known = useGameStore.getState().friends?.friends ?? [];
      let used = 0;
      for (const { id } of known) {
        const remote = client.remotes.get(id);
        if (!remote || !client.isPresent(remote) || used === FRIENDS) continue;
        const at = remote.motion.sample(client.remoteTime);
        if (at) put(friendly[used++], onStrip(bearing(at.x - x, at.z - z), heading));
      }
      for (; used < FRIENDS; used += 1) put(friendly[used], null);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    // The minimap and the directions say the same in words.
    <div className="compass" ref={strip} aria-hidden="true" data-testid="compass">
      {WINDS.map((wind) => (
        <span key={wind} data-wind={wind} className={wind.length > 1 ? 'is-minor' : ''}>
          {wind}
        </span>
      ))}
      {Array.from({ length: FRIENDS }, (_, i) => (
        <i key={i} className="compass-friend" hidden />
      ))}
      <i className="compass-goal" hidden />
    </div>
  );
}
