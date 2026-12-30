import { distance2d } from '../core/math';
import { buildingOf, campusOf, getCampus, isOutdoors } from '../world/campus';
import type { Building, CampusId, Point, ZoneId } from '../world/types';
import { findRoute, type Route, type Waypoint } from './route';

export type StepKind =
  'ahead' | 'left' | 'right' | 'up' | 'down' | 'in' | 'out' | 'shuttle' | 'arrive';

export interface Step {
  kind: StepKind;
  text: string;
  /** How far to walk after doing this. */
  metres: number;
}

/** A way between any two spots, taking the shuttle when they are on different campuses. */
export interface Trip {
  routes: Route[];
  /** Metres on foot, without the ride. */
  length: number;
  shuttle: boolean;
}

export function planTrip(from: Waypoint, to: Waypoint): Trip | null {
  const [here, there] = [campusOf(from.zone), campusOf(to.zone)];
  if (here === there) {
    const route = findRoute(from, to);
    return route && { routes: [route], length: route.length, shuttle: false };
  }
  const stop = (id: CampusId): Waypoint => {
    const { x, z } = getCampus(id).anchors.shuttle;
    return { zone: id, x, z, floor: 0 };
  };
  const first = findRoute(from, stop(here));
  const second = findRoute(stop(there), to);
  if (!first || !second) return null;
  return { routes: [first, second], length: first.length + second.length, shuttle: true };
}

/** Drops the points that bend a line by less than `slack` metres. */
export function straighten(points: Point[], slack: number): Point[] {
  if (points.length < 3) return points;
  const [ax, az] = points[0];
  const [bx, bz] = points[points.length - 1];
  const run = Math.hypot(bx - ax, bz - az);
  let far = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i += 1) {
    const [x, z] = points[i];
    const off =
      run < 0.01
        ? Math.hypot(x - ax, z - az)
        : Math.abs((bx - ax) * (z - az) - (bz - az) * (x - ax)) / run;
    if (off <= far) continue;
    far = off;
    index = i;
  }
  if (far <= slack) return [points[0], points[points.length - 1]];
  return [
    ...straighten(points.slice(0, index + 1), slack).slice(0, -1),
    ...straighten(points.slice(index), slack),
  ];
}

const COMPASS = [
  'east',
  'south-east',
  'south',
  'south-west',
  'west',
  'north-west',
  'north',
  'north-east',
];
/** Which way a line runs. North is towards negative z. */
const compass = (dx: number, dz: number): string =>
  COMPASS[((Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) % 8) + 8) % 8];

function gapTo([x, z]: Point, [ax, az]: Point, [bx, bz]: Point): number {
  const [dx, dz] = [bx - ax, bz - az];
  const t = Math.max(
    0,
    Math.min(1, ((x - ax) * dx + (z - az) * dz) / Math.max(1e-6, dx * dx + dz * dz)),
  );
  return distance2d(x, z, ax + dx * t, az + dz * t);
}

/** The street a stretch follows, or failing that the building it passes. */
function landmark(id: CampusId, a: Point, b: Point): string {
  const run = distance2d(...a, ...b);
  const middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const { roads, buildings } = getCampus(id);
  for (const { name, points } of roads) {
    if (!name) continue;
    for (let i = 0; i < points.length - 1; i += 1) {
      const [p, q] = [points[i], points[i + 1]];
      const length = distance2d(...p, ...q);
      if (length < 8 || gapTo(middle, p, q) > 13) continue;
      const along =
        Math.abs((b[0] - a[0]) * (q[0] - p[0]) + (b[1] - a[1]) * (q[1] - p[1])) /
        (run * length || 1);
      if (along > 0.9)
        return ` along ${name.replace(/ (Northwest|Northeast|Southeast|Southwest)$/, '')}`;
    }
  }
  let best: Building | null = null;
  let nearest = 32;
  for (const building of buildings) {
    if (!building.name || building.context) continue;
    const { minX, maxX, minZ, maxZ } = building.bounds;
    const away = Math.hypot(
      Math.max(minX - middle[0], 0, middle[0] - maxX),
      Math.max(minZ - middle[1], 0, middle[1] - maxZ),
    );
    if (away >= nearest) continue;
    nearest = away;
    best = building;
  }
  return best ? ` past ${best.name}` : '';
}

