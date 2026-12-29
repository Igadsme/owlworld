import { useEffect, useMemo, useRef, useState } from 'react';
import { clamp } from '../../shared/core/math';
import { activeEvents } from '../../shared/env/events';
import { getNavGrid, type Point } from '../../shared/nav/grid';
import { AREAS, BUILDINGS, CAMPUS_BOUNDS, doorPoint, placeAt } from '../../shared/world/campus';
import type { Building } from '../../shared/world/types';
import { isZoneId } from '../../shared/world/zones';
import { getClient } from '../game/client/GameClient';
import { campusPoint, planRoute } from '../game/client/navigation';
import { useGameStore, type Waypoint } from '../state/store';
import { useTicker } from './Hud';
import { Icon } from './icons';
import { Button, Dialog } from './kit';
import { CATEGORY_COLOR, CATEGORY_NAME, paintCampusMap } from './mapArt';

interface Place {
  id: string;
  name: string;
  blurb: string;
  x: number;
  z: number;
  /** Where to walk to. */
  goal: Point;
  category: Building['category'] | 'outdoors';
  enterable: boolean;
  approximate: boolean;
}

const PLACES: Place[] = [
  ...BUILDINGS.map((building) => ({
    id: building.id,
    name: building.name,
    blurb: building.blurb,
    x: building.x,
    z: building.z,
    goal: doorPoint(building, 1.4),
    category: building.category,
    enterable: Boolean(building.interior),
    approximate: building.provenance === 'approximated',
  })),
  ...AREAS.map((area) => ({
    id: area.id,
    name: area.name,
    blurb: area.blurb,
    x: (area.minX + area.maxX) / 2,
    z: (area.minZ + area.maxZ) / 2,
    goal: [(area.minX + area.maxX) / 2, (area.minZ + area.maxZ) / 2] as Point,
    category: 'outdoors' as const,
    enterable: false,
    approximate: area.provenance === 'approximated',
  })),
].sort((a, b) => a.name.localeCompare(b.name));

const { minX, maxX, minZ, maxZ } = CAMPUS_BOUNDS;
const WIDTH = maxX - minX;
const HEIGHT = maxZ - minZ;

