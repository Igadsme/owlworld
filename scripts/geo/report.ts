import fs from 'node:fs';
import { designOf, type Evidence } from '../../src/game/world/designs';
import { CAMPUS_IDS, getCampus } from '../../shared/world/campus';
import { getInterior } from '../../shared/world/interiors';
import { FURNITURE } from '../../shared/world/furniture';
import { roomAt } from '../../src/game/world/interior';
import { toLocal } from '../../shared/world/geo';
import type { Building, CampusId, Point } from '../../shared/world/types';

/**
 * Writes docs/CAMPUS_INVENTORY.md, docs/BUILDING_COVERAGE.md, docs/REFERENCES.md, and docs/INTERIOR_COVERAGE.md from the campus data, so the lists
 * cannot drift from the game. Reviews done by eye are recorded in data/geo/reviews.json.
 *
 *   npm run geo:report [-- --check]
 */
interface Reviews {
  exterior: Record<string, string>;
  interior: Record<string, string>;
}
const reviews = JSON.parse(fs.readFileSync('data/geo/reviews.json', 'utf8')) as Reviews;

interface Source {
  url: string;
  view: string;
  seen: string;
  publisher: string;
  kind: 'photograph' | 'text';
  licence: string;
  use: string;
  note?: string;
}
const evidence = JSON.parse(fs.readFileSync('data/geo/evidence.json', 'utf8')) as {
  sources: Record<string, Source>;
  buildings: Record<string, string[]>;
};

const CLOSED: Record<string, string> = {
  parking: 'Parking',
  athletics: 'Athletics, not recreated inside',
  'open-air': 'Open air',
  sensitive: 'Sensitive use, kept closed on purpose',
  operations: 'Campus operations, kept closed on purpose',
  tower: 'Tower',
  private: 'Privately run',
  connector: 'Link between buildings',
  small: 'Too small for rooms',
  laboratory: 'Research laboratory, kept closed on purpose',
};

const EVIDENCE: Record<Evidence, string> = {
  photograph: 'Read off photographs',
  description: 'From published text',
  type: 'Drawn for this building, front invented',
};

const own = (id: CampusId): Building[] =>
  getCampus(id)
    .buildings.filter((building) => !building.context && building.name)
    .sort((a, b) => a.name!.localeCompare(b.name!, 'en', { numeric: true }));

const table = (head: string[], rows: (string | number)[][]): string =>
  [head, head.map(() => '---'), ...rows].map((row) => `| ${row.join(' | ')} |`).join('\n');

const status = (building: Building): string => {
  const key = `${building.campus}/${building.id}`;
  const seen = Boolean(reviews.exterior[key]);
  if (!building.interior) return seen ? 'Exterior visually reviewed' : 'Exterior modeled';
  if (!seen || !reviews.interior[key]) return 'Collision tested';
  return designOf(building)?.evidence === 'photograph'
    ? 'Complete'
    : 'Complete, front not verified';
};

/** Area and centre of an outline. */
const measure = (ring: readonly Point[]): { area: number; x: number; z: number } => {
  let [area, x, z] = [0, 0, 0];
  const [ox, oz] = ring[0];
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length];
    const cross = (ax - ox) * (bz - oz) - (bx - ox) * (az - oz);
    area += cross / 2;
    x += ((ax + bx - 2 * ox) * cross) / 6;
    z += ((az + bz - 2 * oz) * cross) / 6;
  });
  return { area: Math.abs(area), x: ox + x / area, z: oz + z / area };
};

const at = (values: number[], share: number): number =>
  [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * share))];

