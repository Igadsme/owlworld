import fs from 'node:fs';
import { CAMPUS_IDS, getCampus } from '../../shared/world/campus';
import { getInterior } from '../../shared/world/interiors';
import type { Building, CampusId } from '../../shared/world/types';

/**
 * Writes docs/CAMPUS_INVENTORY.md and docs/BUILDING_COVERAGE.md from the campus data, so the lists
 * cannot drift from the game. Reviews done by eye are recorded in data/geo/reviews.json.
 *
 *   npm run geo:report [-- --check]
 */
interface Reviews {
  exterior: Record<string, string>;
  interior: Record<string, string>;
}
const reviews = JSON.parse(fs.readFileSync('data/geo/reviews.json', 'utf8')) as Reviews;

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
  return seen && reviews.interior[key] ? 'Complete' : 'Collision tested';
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

${parts.join('\n\n')}
`;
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
  ['Building', 'Status', 'Storeys inside', 'Rooms', 'Exterior seen', 'Interior seen'],
  buildings.map((one) => {
    const interior = one.interior ? getInterior(one.interior) : null;
    const key = `${id}/${one.id}`;
    return [
      one.name!,
      status(one),
      interior?.floors ?? '',
      interior?.rooms.filter((room) => room.kind !== 'corridor').length ?? '',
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
- **Complete** also needs somebody to have looked at the building from outside and inside.
- Outsides follow the real footprint and height. Materials and windows are our own reading of each building's type, not a survey.
- **Every interior is an approximation.** Floor counts are real where known. Rooms are invented to suit the building's purpose and never copy a floor plan. Private rooms in residences are not drawn: only lobbies, lounges, and corridors with locked doors.

${parts.join('\n\n')}

## Not in the game

KSU Center, the Sports and Entertainment Park with Fifth Third Stadium, Town Point, Chastain Pointe, and Paulding are separate sites outside the two campus maps.
`;
};

const check = process.argv.includes('--check');
let stale = false;
for (const [file, text] of [
  ['docs/CAMPUS_INVENTORY.md', inventory()],
  ['docs/BUILDING_COVERAGE.md', coverage()],
] as const) {
  if (!check) fs.writeFileSync(file, text);
  else if (fs.readFileSync(file, 'utf8') !== text) {
    stale = true;
    console.error(`${file} is out of date. Run npm run geo:report.`);
  }
}
if (stale) process.exitCode = 1;