export function CampusMap({ onClose }: { onClose: () => void }) {
  useTicker(250);
  const { progress, waypoint, friends, roster, set, toast } = useGameStore();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | Place['category']>('all');
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState({ x: 0, z: 0, zoom: 1 });
  const paper = useRef<HTMLCanvasElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const client = getClient();

  useEffect(() => {
    const ctx = paper.current?.getContext('2d');
    if (!paper.current || !ctx) return;
    const res = 6;
    paper.current.width = WIDTH * res;
    paper.current.height = HEIGHT * res;
    ctx.setTransform(res, 0, 0, res, -minX * res, -minZ * res);
    paintCampusMap(ctx);
  }, []);

  const places = useMemo(
    () =>
      PLACES.filter(
        (place) =>
          (category === 'all' || place.category === category) &&
          place.name.toLowerCase().includes(query.trim().toLowerCase()),
      ),
    [query, category],
  );
  const chosen = PLACES.find((place) => place.id === selected) ?? null;

  const me: Point = client
    ? client.zone === 'campus'
      ? [client.position[0], client.position[2]]
      : campusPoint({ zone: client.zone, x: 0, z: 0 })
    : [0, 0];
  const target = client?.target() ?? null;
  const goal = target ? campusPoint(target) : null;
  // The route is planned from the campus side even while indoors, so the whole trip is visible.
  const goalKey = goal ? `${goal[0].toFixed(0)},${goal[1].toFixed(0)}` : '';
  const meKey = `${Math.round(me[0] / 3)},${Math.round(me[1] / 3)}`;
  const route = useMemo(() => {
    if (!goalKey) return null;
    return planRoute('campus', me, {
      zone: 'campus',
      x: (goal as Point)[0],
      z: (goal as Point)[1],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- replanned when either end moves noticeably
  }, [goalKey, meKey]);

  const walkTo = (pin: Omit<Waypoint, 'source'>): void => {
    set({ waypoint: { ...pin, source: 'pin' } });
  };
  const toWorld = (clientX: number, clientY: number): Point | null => {
    const node = svg.current;
    const matrix = node?.getScreenCTM();
    if (!node || !matrix) return null;
    const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return [point.x, point.y];
  };
  const dropPin = ([x, z]: Point): void => {
    const spot = getNavGrid('campus').findPath(me, [x, z])?.at(-1);
    if (!spot || Math.hypot(spot[0] - x, spot[1] - z) > 12) {
      toast('info', 'No way there', 'Pick somewhere you can walk to.');
      return;
    }
    setSelected(null);
    walkTo({
      zone: 'campus',
      x: spot[0],
      z: spot[1],
      label: placeAt(spot[0], spot[1])?.name ?? 'Dropped pin',
    });
  };
  const zoomBy = (factor: number): void =>
    setView((current) => {
      const zoom = clamp(current.zoom * factor, 1, 5);
      const reach = [(WIDTH / 2) * (1 - 1 / zoom), (HEIGHT / 2) * (1 - 1 / zoom)];
      return {
        zoom,
        x: clamp(current.x, -reach[0], reach[0]),
        z: clamp(current.z, -reach[1], reach[1]),
      };
    });
  const box = { w: WIDTH / view.zoom, h: HEIGHT / view.zoom };
  const scale = 1 / Math.sqrt(view.zoom);
  const events = client ? activeEvents(client.now()) : [];
  const shared = (friends?.friends ?? []).filter((friend) => friend.location && friend.online);

  return (
    <Dialog title="Campus map" size="large" tone="map" onClose={onClose}>
      <div className="map-layout">
        <div className="map-view">
          <div className="map-paper" style={{ aspectRatio: `${WIDTH} / ${HEIGHT}` }}>
            <canvas
              ref={paper}
              aria-hidden="true"
              style={{
                transform: `scale(${view.zoom}) translate(${(-view.x / WIDTH) * 100}%, ${(-view.z / HEIGHT) * 100}%)`,
              }}
            />
            <svg
              ref={svg}
              viewBox={`${view.x - box.w / 2} ${view.z - box.h / 2} ${box.w} ${box.h}`}
              role="img"
              aria-label="Map of campus. Use the list to choose a destination."
              data-testid="campus-map"
              onWheel={(event) => zoomBy(event.deltaY < 0 ? 1.2 : 1 / 1.2)}
              onPointerDown={(event) => {
                drag.current = { x: event.clientX, y: event.clientY, moved: false };
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={(event) => {
                const from = drag.current;
                if (!from) return;
                const dx = event.clientX - from.x;
                const dy = event.clientY - from.y;
                if (!from.moved && Math.hypot(dx, dy) < 5) return;
                const k = box.w / event.currentTarget.getBoundingClientRect().width;
                drag.current = { x: event.clientX, y: event.clientY, moved: true };
                setView((current) => {
                  const reach = [(WIDTH - box.w) / 2, (HEIGHT - box.h) / 2];
                  return {
                    ...current,
                    x: clamp(current.x - dx * k, -reach[0], reach[0]),
                    z: clamp(current.z - dy * k, -reach[1], reach[1]),
                  };
                });
              }}
              onPointerUp={(event) => {
                const from = drag.current;
                drag.current = null;
                const at = from && !from.moved ? toWorld(event.clientX, event.clientY) : null;
                if (!at) return;
                const hit = PLACES.find((place) => {
                  const building = BUILDINGS.find((candidate) => candidate.id === place.id);
                  return (
                    building &&
                    Math.abs(at[0] - building.x) < building.width / 2 &&
                    Math.abs(at[1] - building.z) < building.depth / 2
                  );
                });
                if (hit) setSelected(hit.id);
                else dropPin(at);
              }}
            >
              {route && (
                <polyline
                  points={route.points.map((point) => point.join(',')).join(' ')}
                  className="map-route"
                  style={{ strokeWidth: 2.2 * scale }}
                />
              )}
              {events.map((event) => (
                <g
                  key={event.id}
                  transform={`translate(${event.marker[0]} ${event.marker[1]}) scale(${scale})`}
                >
                  <path d="M-4-5h8v6l-4 4-4-4z" className="map-event" />
                  <title>{event.name}</title>
                </g>
              ))}
              {PLACES.map((place) => {
                const known = progress.places.includes(place.id);
                const small = place.category === 'outdoors';
                return (
                  <text
                    key={place.id}
                    x={place.x}
                    y={place.z}
                    className={`map-label ${small ? 'is-area' : ''} ${known ? 'is-known' : ''} ${selected === place.id ? 'is-selected' : ''}`}
                    fontSize={(small ? 4.3 : 4.8) * scale}
                  >
                    {place.name
                      .split(' ')
                      .reduce<string[]>((lines, word) => {
                        const last = lines[lines.length - 1];
                        if (last !== undefined && `${last} ${word}`.length <= 12)
                          lines[lines.length - 1] = `${last} ${word}`;
                        else lines.push(word);
                        return lines;
                      }, [])
                      .map((line, i, lines) => (
                        <tspan
                          key={line}
                          x={place.x}
                          dy={i === 0 ? `${-(lines.length - 1) * 0.5 + 0.35}em` : '1em'}
                        >
                          {line}
                        </tspan>
                      ))}
                  </text>
                );
              })}
              {shared.map((friend) => {
                const { location } = friend;
                if (!location || !isZoneId(location.zone)) return null;
                const [x, z] = campusPoint({ zone: location.zone, x: location.x, z: location.z });
                return (
                  <g key={friend.id} transform={`translate(${x} ${z}) scale(${scale})`}>
                    <circle r="2.6" className="map-friend" />
                    <text y="-4" className="map-friend-name">
                      {friend.name}
                    </text>
                  </g>
                );
              })}
              {goal && (
                <g transform={`translate(${goal[0]} ${goal[1]}) scale(${scale})`}>
                  <path
                    d="M0 0c-3.5-4.5-5-6.5-5-9a5 5 0 0 1 10 0c0 2.5-1.5 4.5-5 9z"
                    className="map-goal"
                  />
                  <circle cy="-9" r="1.8" fill="#fbf6ea" />
                </g>
              )}
              <g
                transform={`translate(${me[0]} ${me[1]}) scale(${scale})`}
                data-testid="map-player"
              >
                <path
                  d="M0 0-7-15a17 17 0 0 1 14 0Z"
                  className="map-cone"
                  transform={`rotate(${(-(client?.camera.yaw ?? 0) * 180) / Math.PI})`}
                />
                <path
                  d="M0-4.5 3.2 3.6 0 2-3.2 3.6z"
                  className="map-me"
                  transform={`rotate(${(-(client?.facing ?? 0) * 180) / Math.PI})`}
                />
              </g>
            </svg>
            <div className="map-zoom" role="group" aria-label="Zoom">
              <button
                type="button"
                className="icon-button"
                aria-label="Zoom in"
                onClick={() => zoomBy(1.4)}
              >
                <Icon name="plus" />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label="Zoom out"
                onClick={() => zoomBy(1 / 1.4)}
              >
                <Icon name="minus" />
              </button>
            </div>
            <span className="map-compass" aria-hidden="true">
              N
            </span>
          </div>
          <p className="map-legend">
            {(Object.keys(CATEGORY_COLOR) as Building['category'][]).map((key) => (
              <span key={key}>
                <i style={{ background: CATEGORY_COLOR[key] }} /> {CATEGORY_NAME[key]}
              </span>
            ))}
          </p>
        </div>
        <div className="map-side">
          {chosen ? (
            <article className="place-card">
              <h3>{chosen.name}</h3>
              <p>{chosen.blurb}</p>
              <p className="field-hint">
                {chosen.enterable ? 'You can go inside. ' : ''}
                {chosen.approximate
                  ? 'Position loosely based on a real campus.'
                  : 'Invented for OwlWorld.'}
              </p>
              <div className="row">
                <Button
                  kind="primary"
                  icon="pin"
                  onClick={() => {
                    walkTo({
                      zone: 'campus',
                      x: chosen.goal[0],
                      z: chosen.goal[1],
                      label: chosen.name,
                    });
                    onClose();
                  }}
                >
                  Take me there
                </Button>
                <Button kind="quiet" onClick={() => setSelected(null)}>
                  All places
                </Button>
              </div>
            </article>
          ) : (
            <>
              <label className="search">
                <Icon name="search" size={18} />
                <span className="sr-only">Find a place</span>
                <input
                  type="search"
                  value={query}
                  placeholder="Find a place"
                  data-autofocus
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <label className="sr-only" htmlFor="map-category">
                Kind of place
              </label>
              <select
                id="map-category"
                value={category}
                onChange={(event) => setCategory(event.target.value as typeof category)}
              >
                <option value="all">Every kind of place</option>
                {(Object.keys(CATEGORY_NAME) as Building['category'][]).map((key) => (
                  <option key={key} value={key}>
                    {CATEGORY_NAME[key]}
                  </option>
                ))}
                <option value="outdoors">Outdoors</option>
              </select>
              <ul className="place-list">
                {places.map((place) => (
                  <li key={place.id}>
                    <button type="button" onClick={() => setSelected(place.id)}>
                      <i
                        style={{
                          background:
                            place.category === 'outdoors'
                              ? '#9db67c'
                              : CATEGORY_COLOR[place.category],
                        }}
                      />
                      <span>{place.name}</span>
                      {progress.places.includes(place.id) && (
                        <span className="place-known">
                          <Icon name="check" size={16} />
                          <span className="sr-only">Visited</span>
                        </span>
                      )}
                    </button>
                  </li>
                ))}
                {places.length === 0 && <li className="empty">Nothing by that name.</li>}
              </ul>
            </>
          )}
          {waypoint && (
            <div className="row place-heading">
              <span>
                Heading to <strong>{waypoint.label}</strong>
              </span>
              <Button kind="quiet" onClick={() => set({ waypoint: null })}>
                Clear
              </Button>
            </div>
          )}
          {shared.length > 0 && (
            <div className="map-friends">
              <h3>Friends sharing where they are</h3>
              {shared.map((friend) => (
                <Button
                  key={friend.id}
                  kind="quiet"
                  onClick={() => {
                    const { location } = friend;
                    if (!location || !isZoneId(location.zone)) return;
                    set({
                      waypoint: {
                        zone: location.zone,
                        x: location.x,
                        z: location.z,
                        label: roster[friend.id]?.name ?? friend.name,
                        source: 'friend',
                      },
                    });
                    onClose();
                  }}
                >
                  {`Walk to ${friend.name}`}
                </Button>
              ))}
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}