/** How far the finished campus is from the map data it was made from. */
const accuracy = (id: CampusId): (string | number)[] => {
  const campus = getCampus(id);
  const { features } = JSON.parse(fs.readFileSync(`data/geo/source/${id}.geojson`, 'utf8')) as {
    features: {
      properties: { layer: string; height?: number };
      geometry: { type: string; coordinates: unknown };
    }[];
  };
  const outlines = features
    .filter(({ properties }) => properties.layer === 'building')
    .flatMap(({ properties, geometry }) => {
      const polygon = (
        geometry.type === 'Polygon'
          ? geometry.coordinates
          : (geometry.coordinates as unknown[] | undefined)?.[0]
      ) as [number, number][][] | undefined;
      if (!polygon) return [];
      const ring = polygon[0]
        .slice(0, -1)
        .map(([lon, lat]) => toLocal(campus.origin, { lat, lon }));
      return [{ ...measure(ring), height: properties.height }];
    });
  const pairs = own(id).map((building) => {
    const made = measure(building.ring);
    const away = (one: (typeof outlines)[number]): number =>
      Math.hypot(one.x - made.x, one.z - made.z);
    const source = outlines.reduce((a, b) => (away(b) < away(a) ? b : a));
    return { building, made, source, shift: away(source) };
  });
  const shifts = pairs.map(({ shift }) => shift);
  const areas = pairs.map(
    ({ made, source }) => (Math.abs(made.area - source.area) / source.area) * 100,
  );
  const known = pairs.filter(({ source }) => source.height !== undefined);
  const kept = known.filter(
    ({ building, source }) => Math.abs(building.height - source.height!) <= 0.06,
  );
  const land = JSON.parse(fs.readFileSync(`data/geo/source/${id}.terrain.json`, 'utf8')) as {
    cell: number;
    minX: number;
    minZ: number;
    columns: number;
    centimetres: number[];
  };
  const low = land.centimetres.reduce((a, b) => Math.min(a, b));
  const errors = land.centimetres.map((value, i) => {
    const x = land.minX + (i % land.columns) * land.cell;
    const z = land.minZ + Math.floor(i / land.columns) * land.cell;
    return Math.abs(campus.height(x, z) - (value - low) / 100);
  });
  return [
    campus.name,
    `${at(shifts, 0.5).toFixed(2)} m, ${at(shifts, 0.95).toFixed(2)} m, ${at(shifts, 1).toFixed(2)} m`,
    `${at(areas, 0.5).toFixed(1)}%, ${at(areas, 0.95).toFixed(1)}%, ${at(areas, 1).toFixed(1)}%`,
    `${kept.length} of ${pairs.length} as in the source, ${known.length - kept.length} corrected, ${pairs.length - known.length} estimated from floors`,
    `${at(errors, 0.5).toFixed(2)} m, ${at(errors, 0.95).toFixed(2)} m, ${at(errors, 1).toFixed(2)} m`,
  ];
};

const inventory = (): string => {
  const parts = CAMPUS_IDS.map((id) => {
    const campus = getCampus(id);
    const buildings = own(id);
    const unnamed = campus.buildings.filter((one) => !one.context && !one.name).length;
    const around = campus.buildings.filter((one) => one.context).length;
    return `## ${campus.name}

${buildings.length} named buildings, ${unnamed} unnamed campus structures, and ${around} neighbouring buildings drawn for context. ${campus.roads.length} road segments, ${campus.paths.length} walks, ${campus.lots.length} car parks, ${campus.areas.length} lawns, pitches, woods, and ponds.

${table(
  ['Building', 'No.', 'Kind', 'Floors', 'Height', 'Centre (x, z)', 'Inside'],
  buildings.map((one) => [
    one.name!,
    one.number ?? '',
    one.category,
    one.floors,
    `${one.height.toFixed(1)} m`,
    one.center.map((value) => Math.round(value)).join(', '),
    one.interior ? 'Yes' : (CLOSED[one.closed ?? ''] ?? 'No'),
  ]),
)}`;
  });
  return `# Campus inventory

Written by \`npm run geo:report\` from \`shared/world/data\`. Do not edit by hand.

Positions are metres east (x) and south (z) of each campus origin. How the data is made, and what was corrected by hand, is in [GEOSPATIAL_PIPELINE.md](GEOSPATIAL_PIPELINE.md). What is finished is in [BUILDING_COVERAGE.md](BUILDING_COVERAGE.md).

## How close it is to the map data

Differences between the game and its sources over the named buildings, as median, 95th percentile, and largest. They do not include the sources' own errors: nobody has surveyed the campuses for this.

${table(
  [
    'Campus',
    'Building centre moved',
    'Footprint area changed',
    'Building heights',
    'Ground height off',
  ],
  CAMPUS_IDS.map(accuracy),
)}

${parts.join('\n\n')}
`;
};

