import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { clamp } from '../../shared/core/math';
import { activeEvents } from '../../shared/env/events';
import { describeTrip, planTrip, type Step } from '../../shared/nav/directions';
import type { Point } from '../../shared/nav/grid';
import { floorAt, walkOutside, type RouteLeg, type Waypoint as Spot } from '../../shared/nav/route';
import {
  buildingOf,
  campusOf,
  CAMPUS_IDS,
  getCampus,
  getPlaces,
  isOutdoors,
  placeAt,
  type Place,
} from '../../shared/world/campus';
import { getInterior } from '../../shared/world/interiors';
import { insideRing } from '../../shared/world/polygon';
import type { Building, CampusId, ZoneId } from '../../shared/world/types';
import { isZoneId } from '../../shared/world/zones';
import { getClient } from '../game/client/GameClient';
import { campusPoint } from '../game/client/navigation';
import { useGameStore, type Waypoint } from '../state/store';
import { BuildingFacts } from './BuildingFacts';
import { useTicker } from './moment';
import { Icon, type IconName } from './icons';
import { Button, Dialog } from './kit';
import { ShuttleTimes, useShuttles } from './Shuttles';
import { getFleet } from '../../shared/traffic/fleet';
import {
  CATEGORY_COLOR,
  CATEGORY_NAME,
  paintCampusMap,
  paintInteriorMap,
  streetNames,
} from './mapArt';

/** Metres walked in a second at an ordinary pace, for the time shown with each route. */
const PACE = 1.5;
const minutes = (metres: number): string => {
  const total = Math.max(1, Math.round(metres / PACE / 60));
  return `${total} minute${total === 1 ? '' : 's'}`;
};

interface View {
  x: number;
  z: number;
  /** Pixels in a metre. */
  scale: number;
  /** Clockwise turn of the sheet, in radians. */
  turn: number;
}

