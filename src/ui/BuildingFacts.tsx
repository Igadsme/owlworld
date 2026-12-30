import { getCampus } from '../../shared/world/campus';
import { toGeographic } from '../../shared/world/geo';
import { ringArea } from '../../shared/world/polygon';
import type { Building } from '../../shared/world/types';
import { designOf, type Evidence } from '../game/world/designs';

const FRONT: Record<Evidence, string> = {
  photograph: 'Drawn after openly licensed photographs. Details are ours.',
  description: 'Drawn after a published description. Details are ours.',
  type: 'Made up to suit this kind of building.',
};

/** What is known about a building from public map data, kept apart from what the game made up. */
export function BuildingFacts({ building }: { building: Building }) {
  const campus = getCampus(building.campus);
  const [x, z] = building.center;
  const { lat, lon } = toGeographic(campus.origin, x, z);
  const guess = building.adjusted ? ', our estimate' : '';
  return (
    <details className="facts">
      <summary>About the real building</summary>
      <h4>From public map data</h4>
      <dl>
        {building.number !== undefined && (
          <div>
            <dt>Building number</dt>
            <dd>
              {building.number}
              {building.code && ` (${building.code})`}
            </dd>
          </div>
        )}
        <div>
          <dt>Height</dt>
          <dd>
            {Math.round(building.height)} m, {building.floors}{' '}
            {building.floors === 1 ? 'storey' : 'storeys'}
            {guess}
          </dd>
        </div>
        <div>
          <dt>Footprint</dt>
          <dd>{(Math.round(ringArea(building.ring) / 10) * 10).toLocaleString('en-US')} m²</dd>
        </div>
        <div>
          <dt>Ground floor</dt>
          <dd>{Math.round(campus.elevation + building.base)} m above sea level</dd>
        </div>
        <div>
          <dt>Position</dt>
          <dd>
            <a
              href={`https://www.openstreetmap.org/?mlat=${lat.toFixed(5)}&mlon=${lon.toFixed(5)}#map=18/${lat.toFixed(5)}/${lon.toFixed(5)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {lat.toFixed(4)}, {lon.toFixed(4)} on OpenStreetMap
            </a>
          </dd>
        </div>
      </dl>
      <h4>Made for the game</h4>
      <dl>
        <div>
          <dt>Outside</dt>
          <dd>{FRONT[designOf(building)?.evidence ?? 'type']}</dd>
        </div>
        <div>
          <dt>Inside</dt>
          <dd>
            {building.interior
              ? 'Rooms, people, and timetables are invented. This is not a floor plan.'
              : 'Not shown.'}
          </dd>
        </div>
      </dl>
      <p className="field-hint">
        OwlWorld is not run by the university. For opening hours and visits, ask the university.
      </p>
    </details>
  );
}