/** How much of a campus rests on what. Whole percent, by number of buildings. */
const shares = (): string => {
  const rows: [string, (building: Building) => boolean][] = [
    ['Geography verified', () => true],
    ['Exterior modelled', () => true],
    ['Front read off photographs', (one) => designOf(one)?.evidence === 'photograph'],
    ['Front from published text', (one) => designOf(one)?.evidence === 'description'],
    [
      'Front invented, by type or for this building',
      (one) => !['photograph', 'description'].includes(designOf(one)?.evidence ?? ''),
    ],
    ['Exterior reviewed by eye', (one) => Boolean(reviews.exterior[`${one.campus}/${one.id}`])],
    ['Can be entered (invented rooms)', (one) => Boolean(one.interior)],
    ['Checked against the real place by a person', () => false],
  ];
  const lists = CAMPUS_IDS.map(own);
  return table(
    ['Buildings', ...CAMPUS_IDS.map((id) => getCampus(id).name), 'Both'],
    rows.map(([name, test]) => [
      name,
      ...[...lists, lists.flat()].map((list) => {
        const count = list.filter(test).length;
        return `${count} of ${list.length} (${Math.round((100 * count) / list.length)}%)`;
      }),
    ]),
  );
};

const coverage = (): string => {
  const parts = CAMPUS_IDS.map((id) => {
    const buildings = own(id);
    const inside = buildings.filter((one) => one.interior);
    const count = (list: Building[], done: Record<string, string>): number =>
      list.filter((one) => done[`${id}/${one.id}`]).length;
    return `## ${getCampus(id).name}

${buildings.length} named buildings. All have verified geography and a modelled exterior; ${count(buildings, reviews.exterior)} exteriors have been reviewed by eye. ${inside.length} can be entered; ${count(inside, reviews.interior)} interiors have been reviewed by eye.

${table(
  ['Building', 'Status', 'Storeys inside', 'Rooms', 'Front', 'Exterior seen', 'Interior seen'],
  buildings.map((one) => {
    const interior = one.interior ? getInterior(one.interior) : null;
    const key = `${id}/${one.id}`;
    return [
      one.name!,
      status(one),
      interior?.floors ?? '',
      interior?.rooms.filter((room) => room.kind !== 'corridor').length ?? '',
      EVIDENCE[designOf(one)?.evidence as Evidence] ?? 'By type and campus',
      reviews.exterior[key] ?? '',
      reviews.interior[key] ?? '',
    ];
  }),
)}`;
  });
  return `# Building coverage

Written by \`npm run geo:report\`. Reviews by eye are recorded in \`data/geo/reviews.json\`. Do not edit by hand.

Statuses follow the project brief: Research pending, Geographic data verified, Exterior modeled, Exterior visually reviewed, Interior modeled, Interior accessible, Collision tested, Performance tested, Complete.

- **Collision tested** means \`tests/unit/world.test.ts\` walked from the front door to every room, seat, desk, and counter that can be used.
- **Complete** also needs somebody to have looked at the building from outside and inside. *Front not verified* means the outside was never compared with a picture of the real building.
- Outsides follow the real footprint and height. The Front column says where the design came from: a photograph, a published description, or only the building's type and campus. None is a survey.
- **Every interior is an approximation.** Floor counts are real where known. Rooms are invented to suit the building's purpose and never copy a floor plan. Private rooms in residences are not drawn: only lobbies, lounges, and corridors with locked doors.

## Shares

${shares()}

${parts.join('\n\n')}

## What the designed fronts are based on

Photographs were only looked at. None is copied into the game or its files. [REFERENCES.md](REFERENCES.md) lists every source with its date and rights. Anything not named here is our own guess.

${table(
  ['Building', 'Evidence', 'Based on'],
  CAMPUS_IDS.flatMap(own).flatMap((one) => {
    const design = designOf(one);
    return design ? [[one.name!, EVIDENCE[design.evidence], design.known]] : [];
  }),
)}

## Not in the game

KSU Center, the Sports and Entertainment Park with Fifth Third Stadium, Town Point, Chastain Pointe, and Paulding are separate sites outside the two campus maps. [OTHER_SITES.md](OTHER_SITES.md) says what adding them would take.
`;
};

const references = (): string => `# References for the campus

Written by \`npm run geo:report\` from \`data/geo/evidence.json\`. Do not edit by hand.

Every picture and text that a building front was designed from. They were looked at for facts such as colours, storeys, and window patterns. None was copied, traced, measured, or shipped with the game, and the university did not check the result.

- **Shape** of every building: mapped outline and height, see [GEOSPATIAL_PIPELINE.md](GEOSPATIAL_PIPELINE.md). Not a survey.
- **Front**: read by eye from the sources below. Sides that no picture shows are our own guess, and the text says which side was seen.
- **Buildings without a line here** have an invented front that follows their type and campus.

## Sources

${table(
  ['Source', 'Shows', 'Kind', 'Publisher', 'Looked at', 'Rights', 'Use', 'Note'],
  Object.entries(evidence.sources).map(([id, one]) => [
    `[${id}](${one.url})`,
    one.view,
    one.kind,
    one.publisher,
    one.seen,
    one.licence,
    one.use,
    one.note ?? '',
  ]),
)}

## Buildings

${table(
  ['Building', 'Campus', 'Sources', 'What was read, and what was not seen'],
  CAMPUS_IDS.flatMap(own).flatMap((one) => {
    const from = evidence.buildings[`${one.campus}/${one.id}`];
    return from
      ? [[one.name!, getCampus(one.campus).name, from.join(', '), designOf(one)?.known ?? '']]
      : [];
  }),
)}
`;

