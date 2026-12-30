import fs from 'node:fs';
import path from 'node:path';
import { createRng, hashString } from '../../shared/core/math';
import { toLocal } from '../../shared/world/geo';
import type { CampusData, PropRow } from '../../shared/world/manifest';
import { encodeHeights, sampleHeights } from '../../shared/world/terrain';
import {
  area,
  centroid,
  clean,
  closest,
  cross,
  dist,
  inside,
  Mask,
  mix,
  Spacing,
  thin,
  walk,
  type P,
} from './geometry';

/**
 * Turns the licensed source data in data/geo/source into the campus files the game reads.
 *   npm run geo          write shared/world/data/*.json
 *   npm run geo:check    fail when the checked-in files do not match their source
 */
const ROOT = path.resolve(import.meta.dirname, '../..');
const read = (file: string): string => fs.readFileSync(path.join(ROOT, file), 'utf8');

interface Feature {
  id: string;
  properties: {
    layer: string;
    class?: string;
    subtype?: string;
    subclass?: string;
    name?: string;
    height?: number;
    num_floors?: number;
    source?: string;
    record?: string;
  };
  geometry: { type: string; coordinates: unknown };
}
interface Curated {
  id: string;
  name?: string;
  program?: string;
  style?: string;
  floors?: number;
  height?: number;
  closed?: string;
  number?: number;
  code?: string;
  /** A point beside the wall where the main entrance belongs. */
  door?: [number, number];
}
interface CampusConfig {
  id: 'kennesaw' | 'marietta';
  name: string;
  origin: { lat: number; lon: number };
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

const ROAD_WIDTH: Record<string, number> = {
  motorway: 13,
  trunk: 13,
  primary: 13,
  secondary: 11,
  tertiary: 9,
  unclassified: 8,
  residential: 7.5,
  service: 6,
  unknown: 5,
  track: 3,
};
const WALKS = new Set(['footway', 'path', 'pedestrian', 'cycleway', 'steps']);
const BIT = { building: 1, path: 2, road: 4, lot: 8, field: 16, open: 32, water: 64 };
const SOLID = BIT.building | BIT.path | BIT.road | BIT.lot | BIT.field | BIT.water;

const r1 = (value: number): number => Math.round(value * 10) / 10 + 0;
const flat = (points: P[]): number[] => points.flatMap(([x, z]) => [r1(x), r1(z)]);
const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Facts the curation file can overrule: what kind of place an unlisted building is. */
function classify(feature: Feature, size: number): { program: string; style: string } {
  const { class: kind, name, height, num_floors: storeys } = feature.properties;
  if (kind === 'dormitory' || kind === 'apartments')
    return { program: 'residence', style: 'residence' };
  if (kind === 'parking') return { program: 'none', style: 'deck' };
  if (kind === 'detached') return { program: name ? 'office' : 'none', style: 'house' };
  if (kind === 'roof' || kind === 'shelter') return { program: 'none', style: 'canopy' };
  // Small but tall and without a name: a stair tower or a glazed entrance, not a hut.
  if (size < 160 && ((height ?? 0) > 5.5 || (storeys ?? 1) > 1))
    return { program: 'none', style: 'brick-glass' };
  if (size < 160) return { program: 'none', style: 'shed' };
  return { program: 'none', style: 'brick' };
}

function realHeight(given: number | undefined, floors: number, style: string): [number, boolean] {
  const storey = style === 'residence' || style === 'siding' ? 3.2 : style === 'house' ? 3 : 3.9;
  const roof = style === 'house' ? 2 : 1;
  const expected = floors * storey + roof;
  if (given === undefined) return [r1(expected), true];
  // Lidar heights are sometimes taken from a low wing; three metres a floor is the least that works.
  return given < floors * 3 ? [r1(expected), true] : [r1(given), false];
}

/** Typing errors in the source names. */
const spelled = (name: string): string =>
  name.replace('Universtiy', 'University').replace('Aboretum', 'Arboretum');

export function buildCampus(config: CampusConfig): CampusData {
  const { bounds, origin } = config;
  const features = (
    JSON.parse(read(`data/geo/source/${config.id}.geojson`)) as { features: Feature[] }
  ).features;
  const curation = (
    JSON.parse(read('data/geo/curation.json')) as Record<string, Record<string, Curated>>
  )[config.id];
  const source = JSON.parse(read(`data/geo/source/${config.id}.terrain.json`)) as {
    cell: number;
    minX: number;
    minZ: number;
    columns: number;
    rows: number;
    centimetres: number[];
  };
  const { centimetres, ...frame } = source;
  if (centimetres.length !== source.columns * source.rows) throw new Error('Terrain is incomplete');
  const sea = Math.min(
    ...centimetres.slice(0, 1),
    centimetres.reduce((a, b) => Math.min(a, b)),
  );
  const heights = Float32Array.from(centimetres, (value) => (value - sea) / 100);
  const ground = ([x, z]: P): number => sampleHeights({ ...frame, heights }, x, z);

  const local = (pair: unknown): P => {
    const [lon, lat] = pair as [number, number];
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon - origin.lon) > 0.1)
      throw new Error(`Coordinate out of range: ${lon}, ${lat}`);
    return toLocal(origin, { lat, lon });
  };
  const rings = (feature: Feature): P[][] => {
    const { type, coordinates } = feature.geometry;
    const polygons =
      type === 'Polygon'
        ? [coordinates as unknown[][]]
        : type === 'MultiPolygon'
          ? (coordinates as unknown[][][])
          : [];
    return polygons.map((polygon) => {
      const ring = polygon[0].map(local);
      return ring.slice(0, -1);
    });
  };
  const lines = (feature: Feature): P[][] => {
    const { type, coordinates } = feature.geometry;
    if (type === 'LineString') return [(coordinates as unknown[]).map(local)];
    if (type === 'MultiLineString')
      return (coordinates as unknown[][]).map((line) => line.map(local));
    return [];
  };
  const layer = (name: string): Feature[] =>
    features.filter((feature) => feature.properties.layer === name);
  const within = ([x, z]: P, margin = 0): boolean =>
    x > bounds.minX - margin &&
    x < bounds.maxX + margin &&
    z > bounds.minZ - margin &&
    z < bounds.maxZ + margin;

  const boundary = layer('land_use')
    .filter(
      ({ properties }) =>
        properties.class === 'university' &&
        /^Kennesaw State University/.test(properties.name ?? ''),
    )
    .flatMap(rings)
    .sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))[0];
  if (!boundary) throw new Error(`${config.id}: no university boundary in the source`);

  // Buildings -------------------------------------------------------------------------------------
  const seen = new Set<string>();
  const buildings: CampusData['buildings'] = [];
  const outlines: P[][] = [];
  for (const feature of layer('building')) {
    const key = feature.id.slice(0, 8);
    const curated = curation[key];
    let ring = clean(rings(feature)[0] ?? [], 0.25);
    if (ring.length < 3 || Math.abs(area(ring)) < 12) continue;
    // Seen from above with z pointing south, a positive area runs clockwise on the map.
    if (area(ring) < 0) ring = ring.reverse();
    const middle = centroid(ring);
    if (!within(middle, 60)) continue;
    const member = Boolean(curated) || inside(boundary, middle);
    const { properties } = feature;
    const guess = classify(feature, area(ring));
    const style =
      curated?.style ?? (member ? guess.style : area(ring) < 700 ? 'house' : 'commercial');
    const program = curated?.program ?? (member ? guess.program : 'none');
    const floors =
      curated?.floors ??
      properties.num_floors ??
      Math.max(1, Math.round((properties.height ?? 4) / (style === 'house' ? 4 : 4)));
    const [height, adjusted] = curated?.height
      ? [curated.height, true]
      : realHeight(properties.height, floors, style);
    // Private neighbours are drawn as plain volumes and never named.
    const name = member ? (curated?.name ?? properties.name?.replace(/^\w+ - /, '')) : undefined;
    let id = curated?.id ?? (name ? slug(name) : `b-${key}`);
    if (seen.has(id)) id = `${id}-${key.slice(0, 4)}`;
    seen.add(id);
    outlines.push(ring);
    buildings.push({
      id,
      source: feature.id,
      ...(name ? { name } : {}),
      ...(curated?.number ? { number: curated.number } : {}),
      ...(curated?.code ? { code: curated.code } : {}),
      ...(curated?.closed ? { closed: curated.closed } : {}),
      ...(member ? {} : { context: true }),
      ...(adjusted ? { adjusted: true } : {}),
      ring: flat(ring),
      floors,
      height,
      style,
      program,
      base: 0,
      door: [0, 0, 0, 1],
    });
  }
  for (const key of Object.keys(curation))
    if (!buildings.some((building) => building.source.startsWith(key)))
      throw new Error(`${config.id}: curated building ${key} is not in the source`);

  const boxes = outlines.map((ring) => {
    const xs = ring.map((p) => p[0]);
    const zs = ring.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
  });
  // Walkways under a roof stay open.
  const blocks = buildings.map(({ style }) => !['canopy', 'gazebo'].includes(style));
  const inBuilding = (p: P, margin = 0): number =>
    outlines.findIndex(
      (ring, i) =>
        blocks[i] &&
        p[0] > boxes[i][0] - margin &&
        p[0] < boxes[i][2] + margin &&
        p[1] > boxes[i][1] - margin &&
        p[1] < boxes[i][3] + margin &&
        (inside(ring, p) ||
          (margin > 0 &&
            ring.some((a, j) => closest(p, a, ring[(j + 1) % ring.length]).distance < margin))),
    );
  const clear = (a: P, b: P, margin: number): boolean => {
    const steps = Math.ceil(dist(a, b) / 0.5);
    for (let i = 0; i <= steps; i += 1)
      if (inBuilding(mix(a, b, steps ? i / steps : 0), margin) >= 0) return false;
    return true;
  };
  /** Removes the parts of a line that run through buildings. */
  const outside = (line: P[]): P[][] => {
    const parts: P[][] = [];
    let current: P[] = [];
    for (let i = 0; i < line.length; i += 1) {
      const steps = i === 0 ? 1 : Math.max(1, Math.ceil(dist(line[i - 1], line[i])));
      for (let s = i === 0 ? 1 : 0; s <= steps; s += 1) {
        const p = i === 0 ? line[0] : mix(line[i - 1], line[i], s / steps);
        if (inBuilding(p, 0.6) >= 0) {
          if (current.length > 1) parts.push(current);
          current = [];
        } else if (s === steps || current.length === 0) current.push(p);
        else if (inBuilding(mix(line[i - 1], line[i], (s + 1) / steps), 0.6) >= 0) current.push(p);
      }
    }
    if (current.length > 1) parts.push(current);
    return parts.map((part) => part.filter((p, i) => i === 0 || dist(p, part[i - 1]) > 0.05));
  };

  // Roads and paths -------------------------------------------------------------------------------
  interface Way {
    kind: string;
    name?: string;
    width: number;
    points: P[];
    road: boolean;
  }
  const ways: Way[] = [];
  for (const feature of layer('segment')) {
    const { class: kind = 'unknown', subclass, subtype, name } = feature.properties;
    if (subtype !== 'road') continue;
    const walkway = WALKS.has(kind);
    const width = walkway
      ? kind === 'pedestrian'
        ? 5
        : subclass === 'sidewalk'
          ? 2
          : subclass === 'crosswalk'
            ? 3
            : kind === 'steps'
              ? 3.4
              : 2.8
      : subclass === 'link'
        ? 6
        : subclass === 'driveway'
          ? 4
          : ROAD_WIDTH[kind];
    if (width === undefined) continue;
    for (const line of lines(feature))
      for (const part of outside(thin(line, 0.12))) {
        if (!part.some((p) => within(p, 60))) continue;
        ways.push({
          kind: walkway
            ? kind === 'steps'
              ? 'steps'
              : subclass === 'crosswalk'
                ? 'crossing'
                : 'walk'
            : subclass === 'parking_aisle'
              ? 'aisle'
              : kind,
          ...(name && !walkway ? { name } : {}),
          width,
          points: part,
          road: !walkway,
        });
      }
  }

  // Doors: a stretch of wall that faces a nearby path, close to the general ground level.
  const walks = ways.filter((way) => !way.road);
  const nearestWay = (
    p: P,
    among: Way[],
  ): { way: Way; index: number; point: P; distance: number } | null => {
    let best: { way: Way; index: number; point: P; distance: number } | null = null;
    for (const way of among)
      for (let i = 1; i < way.points.length; i += 1) {
        const hit = closest(p, way.points[i - 1], way.points[i]);
        if (!best || hit.distance < best.distance)
          best = { way, index: i, point: hit.point, distance: hit.distance };
      }
    return best;
  };
  const links: Way[] = [];
  buildings.forEach((building, index) => {
    const ring = outlines[index];
    const levels = ring.map(ground);
    const middle = levels.reduce((a, b) => a + b, 0) / levels.length;
    const hint = curation[building.source.slice(0, 8)]?.door;
    let best: { score: number; p: P; n: P; front: P } | null = null;
    for (let i = 0; i < ring.length; i += 1) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const length = dist(a, b);
      if (length < 3) continue;
      const n: P = [(b[1] - a[1]) / length, -(b[0] - a[0]) / length];
      const inset = Math.min(length / 2, 2.6);
      for (let at = inset; at <= length - inset + 0.01; at += 2) {
        const p = mix(a, b, at / length);
        const front: P = [p[0] + n[0] * 2.2, p[1] + n[1] * 2.2];
        if (inBuilding(front, 0.8) >= 0 || !within(front, -2)) continue;
        const way = building.context ? null : nearestWay(front, walks);
        const reach = building.context ? 0 : (way?.distance ?? 80);
        const blocked = way && !clear(front, way.point, 0.5) ? 60 : 0;
        const score =
          reach +
          blocked +
          Math.abs(ground(front) - middle) * 5 -
          Math.min(length, 24) * 0.25 +
          Math.abs(at - length / 2) * 0.12 +
          (hint ? dist(front, hint) * 4 : 0);
        if (!best || score < best.score) best = { score, p, n, front };
      }
    }
    if (!best) {
      building.base = r1(middle);
      return;
    }
    building.base = Math.round(ground(best.front) * 100) / 100;
    building.door = [
      ...(best.p.map(r1) as P),
      Math.round(best.n[0] * 1000) / 1000,
      Math.round(best.n[1] * 1000) / 1000,
    ];
    if (building.context || !building.name) return;
    const target = nearestWay(best.front, walks) ?? nearestWay(best.front, ways);
    const road = nearestWay(best.front, ways);
    const goal =
      target && target.distance < 60 && clear(best.front, target.point, 0.45)
        ? target
        : road && clear(best.front, road.point, 0.45)
          ? road
          : null;
    if (!goal) return;
    goal.way.points.splice(goal.index, 0, goal.point);
    links.push({ kind: 'link', width: 2.6, road: false, points: [best.front, goal.point] });
  });
  ways.push(...links);

  // Anything that crosses shares a point, so routes can turn there.
  const round = ([x, z]: P): P => [r1(x), r1(z)];
  const cuts = ways.map(() => new Map<number, P[]>());
  const cell = 24;
  const grid = new Map<string, [number, number][]>();
  ways.forEach((way, w) => {
    for (let i = 1; i < way.points.length; i += 1) {
      const [a, b] = [way.points[i - 1], way.points[i]];
      for (
        let x = Math.floor(Math.min(a[0], b[0]) / cell);
        x <= Math.floor(Math.max(a[0], b[0]) / cell);
        x += 1
      )
        for (
          let z = Math.floor(Math.min(a[1], b[1]) / cell);
          z <= Math.floor(Math.max(a[1], b[1]) / cell);
          z += 1
        ) {
          const key = `${x},${z}`;
          grid.set(key, [...(grid.get(key) ?? []), [w, i]]);
        }
    }
  });
  const compared = new Set<string>();
  for (const list of grid.values())
    for (const [w, i] of list)
      for (const [v, j] of list) {
        if (w >= v || compared.has(`${w}:${i}:${v}:${j}`)) continue;
        compared.add(`${w}:${i}:${v}:${j}`);
        const [a, b, c, d] = [
          ways[w].points[i - 1],
          ways[w].points[i],
          ways[v].points[j - 1],
          ways[v].points[j],
        ];
        const hit = cross(a, b, c, d);
        if (!hit) continue;
        const p = mix(a, b, hit[0]);
        for (const [way, segment] of [
          [w, i],
          [v, j],
        ])
          cuts[way].set(segment, [...(cuts[way].get(segment) ?? []), p]);
      }
  ways.forEach((way, w) => {
    const points: P[] = [];
    way.points.forEach((p, i) => {
      const extra = [...(cuts[w].get(i) ?? [])].sort(
        (a, b) => dist(a, way.points[i - 1]) - dist(b, way.points[i - 1]),
      );
      for (const q of [...extra, p].map(round))
        if (points.length === 0 || dist(q, points[points.length - 1]) > 0.05) points.push(q);
    });
    way.points = points;
  });

  // Areas -----------------------------------------------------------------------------------------
  const areas: CampusData['areas'] = [];
  const lots: CampusData['lots'] = [];
  const mask = new Mask(bounds.minX - 60, bounds.minZ - 60, bounds.maxX + 60, bounds.maxZ + 60);
  outlines.forEach((ring) => mask.ring(ring, BIT.building));
  for (const way of ways) mask.line(way.points, way.width, way.road ? BIT.road : BIT.path);
  const clip = (ring: P[]): P[] => ring;
  for (const feature of [...layer('land_use'), ...layer('land'), ...layer('water')]) {
    const { class: kind = '', name, subtype } = feature.properties;
    for (const full of rings(feature)) {
      const ring = clean(clip(full), 0.3);
      if (ring.length < 3 || !ring.some((p) => within(p, 40)) || kind === 'university') continue;
      const size = Math.abs(area(ring));
      const type =
        kind === 'wood' || kind === 'scrub'
          ? 'wood'
          : kind === 'pitch'
            ? 'pitch'
            : subtype === 'water' || subtype === 'pond' || subtype === 'reservoir'
              ? 'water'
              : kind === 'pedestrian'
                ? 'plaza'
                : ['grass', 'garden', 'park'].includes(kind)
                  ? 'lawn'
                  : null;
      if (!type || (kind === 'park' && size > 20000)) continue;
      const sport =
        type !== 'pitch'
          ? undefined
          : /Stadium|Softball/i.test(name ?? '')
            ? 'baseball'
            : /Volleyball/i.test(name ?? '')
              ? 'volleyball'
              : size < 450 || /Basketball/i.test(name ?? '')
                ? 'basketball'
                : size < 900
                  ? 'tennis'
                  : 'soccer';
      areas.push({
        kind: type,
        ...(name ? { name: spelled(name), id: slug(spelled(name)) } : {}),
        ...(sport ? { sport } : {}),
        ring: flat(ring),
      });
      if (type === 'pitch') mask.ring(ring, BIT.field);
      else if (type === 'water') mask.ring(ring, BIT.water);
      else if (type === 'lawn' && name) mask.ring(ring, BIT.open);
    }
  }
  const lotRings: P[][] = [];
  for (const feature of layer('infrastructure')) {
    if (feature.properties.class !== 'parking') continue;
    for (const full of rings(feature)) {
      const ring = clean(full, 0.3);
      if (ring.length < 3 || !ring.some((p) => within(p, 30))) continue;
      if (inBuilding(centroid(ring)) >= 0 && Math.abs(area(ring)) > 1500) continue;
      const { name } = feature.properties;
      lots.push({
        ...(name && inside(boundary, centroid(ring)) ? { name } : {}),
        ring: flat(ring),
      });
      lotRings.push(ring);
      mask.ring(ring, BIT.lot);
    }
  }

  // Parking stalls stand square to both sides of an aisle.
  const props: Record<string, PropRow[]> = {};
  const rng = createRng(hashString(`owlworld-2:${config.id}`));
  const add = (kind: string, p: P, turn = 0, scale = 1): void => {
    (props[kind] ??= []).push([
      r1(p[0]),
      r1(p[1]),
      Math.round(turn * 100) / 100,
      Math.round(scale * 100) / 100,
    ]);
  };
  const stalls: number[] = [];
  const parked = new Spacing(4);
  for (const way of ways) {
    if (!way.road || !['aisle', 'service'].includes(way.kind)) continue;
    for (const { p, dir } of walk(way.points, 2.75, 2)) {
      for (const side of [-1, 1]) {
        const n: P = [-dir[1] * side, dir[0] * side];
        const spot: P = [p[0] + n[0] * 5.7, p[1] + n[1] * 5.7];
        const far: P = [p[0] + n[0] * 7.6, p[1] + n[1] * 7.6];
        if (!lotRings.some((ring) => inside(ring, spot) && inside(ring, far))) continue;
        if (parked.near(spot, 2.6) || mask.near(spot, 1.6, BIT.building | BIT.road)) continue;
        parked.add(spot);
        const turn = Math.atan2(n[0], n[1]);
        stalls.push(r1(spot[0]), r1(spot[1]), Math.round(turn * 100) / 100);
        if (within(spot, -1) && rng() < 0.42) add('car', spot, rng() < 0.7 ? turn : turn + Math.PI);
      }
    }
  }

  // Street furniture ------------------------------------------------------------------------------
  const placed = new Spacing(8);
  const free = (p: P, gap: number, clearOf = SOLID): boolean =>
    within(p, -1.5) && !mask.near(p, 0.4, clearOf) && !placed.near(p, gap);
  const lampAt = new Spacing(20);
  const points = (kind: string): { p: P; name?: string }[] =>
    features
      .filter(({ properties, geometry }) => properties.class === kind && geometry.type === 'Point')
      .map(({ properties, geometry }) => ({
        p: local(geometry.coordinates),
        ...(properties.name ? { name: properties.name } : {}),
      }))
      .filter(({ p }) => within(p, -2));
  const faceWay = (p: P): number => {
    const hit = nearestWay(p, walks);
    return hit ? Math.atan2(hit.point[0] - p[0], hit.point[1] - p[1]) : 0;
  };
  for (const { p } of points('street_lamp')) {
    if (inBuilding(p, 0.4) >= 0) continue;
    add('lamp', p, faceWay(p));
    lampAt.add(p);
    placed.add(p);
  }
  for (const { p } of points('bench')) {
    if (inBuilding(p, 0.6) >= 0 || placed.near(p, 1.6)) continue;
    add('bench', p, faceWay(p));
    placed.add(p);
  }
  const stops: CampusData['stops'] = [];
  for (const { p, name } of points('bus_stop')) {
    const road = nearestWay(
      p,
      ways.filter((way) => way.road && way.kind !== 'aisle'),
    );
    if (!road) continue;
    const away: P = [p[0] - road.point[0], p[1] - road.point[1]];
    const length = Math.hypot(...away) || 1;
    const reach = road.way.width / 2 + 2.4;
    const at: P = [
      road.point[0] + (away[0] / length) * reach,
      road.point[1] + (away[1] / length) * reach,
    ];
    const spot = inBuilding(at, 2) >= 0 ? p : at;
    const turn = Math.atan2(-away[0], -away[1]);
    add('bus-shelter', spot, turn);
    placed.add(spot);
    stops.push({
      name: name ?? 'Bus stop',
      x: r1(spot[0]),
      z: r1(spot[1]),
      turn: Math.round(turn * 100) / 100,
    });
  }
  const campusOnly = (p: P): boolean => inside(boundary, p);
  buildings.forEach((building) => {
    if (building.context || !building.name) return;
    const [x, z, nx, nz] = building.door;
    if (nx === 0 && nz === 0) return;
    const at = (along: number, out: number): P => [
      x - nz * along + nx * out,
      z + nx * along + nz * out,
    ];
    const turn = Math.atan2(nx, nz);
    for (const [along, out] of [
      [4.2, 4.6],
      [-4.2, 4.6],
      [6, 7],
      [-6, 7],
      [3.4, 2.4],
    ]) {
      const p = at(along, out);
      if (!free(p, 1.4)) continue;
      add('sign', p, turn);
      building.sign = [r1(p[0]), r1(p[1])];
      placed.add(p);
      break;
    }
    if (building.program === 'none' || building.style === 'house') return;
    for (const side of [-1, 1]) {
      const p = at(side * 2.7, 1.1);
      if (inBuilding(p, 0.5) < 0 && !placed.near(p, 1.2)) {
        add('planter', p);
        placed.add(p);
      }
    }
    for (const along of [8, -8, 11, -11]) {
      const p = at(along, 3);
      if (!free(p, 2)) continue;
      add('bike-rack', p, turn);
      placed.add(p);
      break;
    }
    for (const along of [5.4, -5.4]) {
      const p = at(along, 1.5);
      if (!free(p, 1)) continue;
      add('trash', p, turn);
      placed.add(p);
      break;
    }
  });
  let benchTurn = 0;
  for (const way of ways) {
    if (!['walk', 'link'].includes(way.kind)) continue;
    let side = 1;
    for (const { p, dir } of walk(way.points, 13, 7)) {
      if (!campusOnly(p)) continue;
      side = -side;
      const offset = way.width / 2 + 0.75;
      const q: P = [p[0] - dir[1] * offset * side, p[1] + dir[0] * offset * side];
      const turn = Math.atan2(p[0] - q[0], p[1] - q[1]);
      if (!lampAt.near(q, 24) && free(q, 1.5)) {
        add('lamp', q, turn);
        lampAt.add(q);
        placed.add(q);
        continue;
      }
      benchTurn += 1;
      if (benchTurn % 5 !== 0) continue;
      const b: P = [p[0] - dir[1] * (offset + 0.3) * side, p[1] + dir[0] * (offset + 0.3) * side];
      if (!free(b, 2.2) || mask.near(b, 0.9, SOLID & ~BIT.path)) continue;
      add('bench', b, turn);
      placed.add(b);
      const t: P = [b[0] + dir[0] * 1.9, b[1] + dir[1] * 1.9];
      if (benchTurn % 10 === 0 && free(t, 1)) {
        add('trash', t, turn);
        placed.add(t);
      }
    }
  }

  // Trees: mapped ones first, then the mapped woods, then a scatter that stands in for the rest.
  const trunks = new Spacing(6);
  const plant = (p: P, kinds: string[], scale: number): void => {
    add(kinds[Math.floor(rng() * kinds.length)], p, rng() * 6.28, scale);
    trunks.add(p);
  };
  const yard = ['tree-oak', 'tree-oak', 'tree-maple', 'tree-myrtle', 'tree-oak', 'tree-pine'];
  const wild = ['tree-pine', 'tree-pine', 'tree-pine', 'tree-oak', 'tree-maple'];
  for (const { p } of points('tree'))
    if (inBuilding(p, 1.2) < 0 && !mask.near(p, 0.2, BIT.road))
      plant(p, ['tree-oak', 'tree-maple', 'tree-myrtle'], 0.7 + rng() * 0.3);
  for (const wood of areas.filter(({ kind }) => kind === 'wood')) {
    const ring: P[] = [];
    for (let i = 0; i < wood.ring.length; i += 2) ring.push([wood.ring[i], wood.ring[i + 1]]);
    const xs = ring.map((p) => p[0]);
    const zs = ring.map((p) => p[1]);
    const [x0, x1] = [
      Math.max(Math.min(...xs), bounds.minX - 50),
      Math.min(Math.max(...xs), bounds.maxX + 50),
    ];
    const [z0, z1] = [
      Math.max(Math.min(...zs), bounds.minZ - 50),
      Math.min(Math.max(...zs), bounds.maxZ + 50),
    ];
    for (let x = x0; x < x1; x += 6.4)
      for (let z = z0; z < z1; z += 6.4) {
        const p: P = [x + rng() * 5, z + rng() * 5];
        if (!inside(ring, p) || mask.near(p, 1.6, SOLID) || trunks.near(p, 3.6)) continue;
        plant(p, wild, 0.85 + rng() * 0.4);
      }
  }
  const spread = bounds.maxX - bounds.minX;
  const deep = bounds.maxZ - bounds.minZ;
  for (let i = 0; i < (spread * deep) / 70; i += 1) {
    const p: P = [bounds.minX + rng() * spread, bounds.minZ + rng() * deep];
    const member = campusOnly(p);
    if (mask.near(p, 2.2, SOLID | BIT.open) || mask.near(p, 4.6, BIT.building) || !free(p, 2.4))
      continue;
    // Walks are lined with trees; open ground further out carries fewer.
    const gap = member ? (mask.near(p, 6, BIT.path) ? 9 : 13) : 11;
    if (trunks.near(p, gap)) continue;
    plant(p, member ? yard : wild, 0.75 + rng() * 0.45);
  }
  for (let i = 0; i < buildings.length; i += 1) {
    if (
      buildings[i].context ||
      !buildings[i].name ||
      ['deck', 'canopy', 'gazebo', 'grandstand'].includes(buildings[i].style)
    )
      continue;
    const ring = outlines[i];
    for (let k = 0; k < ring.length; k += 1) {
      const a = ring[k];
      const b = ring[(k + 1) % ring.length];
      const length = dist(a, b);
      if (length < 7) continue;
      const n: P = [(b[1] - a[1]) / length, -(b[0] - a[0]) / length];
      for (let at = 2; at < length - 1.5; at += 2.6 + rng() * 1.4) {
        const q = mix(a, b, at / length);
        const p: P = [q[0] + n[0] * 1.3, q[1] + n[1] * 1.3];
        const [dx, dz] = buildings[i].door;
        if (
          dist(p, [dx, dz]) < 5 ||
          inBuilding(p, 0.9) >= 0 ||
          !free(p, 1.2, SOLID & ~BIT.building)
        )
          continue;
        if (rng() < 0.62) {
          add('bush', p, rng() * 6.28, 0.7 + rng() * 0.5);
          placed.add(p);
        }
      }
    }
  }

  const landmark = (kind: string): CampusData['landmarks'] =>
    features
      .filter(({ properties }) => properties.class === kind)
      .map((feature) => {
        const ring = rings(feature)[0];
        const p = ring ? centroid(ring) : local(feature.geometry.coordinates);
        const radius = ring ? Math.sqrt(Math.abs(area(ring)) / Math.PI) : 1.6;
        return {
          kind,
          ...(feature.properties.name ? { name: feature.properties.name } : {}),
          x: r1(p[0]),
          z: r1(p[1]),
          radius: r1(radius),
        };
      })
      .filter(({ x, z }) => within([x, z], -2));
  const walls = features
    .filter(({ properties }) => properties.class === 'retaining_wall')
    .flatMap(lines)
    .filter((line) => line.every((p) => within(p, -2)))
    .map(flat);

  buildings.sort((a, b) => (a.id < b.id ? -1 : 1));
  // Walks laid after the furniture win: nothing solid may stand on one.
  const reach: Record<string, number> = {
    car: 2.1,
    planter: 1,
    bench: 1.1,
    lamp: 0.6,
    trash: 0.75,
    'bus-shelter': 1,
  };
  for (const [kind, rows] of Object.entries(props))
    props[kind] = rows.filter(
      ([x, z]) =>
        !ways.some(
          (way) =>
            !way.road &&
            way.points.some(
              (b, i) =>
                i > 0 && closest([x, z], way.points[i - 1], b).distance < (reach[kind] ?? 0.75),
            ),
        ),
    );
  return {
    id: config.id,
    name: config.name,
    origin,
    bounds,
    elevation: sea / 100,
    terrain: {
      ...frame,
      data: encodeHeights(
        centimetres.map((value) => value - sea),
        frame.columns,
      ),
    },
    boundary: flat(clean(boundary, 0.5)),
    buildings,
    roads: ways
      .filter((way) => way.road)
      .map(({ kind, name, width, points: line }) => ({
        kind,
        ...(name ? { name } : {}),
        width,
        points: flat(line),
      })),
    paths: ways
      .filter((way) => !way.road)
      .map(({ kind, width, points: line }) => ({
        kind: kind as 'walk',
        width,
        points: flat(line),
      })),
    areas,
    lots,
    stalls,
    walls,
    stops,
    landmarks: [...landmark('fountain'), ...landmark('artwork')],
    props,
  };
}