/** The size of an element, kept up to date. */
function useSize(): [React.RefObject<HTMLDivElement | null>, { w: number; h: number }] {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 720, h: 540 });
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = (): void => {
      const box = node.getBoundingClientRect();
      if (box.width > 0 && box.height > 0) setSize({ w: box.width, h: box.height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, size];
}

/** A sheet that can be dragged, zoomed, and turned, with a painted base and drawn-on marks. */
function Sheet({
  view,
  range,
  setView,
  paint,
  label,
  testId,
  onPick,
  onLocate,
  children,
}: {
  view: View;
  range: [number, number];
  setView: (change: (current: View) => View) => void;
  paint: (ctx: CanvasRenderingContext2D, scale: number) => void;
  label: string;
  testId: string;
  onPick: (at: Point) => void;
  onLocate?: () => void;
  children: (project: (x: number, z: number) => Point, size: { w: number; h: number }) => ReactNode;
}) {
  const [frame, size] = useSize();
  const paper = useRef<HTMLCanvasElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const [cos, sin] = [Math.cos(view.turn), Math.sin(view.turn)];

  useEffect(() => {
    const node = paper.current;
    const ctx = node?.getContext('2d');
    if (!node || !ctx) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    node.width = Math.round(size.w * ratio);
    node.height = Math.round(size.h * ratio);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.translate(node.width / 2, node.height / 2);
    ctx.rotate(view.turn);
    ctx.scale(view.scale * ratio, view.scale * ratio);
    ctx.translate(-view.x, -view.z);
    paint(ctx, view.scale);
  }, [paint, size, view]);

  const project = (x: number, z: number): Point => {
    const [dx, dz] = [(x - view.x) * view.scale, (z - view.z) * view.scale];
    return [size.w / 2 + dx * cos - dz * sin, size.h / 2 + dx * sin + dz * cos];
  };
  const toWorld = (event: { clientX: number; clientY: number }): Point => {
    const box = svg.current?.getBoundingClientRect();
    const px = event.clientX - (box?.left ?? 0) - size.w / 2;
    const py = event.clientY - (box?.top ?? 0) - size.h / 2;
    return [
      view.x + (px * cos + py * sin) / view.scale,
      view.z + (-px * sin + py * cos) / view.scale,
    ];
  };
  const zoom = (factor: number, about?: Point): void =>
    setView((current) => {
      const scale = clamp(current.scale * factor, range[0], range[1]);
      const k = 1 - current.scale / scale;
      return about
        ? {
            ...current,
            scale,
            x: current.x + (about[0] - current.x) * k,
            z: current.z + (about[1] - current.z) * k,
          }
        : { ...current, scale };
    });
  const onMove = (event: PointerEvent<SVGSVGElement>): void => {
    const from = drag.current;
    if (!from) return;
    const dx = event.clientX - from.x;
    const dy = event.clientY - from.y;
    if (!from.moved && Math.hypot(dx, dy) < 5) return;
    drag.current = { x: event.clientX, y: event.clientY, moved: true };
    setView((current) => ({
      ...current,
      x: current.x - (dx * cos + dy * sin) / current.scale,
      z: current.z - (-dx * sin + dy * cos) / current.scale,
    }));
  };
  const nudge = 60 / view.scale;
  const step = (dx: number, dy: number): void =>
    setView((current) => ({
      ...current,
      x: current.x + (dx * cos + dy * sin) * nudge,
      z: current.z + (-dx * sin + dy * cos) * nudge,
    }));
  return (
    <div className="map-paper" ref={frame}>
      <canvas ref={paper} aria-hidden="true" />
      <svg
        ref={svg}
        viewBox={`0 0 ${size.w} ${size.h}`}
        role="img"
        aria-label={label}
        data-testid={testId}
        tabIndex={0}
        onKeyDown={(event) => {
          const move = {
            ArrowUp: [0, -1],
            ArrowDown: [0, 1],
            ArrowLeft: [-1, 0],
            ArrowRight: [1, 0],
          }[event.key];
          if (move) step(move[0], move[1]);
          else if (event.key === '+' || event.key === '=') zoom(1.3);
          else if (event.key === '-') zoom(1 / 1.3);
          else return;
          event.preventDefault();
        }}
        onWheel={(event) => zoom(event.deltaY < 0 ? 1.18 : 1 / 1.18, toWorld(event))}
        onPointerDown={(event) => {
          drag.current = { x: event.clientX, y: event.clientY, moved: false };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={onMove}
        onPointerCancel={() => (drag.current = null)}
        onPointerUp={(event) => {
          const from = drag.current;
          drag.current = null;
          if (from && !from.moved) onPick(toWorld(event));
        }}
      >
        {children(project, size)}
      </svg>
      <div className="map-zoom" role="group" aria-label="Map view">
        <button
          type="button"
          className="icon-button"
          aria-label="Zoom in"
          onClick={() => zoom(1.5)}
        >
          <Icon name="plus" />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="Zoom out"
          onClick={() => zoom(1 / 1.5)}
        >
          <Icon name="minus" />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="Turn the map"
          onClick={() => setView((current) => ({ ...current, turn: current.turn + Math.PI / 4 }))}
        >
          <Icon name="turn" />
        </button>
      </div>
      {onLocate && (
        <button
          type="button"
          className="icon-button map-locate"
          aria-label="Show where I am"
          onClick={onLocate}
        >
          <Icon name="target" />
        </button>
      )}
      <button
        type="button"
        className="map-compass"
        aria-label="North up"
        style={{ rotate: `${view.turn}rad` }}
        onClick={() => setView((current) => ({ ...current, turn: 0 }))}
      >
        N
      </button>
      <ScaleBar scale={view.scale} />
    </div>
  );
}

function ScaleBar({ scale }: { scale: number }) {
  const metres = [2, 5, 10, 20, 50, 100, 200, 500].find((step) => step * scale > 60) ?? 1000;
  return (
    <span className="map-scale" style={{ width: metres * scale }}>
      {metres} m
    </span>
  );
}

/** Splits a long name over short lines. */
const wrap = (name: string): string[] =>
  name.split(' ').reduce<string[]>((lines, word) => {
    const last = lines[lines.length - 1];
    if (last !== undefined && `${last} ${word}`.length <= 16)
      lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
    return lines;
  }, []);

/** Keeps the names that fit without touching, the important ones first. */
function fitLabels<T extends { at: Point; w: number; h: number }>(
  items: T[],
  { w, h }: { w: number; h: number },
): T[] {
  const kept: T[] = [];
  for (const item of items) {
    const [x, y] = item.at;
    if (x < 0 || y < 0 || x > w || y > h) continue;
    const clash = kept.some(
      (other) =>
        Math.abs(other.at[0] - x) < (other.w + item.w) / 2 &&
        Math.abs(other.at[1] - y) < (other.h + item.h) / 2,
    );
    if (!clash) kept.push(item);
  }
  return kept;
}

const Goal = ({ at }: { at: Point }) => (
  <g transform={`translate(${at[0]} ${at[1]}) scale(2.2)`}>
    <path d="M0 0c-3.5-4.5-5-6.5-5-9a5 5 0 0 1 10 0c0 2.5-1.5 4.5-5 9z" className="map-goal" />
    <circle cy="-9" r="1.8" fill="#fbf6ea" />
  </g>
);

const Me = ({ at, look, face }: { at: Point; look: number; face: number }) => (
  <g transform={`translate(${at[0]} ${at[1]}) scale(2.4)`} data-testid="map-player">
    <path d="M0 0-7-15a17 17 0 0 1 14 0Z" className="map-cone" transform={`rotate(${look})`} />
    <path d="M0-4.5 3.2 3.6 0 2-3.2 3.6z" className="map-me" transform={`rotate(${face})`} />
  </g>
);

const line = (points: Point[]): string => points.map((point) => point.join(',')).join(' ');
const degrees = (radians: number): number => (radians * 180) / Math.PI;

const startView = (id: CampusId, me: Point | null): View => {
  const { anchors } = getCampus(id);
  const [x, z] = me ?? anchors.spawn;
  return { x, z, scale: 1.1, turn: 0 };
};

type Tab = CampusId | 'inside';

export function CampusMap({ onClose }: { onClose: () => void }) {
  useTicker(250);
  const { progress, waypoint, friends, roster, set, toast } = useGameStore();
  const client = getClient();
  const zone: ZoneId = client?.zone ?? 'kennesaw';
  const home = campusOf(zone);
  const [x, y, z] = client?.position ?? [0, 0, 0];
  const here: Spot = { zone, x, z, floor: floorAt(zone, y) };
  const me = campusPoint(here);

  const [tab, setTab] = useState<Tab>(isOutdoors(zone) ? home : 'inside');
  const [plan, setPlan] = useState<{ zone: ZoneId; floor: number } | null>(
    isOutdoors(zone) ? null : { zone, floor: here.floor },
  );
  const [views, setViews] = useState<Record<CampusId, View>>(() => ({
    kennesaw: startView('kennesaw', home === 'kennesaw' ? me : null),
    marietta: startView('marietta', home === 'marietta' ? me : null),
  }));
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | Place['category']>('all');
  const [selected, setSelected] = useState<string | null>(null);
  const campus: CampusId = tab === 'inside' ? campusOf(plan?.zone ?? zone) : tab;

  const places = useMemo(
    () => CAMPUS_IDS.flatMap((id) => getPlaces(id)).sort((a, b) => a.name.localeCompare(b.name)),
    [],
  );
  const wanted = query.trim().toLowerCase();
  const listed = places.filter(
    (place) =>
      // A search looks on both campuses; the plain list keeps to the one on show.
      (wanted ? place.name.toLowerCase().includes(wanted) : place.campus === campus) &&
      (category === 'all' || place.category === category),
  );
  const chosen = places.find((place) => place.id === selected) ?? null;

  const target = client?.target() ?? null;
  const goal: Spot | null = target;
  const goalKey = goal
    ? `${goal.zone}:${goal.floor}:${Math.round(goal.x)}:${Math.round(goal.z)}`
    : '';
  const hereKey = `${zone}:${here.floor}:${Math.round(x / 4)}:${Math.round(z / 4)}`;
  const trip = useMemo(
    () => (goal ? planTrip(here, goal) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- replanned when either end moves noticeably
    [goalKey, hereKey],
  );
  const away = useMemo(() => {
    if (!chosen) return null;
    const to: Spot = { zone: chosen.campus, x: chosen.goal[0], z: chosen.goal[1], floor: 0 };
    return planTrip(here, to)?.length ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as above
  }, [selected, hereKey]);

  const walkTo = (pin: Omit<Waypoint, 'source'>, source: Waypoint['source'] = 'pin'): void =>
    set({ waypoint: { ...pin, source } });
  const show = (place: Place): void => {
    setSelected(place.id);
    setTab(place.campus);
    setViews((current) => ({
      ...current,
      [place.campus]: {
        ...current[place.campus],
        x: place.x,
        z: place.z,
        scale: Math.max(1.4, current[place.campus].scale),
      },
    }));
  };
  const openPlan = (building: Building): void => {
    if (!building.interior) return;
    const floor = building.interior === zone ? here.floor : 0;
    setPlan({ zone: building.interior, floor });
    setTab('inside');
  };
  const pick = (id: CampusId, at: Point): void => {
    const hit = getPlaces(id).find(
      (place) => place.building && insideRing(place.building.ring, at[0], at[1]),
    );
    if (hit) {
      setSelected(hit.id);
      return;
    }
    const from = id === home ? me : getCampus(id).anchors.spawn;
    const spot = walkOutside(id, from, at)?.at(-1);
    if (!spot || Math.hypot(spot[0] - at[0], spot[1] - at[1]) > 14) {
      toast('info', 'No way there', 'Pick somewhere you can walk to.');
      return;
    }
    setSelected(null);
    walkTo({
      zone: id,
      x: spot[0],
      z: spot[1],
      floor: 0,
      label: placeAt(id, spot[0], spot[1])?.name ?? 'Dropped pin',
    });
  };
  const legs = useMemo(() => trip?.routes.flatMap((route) => route.legs) ?? [], [trip]);
  const steps = useMemo(
    () => (trip && waypoint ? describeTrip(trip, waypoint.label) : []),
    [trip, waypoint],
  );
  const locate = (): void => {
    if (!isOutdoors(zone)) {
      setPlan({ zone, floor: here.floor });
      setTab('inside');
      return;
    }
    setTab(home);
    setViews((current) => ({ ...current, [home]: { ...current[home], x: me[0], z: me[1] } }));
  };
  const sharing = (friends?.friends ?? []).filter((friend) => friend.location && friend.online);
  const look = -degrees(client?.camera.yaw ?? 0);
  const face = -degrees(client?.facing ?? 0);
  const insideName = plan ? (buildingOf(plan.zone)?.name ?? 'Building') : null;

  return (
    <Dialog title="Campus map" size="large" onClose={onClose}>
      <div className="map-layout">
        <div className="map-view">
          <div className="map-tabs" role="group" aria-label="Which map">
            {CAMPUS_IDS.map((id) => (
              <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>
                {getCampus(id).name}
              </button>
            ))}
            {plan && (
              <button
                type="button"
                aria-pressed={tab === 'inside'}
                onClick={() => setTab('inside')}
              >
                {insideName}
              </button>
            )}
          </div>
          {tab === 'inside' && plan ? (
            <FloorPlan
              key={plan.zone}
              zone={plan.zone}
              floor={plan.floor}
              setFloor={(floor) => setPlan({ ...plan, floor })}
              here={plan.zone === zone ? here : null}
              look={look}
              face={face}
              goal={goal}
              legs={legs}
              openDoors={client?.zone === plan.zone ? client.openDoors : NO_DOORS}
              onRoom={(spot, label) => walkTo({ ...spot, label })}
            />
          ) : (
            <Outdoors
              id={campus}
              view={views[campus]}
              setView={(change) =>
                setViews((current) => ({ ...current, [campus]: change(current[campus]) }))
              }
              selected={selected}
              known={progress.places}
              me={campus === home ? me : null}
              look={look}
              face={face}
              legs={legs}
              onLocate={locate}
              goal={goal && campusOf(goal.zone) === campus ? campusPoint(goal) : null}
              sharing={sharing.flatMap((friend) => {
                const { location } = friend;
                if (!location || !isZoneId(location.zone) || campusOf(location.zone) !== campus)
                  return [];
                return [
                  {
                    id: friend.id,
                    name: friend.name,
                    at: campusPoint({ zone: location.zone, x: location.x, z: location.z }),
                  },
                ];
              })}
              now={client?.now() ?? null}
              onPick={(at) => pick(campus, at)}
            />
          )}
          {tab !== 'inside' && (
            <p className="map-legend">
              {(Object.keys(CATEGORY_COLOR) as Building['category'][]).map((key) => (
                <span key={key}>
                  <i style={{ background: CATEGORY_COLOR[key] }} /> {CATEGORY_NAME[key]}
                </span>
              ))}
            </p>
          )}
          <p className="map-credit">
            Map data from OpenStreetMap contributors and Overture Maps Foundation. Room layouts are
            our own and do not show the real floor plans.
          </p>
        </div>
        <div className="map-side">
          {chosen ? (
            <PlaceCard
              place={chosen}
              metres={away}
              elsewhere={chosen.campus !== home}
              onGo={() => {
                walkTo({
                  zone: chosen.campus,
                  x: chosen.goal[0],
                  z: chosen.goal[1],
                  floor: 0,
                  label: chosen.name,
                });
                onClose();
              }}
              onPlan={openPlan}
              onBack={() => setSelected(null)}
            />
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
                {listed.map((place) => (
                  <li key={place.id}>
                    <button type="button" onClick={() => show(place)}>
                      <i
                        style={{
                          background:
                            place.category === 'outdoors'
                              ? '#a9c08c'
                              : CATEGORY_COLOR[place.category],
                        }}
                      />
                      <span>
                        {place.name}
                        {place.campus !== campus && <small> {getCampus(place.campus).name}</small>}
                      </span>
                      {progress.places.includes(place.id) && (
                        <span className="place-known">
                          <Icon name="check" size={16} />
                          <span className="sr-only">Visited</span>
                        </span>
                      )}
                    </button>
                  </li>
                ))}
                {listed.length === 0 && <li className="empty">Nothing by that name.</li>}
              </ul>
            </>
          )}
          {!chosen && !wanted && tab === home && (
            <details className="map-shuttles">
              <summary>Shuttle stops and times</summary>
              <ShuttleTimes
                campus={campus}
                onGo={(stop) => {
                  walkTo({
                    zone: campus,
                    x: stop.x,
                    z: stop.z,
                    floor: 0,
                    label: `${stop.name} shuttle stop`,
                  });
                  onClose();
                }}
              />
            </details>
          )}
          {waypoint && (
            <div className="row place-heading">
              <span>
                Heading to <strong>{waypoint.label}</strong>
                {trip && (
                  <small>
                    {' '}
                    {Math.round(trip.length)} m, {minutes(trip.length)}
                  </small>
                )}
              </span>
              <Button kind="quiet" onClick={() => set({ waypoint: null })}>
                Clear
              </Button>
            </div>
          )}
          {steps.length > 0 && <Directions steps={steps} />}
          {sharing.length > 0 && (
            <div className="map-friends">
              <h3>Friends sharing where they are</h3>
              {sharing.map((friend) => (
                <Button
                  key={friend.id}
                  kind="quiet"
                  onClick={() => {
                    const { location } = friend;
                    if (!location || !isZoneId(location.zone)) return;
                    walkTo(
                      {
                        zone: location.zone,
                        x: location.x,
                        z: location.z,
                        floor: floorAt(location.zone, location.y),
                        label: roster[friend.id]?.name ?? friend.name,
                      },
                      'friend',
                    );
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

const NO_DOORS: ReadonlySet<string> = new Set();

const STEP_ICON: Record<Step['kind'], IconName> = {
  ahead: 'ahead',
  left: 'left',
  right: 'right',
  up: 'stairs',
  down: 'stairs',
  in: 'door',
  out: 'door',
  shuttle: 'bus',
  arrive: 'pin',
};

function Directions({ steps }: { steps: Step[] }) {
  return (
    <div className="map-steps">
      <h3 id="directions">Directions</h3>
      <ol aria-labelledby="directions">
        {steps.map((step, i) => (
          <li key={`${i}:${step.text}`}>
            <Icon name={STEP_ICON[step.kind]} size={16} />
            <span>{step.text}</span>
            {step.metres >= 1 && <small>{Math.round(step.metres)} m</small>}
          </li>
        ))}
      </ol>
    </div>
  );
}

function PlaceCard({
  place,
  metres,
  elsewhere,
  onGo,
  onPlan,
  onBack,
}: {
  place: Place;
  metres: number | null;
  elsewhere: boolean;
  onGo: () => void;
  onPlan: (building: Building) => void;
  onBack: () => void;
}) {
  const { building } = place;
  return (
    <article className="place-card">
      <h3>{place.name}</h3>
      <p>
        {place.category === 'outdoors' ? 'Outdoors' : CATEGORY_NAME[place.category]}
        {building && `, ${building.floors} floor${building.floors === 1 ? '' : 's'}`},{' '}
        {getCampus(place.campus).name}
      </p>
      {building && (
        <p className="field-hint">
          {building.interior
            ? 'You can go inside.'
            : (building.closed ?? 'You can walk around it, but not inside.')}
        </p>
      )}
      {metres !== null && (
        <p>
          {elsewhere
            ? `${Math.round(metres)} m on foot, ${minutes(metres)}, with a shuttle ride between the campuses.`
            : `${Math.round(metres)} m away, ${minutes(metres)} on foot.`}
        </p>
      )}
      {building && <BuildingFacts building={building} />}
      <div className="row">
        <Button kind="primary" icon="pin" onClick={onGo}>
          Take me there
        </Button>
        {building?.interior && <Button onClick={() => onPlan(building)}>Floors and rooms</Button>}
        <Button kind="quiet" onClick={onBack}>
          All places
        </Button>
      </div>
    </article>
  );
}

function Outdoors({
  id,
  view,
  setView,
  selected,
  known,
  me,
  look,
  face,
  legs,
  goal,
  sharing,
  now,
  onPick,
  onLocate,
}: {
  id: CampusId;
  view: View;
  setView: (change: (current: View) => View) => void;
  selected: string | null;
  known: string[];
  me: Point | null;
  look: number;
  face: number;
  legs: RouteLeg[];
  goal: Point | null;
  sharing: { id: string; name: string; at: Point }[];
  now: number | null;
  onPick: (at: Point) => void;
  onLocate: () => void;
}) {
  const campus = getCampus(id);
  const streets = useMemo(() => streetNames(id), [id]);
  const paint = useMemo(
    () => (ctx: CanvasRenderingContext2D, scale: number) => paintCampusMap(ctx, id, scale),
    [id],
  );
  const events = now === null ? [] : activeEvents(now).filter((event) => event.campus === id);
  const { shuttle } = campus.anchors;
  const { stops } = getFleet(id);
  const buses = useShuttles(id)?.buses ?? [];
  return (
    <Sheet
      view={view}
      range={[0.3, 6]}
      setView={setView}
      paint={paint}
      label={`Map of the ${campus.name}. Use the list to choose a destination.`}
      testId="campus-map"
      onPick={onPick}
      onLocate={onLocate}
    >
      {(project, size) => {
        const labels = fitLabels(
          getPlaces(id)
            .map((place) => {
              const lines = wrap(place.name);
              const { bounds } = place.building ?? {};
              const area = bounds ? (bounds.maxX - bounds.minX) * (bounds.maxZ - bounds.minZ) : 900;
              return {
                place,
                lines,
                at: project(place.x, place.z),
                w: Math.max(...lines.map((text) => text.length)) * 6.6 + 6,
                h: lines.length * 13 + 5,
                rank:
                  place.id === selected ? Infinity : area + (known.includes(place.id) ? 600 : 0),
              };
            })
            .sort((a, b) => b.rank - a.rank),
          size,
        );
        const roads = fitLabels(
          streets
            .filter((street) => street.length * view.scale > street.name.length * 6.2 + 12)
            .map((street) => {
              const wide = street.name.length * 6;
              const angle = street.angle + view.turn;
              return {
                ...street,
                at: project(street.x, street.z),
                w: Math.abs(Math.cos(angle)) * wide + 14,
                h: Math.abs(Math.sin(angle)) * wide + 14,
                tilt: Math.cos(angle) < 0 ? angle + Math.PI : angle,
              };
            }),
          size,
        );
        return (
          <>
            {roads.map((road) => (
              <text
                key={road.name}
                className="map-street"
                transform={`translate(${road.at[0]} ${road.at[1]}) rotate(${degrees(road.tilt)})`}
                dy="0.32em"
              >
                {road.name}
              </text>
            ))}
            {view.scale > 0.55 &&
              campus.lots.map((lot) => {
                const at = project(...lot.center);
                return (
                  <g key={lot.center.join()} transform={`translate(${at[0]} ${at[1]})`}>
                    <rect x="-7" y="-7" width="14" height="14" rx="3" className="map-parking" />
                    <text className="map-parking-letter" dy="0.36em">
                      P
                    </text>
                    <title>{lot.name ?? 'Parking'}</title>
                  </g>
                );
              })}
            {legs
              .filter((leg) => leg.zone === id)
              .map((leg) => (
                <polyline
                  key={leg.points[0].join()}
                  points={line(leg.points.map(([px, pz]) => project(px, pz)))}
                  className="map-route"
                />
              ))}
            {stops.map((stop) => {
              const [sx, sy] = project(stop.x, stop.z);
              return (
                <g key={stop.id} transform={`translate(${sx} ${sy})`}>
                  <circle r="6" className="map-stop" />
                  <circle r="2" className="map-stop-dot" />
                  <title>{`Shuttle stop: ${stop.name}`}</title>
                </g>
              );
            })}
            {buses.map((bus) => {
              const [bx, by] = project(bus.x, bus.z);
              return (
                <g key={bus.vehicle} transform={`translate(${bx} ${by})`} className="map-bus">
                  <rect x="-9" y="-6" width="18" height="12" rx="3" />
                  <path d="M-6-3h12v3.5h-12zM-5 4h2M3 4h2" />
                  <title>Campus shuttle</title>
                </g>
              );
            })}
            {labels.map(({ place, lines, at }) => (
              <text
                key={place.id}
                className={`map-label ${place.category === 'outdoors' ? 'is-area' : ''} ${known.includes(place.id) ? 'is-known' : ''} ${selected === place.id ? 'is-selected' : ''}`}
              >
                {lines.map((text, i) => (
                  <tspan
                    key={text}
                    x={at[0]}
                    y={at[1] + (i - (lines.length - 1) / 2) * 13}
                    dy="0.35em"
                  >
                    {text}
                  </tspan>
                ))}
              </text>
            ))}
            <g
              transform={`translate(${project(shuttle.x, shuttle.z).join(' ')})`}
              data-testid="map-shuttle"
            >
              <rect x="-10" y="-10" width="20" height="20" rx="5" className="map-shuttle" />
              <path
                d="M-5-5h10v8h-10zM-3.4 5a1.2 1.2 0 1 0 .01 0M3.4 5a1.2 1.2 0 1 0 .01 0"
                className="map-shuttle-mark"
              />
              <title>Shuttle stop</title>
            </g>
            {events.map((event) => (
              <g
                key={event.id}
                transform={`translate(${project(...event.marker).join(' ')}) scale(2)`}
              >
                <path d="M-4-5h8v6l-4 4-4-4z" className="map-event" />
                <title>{event.name}</title>
              </g>
            ))}
            {sharing.map((friend) => (
              <g key={friend.id} transform={`translate(${project(...friend.at).join(' ')})`}>
                <circle r="6" className="map-friend" />
                <text y="-10" className="map-friend-name">
                  {friend.name}
                </text>
              </g>
            ))}
            {goal && <Goal at={project(...goal)} />}
            {me && (
              <Me
                at={project(...me)}
                look={look + degrees(view.turn)}
                face={face + degrees(view.turn)}
              />
            )}
          </>
        );
      }}
    </Sheet>
  );
}

function FloorPlan({
  zone,
  floor,
  setFloor,
  here,
  look,
  face,
  goal,
  legs,
  openDoors,
  onRoom,
}: {
  zone: ZoneId;
  floor: number;
  setFloor: (floor: number) => void;
  here: Spot | null;
  look: number;
  face: number;
  goal: Spot | null;
  legs: RouteLeg[];
  openDoors: ReadonlySet<string>;
  onRoom: (spot: Spot, label: string) => void;
}) {
  const interior = getInterior(zone);
  const { minX, maxX, minZ, maxZ } = interior.bounds;
  const [view, setView] = useState<View>(() => ({
    x: (minX + maxX) / 2,
    z: (minZ + maxZ) / 2,
    scale: Math.min(640 / (maxX - minX + 6), 440 / (maxZ - minZ + 6)),
    turn: 0,
  }));
  const paint = useMemo(
    () => (ctx: CanvasRenderingContext2D) => paintInteriorMap(ctx, zone, floor, openDoors),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- doors only repaint with the ticker
    [zone, floor, openDoors.size],
  );
  const rooms = interior.rooms.filter(
    (room) => room.floor === floor && !room.locked && room.kind !== 'corridor',
  );
  return (
    <>
      {interior.floors > 1 && (
        <div className="map-floors" role="group" aria-label="Floor">
          {Array.from({ length: interior.floors }, (_, i) => (
            <button key={i} type="button" aria-pressed={i === floor} onClick={() => setFloor(i)}>
              {`Floor ${i + 1}`}
            </button>
          ))}
        </div>
      )}
      <Sheet
        view={view}
        range={[2, 40]}
        setView={(change) => setView(change)}
        paint={paint}
        label={`Floor ${floor + 1} of ${interior.name}`}
        testId="floor-plan"
        onPick={([px, pz]) => {
          const room = rooms.find((candidate) =>
            candidate.patches.some(
              (area) => px > area.minX && px < area.maxX && pz > area.minZ && pz < area.maxZ,
            ),
          );
          if (!room) return;
          const door = interior.doors.find(
            (candidate) => candidate.floor === floor && candidate.room === room.index,
          );
          // The middle of a room may hold a table, so the way there ends at its door.
          const [gx, gz] = door ? [door.x, door.z] : room.center;
          onRoom({ zone, x: gx, z: gz, floor }, room.name);
        }}
      >
        {(project, size) => (
          <>
            {legs
              .filter((leg) => leg.zone === zone && leg.floor === floor)
              .map((leg, i) => (
                <polyline
                  key={`${i}:${leg.points[0].join()}`}
                  points={line(leg.points.map(([px, pz]) => project(px, pz)))}
                  className="map-route"
                />
              ))}
            {fitLabels(
              rooms.map((room) => {
                const lines = wrap(room.name);
                return {
                  room,
                  lines,
                  at: project(...room.center),
                  w: Math.max(...lines.map((text) => text.length)) * 6.2 + 4,
                  h: lines.length * 12 + 4,
                };
              }),
              size,
            ).map(({ room, lines, at }) => (
              <text key={room.index} className="map-label is-area">
                {lines.map((text, i) => (
                  <tspan
                    key={text}
                    x={at[0]}
                    y={at[1] + (i - (lines.length - 1) / 2) * 12}
                    dy="0.35em"
                  >
                    {text}
                  </tspan>
                ))}
              </text>
            ))}
            {goal?.zone === zone && goal.floor === floor && <Goal at={project(goal.x, goal.z)} />}
            {here?.floor === floor && (
              <Me
                at={project(here.x, here.z)}
                look={look + degrees(view.turn)}
                face={face + degrees(view.turn)}
              />
            )}
          </>
        )}
      </Sheet>
    </>
  );
}