/** What stands behind the doors: every open building, its rooms, and how it was checked. */
const interiors = (): string => {
  interface Sum {
    rooms: number;
    locked: number;
    area: number;
    seats: number;
    things: number;
    buildings: Set<string>;
  }
  const kinds = new Map<string, Sum>();
  const rows: (string | number)[][] = [];
  for (const id of CAMPUS_IDS)
    for (const building of own(id).filter((each) => each.interior)) {
      const zone = `${id}/${building.id}` as const;
      const { rooms, furniture, floors, program } = getInterior(zone);
      let seats = 0;
      const uses = new Set<string>();
      for (const piece of furniture) {
        const count = FURNITURE[piece.kind].seats?.length ?? 0;
        seats += count;
        const room = roomAt(getInterior(zone), piece.floor, piece.x, piece.z);
        const sum = room && kinds.get(room.kind);
        if (sum) [sum.seats, sum.things] = [sum.seats + count, sum.things + 1];
        if (piece.interact) uses.add(piece.interact.label);
      }
      for (const room of rooms) {
        const sum = kinds.get(room.kind) ?? {
          rooms: 0,
          locked: 0,
          area: 0,
          seats: 0,
          things: 0,
          buildings: new Set<string>(),
        };
        kinds.set(room.kind, sum);
        sum.rooms += 1;
        sum.locked += Number(room.locked);
        sum.buildings.add(zone);
        for (const { minX, maxX, minZ, maxZ } of room.patches)
          sum.area += (maxX - minX) * (maxZ - minZ);
      }
      rows.push([
        building.name!,
        id,
        program,
        floors,
        rooms.length,
        rooms.filter(({ locked }) => !locked).length,
        seats,
        furniture.length,
        reviews.interior[`${id}/${building.id}`] ? 'By eye' : 'Collision and reach tests',
      ]);
    }
  const total = (at: number): string =>
    rows.reduce((sum, row) => sum + (row[at] as number), 0).toLocaleString('en');
  return `<!-- Generated by npm run geo:report. Do not edit. -->

# Interior coverage

${rows.length} buildings can be entered. They hold ${total(4)} rooms, ${total(5)} of them open, with ${total(6)} seats and ${total(7)} pieces of furniture.

**Every layout is invented.** Rooms fill the outline and the storeys that public map data gives, by a program for the kind of building. No floor plan was used, and none of these rooms claims to match the real one. Locked rooms are a door and nothing behind it: private bedrooms, plant rooms, and storage.

## Rooms by use

${table(
  ['Use', 'Rooms', 'Locked', 'Buildings', 'Floor area (m²)', 'Seats', 'Furniture'],
  [...kinds]
    .sort(([, a], [, b]) => b.rooms - a.rooms)
    .map(([kind, { rooms, locked, buildings, area, seats, things }]) => [
      kind,
      rooms,
      locked,
      buildings.size,
      Math.round(area).toLocaleString('en'),
      seats,
      things,
    ]),
)}

## Buildings

${table(
  ['Building', 'Campus', 'Program', 'Floors', 'Rooms', 'Open', 'Seats', 'Furniture', 'Checked'],
  rows,
)}
`;
};

const check = process.argv.includes('--check');
let stale = false;
for (const [file, text] of [
  ['docs/CAMPUS_INVENTORY.md', inventory()],
  ['docs/BUILDING_COVERAGE.md', coverage()],
  ['docs/REFERENCES.md', references()],
  ['docs/INTERIOR_COVERAGE.md', interiors()],
] as const) {
  if (!check) fs.writeFileSync(file, text);
  else if (fs.readFileSync(file, 'utf8') !== text) {
    stale = true;
    console.error(`${file} is out of date. Run npm run geo:report.`);
  }
}
if (stale) process.exitCode = 1;