/** One entry per line, so a change to one building is a one-line difference. */
export function serialize(data: CampusData): string {
  const block = (value: unknown): string =>
    Array.isArray(value) && value.some((item) => typeof item === 'object')
      ? `[\n${value.map((item) => JSON.stringify(item)).join(',\n')}\n]`
      : JSON.stringify(value);
  return `{\n${Object.entries(data)
    .map(([key, value]) => `${JSON.stringify(key)}: ${block(value)}`)
    .join(',\n')}\n}\n`;
}

if (process.argv[1]?.endsWith('build.ts')) {
  const check = process.argv.includes('--check');
  const { campuses } = JSON.parse(read('scripts/geo/campuses.json')) as {
    campuses: CampusConfig[];
  };
  let stale = false;
  for (const config of campuses) {
    const data = buildCampus(config);
    const text = serialize(data);
    const file = path.join(ROOT, `shared/world/data/${config.id}.json`);
    if (check) {
      const same = fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text;
      console.log(
        `${config.id}: ${same ? 'matches its source' : 'is out of date, run npm run geo'}`,
      );
      stale ||= !same;
      continue;
    }
    fs.writeFileSync(file, text);
    console.log(
      `${config.id}: ${data.buildings.filter((b) => !b.context).length} campus buildings, ` +
        `${data.buildings.filter((b) => b.context).length} neighbours, ${data.paths.length} paths, ` +
        `${data.roads.length} roads, ${data.stalls.length / 3} stalls, ${Object.entries(data.props)
          .map(([kind, rows]) => `${rows.length} ${kind}`)
          .join(', ')}, ${Math.round(text.length / 1024)} KB`,
    );
  }
  if (stale) process.exit(1);
}