/** Turns worth telling somebody about on a walk across campus. */
export function outdoorSteps(id: CampusId, points: Point[]): Step[] {
  const bends = straighten(points, 5);
  // Kinks a few steps long are part of the bend before them.
  const corners = bends.filter(
    (point, i) => i === 0 || i === bends.length - 1 || distance2d(...point, ...bends[i - 1]) > 9,
  );
  const steps: Step[] = [];
  for (let i = 0; i < corners.length - 1; i += 1) {
    const [a, b] = [corners[i], corners[i + 1]];
    const metres = distance2d(...a, ...b);
    if (metres < 0.5) continue;
    const by = metres > 18 ? landmark(id, a, b) : '';
    if (steps.length === 0) {
      steps.push({ kind: 'ahead', text: `Head ${compass(b[0] - a[0], b[1] - a[1])}${by}`, metres });
      continue;
    }
    const [px, pz] = corners[i - 1];
    const [ux, uz, vx, vz] = [a[0] - px, a[1] - pz, b[0] - a[0], b[1] - a[1]];
    const turn = Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz);
    const last = steps[steps.length - 1];
    if (Math.abs(turn) < 0.6) {
      last.metres += metres;
      continue;
    }
    const kind = turn > 0 ? 'right' : 'left';
    const slight = Math.abs(turn) < 1 ? 'Bear' : 'Turn';
    steps.push({ kind, text: `${slight} ${kind}${by}`, metres });
  }
  return steps;
}

/** The whole trip in words, ending at `label`. */
export function describeTrip(trip: Trip, label: string): Step[] {
  const steps: Step[] = [];
  trip.routes.forEach((route, part) => {
    if (part > 0) {
      const { zone } = route.legs[0];
      steps.push({
        kind: 'shuttle',
        text: `Take the shuttle to the ${getCampus(campusOf(zone)).name}`,
        metres: 0,
      });
    }
    const { legs } = route;
    for (let i = 0; i < legs.length; i += 1) {
      const leg = legs[i];
      const { zone } = leg;
      if (isOutdoors(zone)) {
        if (i > 0)
          steps.push({
            kind: 'out',
            text: `Leave ${buildingOf(legs[i - 1].zone)?.name ?? 'the building'} by the front door`,
            metres: 0,
          });
        steps.push(...outdoorSteps(zone, leg.points));
        continue;
      }
      if (i > 0 && isOutdoors(legs[i - 1].zone))
        steps.push({
          kind: 'in',
          text: `Go in the front door of ${buildingOf(zone)?.name ?? 'the building'}`,
          metres: 0,
        });
      if (leg.toFloor === undefined) {
        if (leg.length < 1) continue;
        const next = legs.at(i + 1);
        const text = !next
          ? 'Walk to the room'
          : next.toFloor === undefined
            ? 'Walk to the front door'
            : 'Walk to the stairs';
        // Crossing a landing between two flights is not worth a line of its own.
        const before = steps[steps.length - 1] as Step | undefined;
        const landing =
          next?.toFloor !== undefined && (before?.kind === 'up' || before?.kind === 'down');
        if (landing) before.metres += leg.length;
        else steps.push({ kind: 'ahead', text, metres: leg.length });
        continue;
      }
      const kind = leg.toFloor > leg.floor ? 'up' : 'down';
      const text = `Take the stairs ${kind} to floor ${leg.toFloor + 1}`;
      const before = steps[steps.length - 1] as Step | undefined;
      if (before?.kind === kind) {
        before.text = text;
        before.metres += leg.length;
      } else steps.push({ kind, text, metres: leg.length });
    }
  });
  steps.push({ kind: 'arrive', text: `Arrive at ${label}`, metres: 0 });
  return steps;
}

/** The next thing to do on the part of a route that is left in this zone. */
export function nextStep(
  zone: ZoneId,
  points: Point[],
  rise: number[] | null,
  onwards: boolean,
): string | null {
  if (points.length < 2) return null;
  if (isOutdoors(zone)) {
    const [now, then] = outdoorSteps(zone, points);
    if (!now) return null;
    if (!then) return onwards ? 'Go in the front door' : 'Straight ahead';
    return now.metres < 8 ? then.text : `${then.text} in ${Math.round(now.metres / 5) * 5} m`;
  }
  const climb = rise ? rise[rise.length - 1] - rise[0] : 0;
  if (Math.abs(climb) > 1.5) return `Take the stairs ${climb > 0 ? 'up' : 'down'}`;
  return onwards ? 'Go out by the front door' : null;
}
