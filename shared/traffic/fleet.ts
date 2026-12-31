import { getCampus, onRoad } from '../world/campus';
import type { CampusId, Point } from '../world/types';
import { buildLane, laneAt, nearestOnLane, type Lane } from './lanes';
import { VEHICLES, type VehicleKind } from './kinds';

/**
 * Which vehicles exist, where they drive, and where the shuttle stops. The routes, their names, and
 * the timetable are our own. They follow real roads but not any real service.
 */
export interface Stop {
  id: string;
  name: string;
  /** Distance along the shuttle's lane. */
  s: number;
  /** Where people wait. */
  x: number;
  z: number;
  /** Faces the road. */
  facing: number;
}

export interface Signal {
  id: string;
  x: number;
  z: number;
  /** Directions of travel that share the first green, as an angle. The cross street gets the second. */
  axis: number;
  /** Seconds this signal runs behind the others, so greens follow each other down the road. */
  shift: number;
}

export interface Vehicle {
  /** Position in the fleet; also its number on the wire. */
  index: number;
  kind: VehicleKind;
  /** Seeded paint. */
  paint: number;
  /** Lane it drives by itself. */
  lane?: number;
  /** Where on the lane it starts. */
  start?: number;
  /** Where it waits for a driver. */
  home?: { x: number; z: number; yaw: number };
}

export interface Fleet {
  campus: CampusId;
  lanes: Lane[];
  vehicles: Vehicle[];
  stops: Stop[];
  signals: Signal[];
  /** Places on a lane where everyone stops for a moment, by lane. */
  halts: number[][];
}

interface Plan {
  lanes: {
    through: Point[];
    loop: boolean;
    speed: number;
    cars: number;
    shuttles?: number;
    /** Where a wall stands so close that everyone keeps to the middle. */
    tight?: Point;
  }[];
  /** On the first lane, in the order they are reached. */
  stops: { id: string; name: string; at: Point }[];
  signals: { id: string; at: Point; axis: number; shift: number }[];
  halts: Point[];
  /** Waiting for whoever wants them. */
  parked: { kind: VehicleKind; x: number; z: number; yaw: number }[];
}

const EAST = -Math.PI / 2;
const WEST = Math.PI / 2;

const PLANS: Record<CampusId, Plan> = {
  kennesaw: {
    lanes: [
      {
        through: [
          [24.3, -189.4],
          [-278.5, -126.7],
          [-323.9, -121.5],
          [-335.3, 210.9],
          [-177.7, 160.4],
          [16.9, 175.7],
          [20.3, 60.2],
          [24.3, -81.2],
        ],
        loop: true,
        speed: 9,
        cars: 4,
        shuttles: 3,
      },
      {
        through: [
          [24.3, -189.4],
          [-3.6, -390.2],
          [-114.9, -364.2],
          [-116, -389.4],
          [-125.5, -400],
          [-141, -393],
          [-151.6, -365.9],
          [-302.8, -223],
          [-322.1, -138.7],
          [-278.5, -126.7],
        ],
        loop: true,
        speed: 11,
        cars: 6,
      },
      {
        through: [
          [16.9, 175.7],
          [-177.7, 160.4],
          [-335.3, 210.9],
          [-323.9, -121.5],
          [-278.5, -126.7],
          [24.3, -189.4],
          [24.3, -81.2],
          [20.3, 60.2],
        ],
        loop: true,
        speed: 10,
        cars: 5,
      },
      {
        through: [
          [165.5, -902.3],
          [159.6, -508.1],
          [231, -240],
          [278, -50.2],
          [324.1, 151.5],
          [316.6, 197.7],
          [189.1, 454.8],
        ],
        loop: false,
        speed: 15,
        cars: 7,
      },
      {
        through: [
          [250.2, 533.8],
          [189.1, 454.8],
          [331.1, 197],
          [337.6, 158.6],
          [248, -237],
          [159.9, -463],
          [159.6, -508.1],
        ],
        loop: false,
        speed: 15,
        cars: 6,
      },
    ],
    stops: [
      { id: 'commons', name: 'The Commons', at: [24, -167] },
      { id: 'english', name: 'English Building', at: [-92, -191] },
      { id: 'west', name: 'Social Sciences', at: [-332, -50] },
      { id: 'science', name: 'Science Building', at: [-100, 176] },
      { id: 'recreation', name: 'Recreation Center', at: [18, 120] },
      { id: 'green', name: 'Campus Green', at: [7, -14] },
    ],
    signals: [
      { id: 'garden', at: [240, -239], axis: 0.35, shift: 0 },
      { id: 'hopkins', at: [325, 192], axis: 0.05, shift: 18 },
    ],
    halts: [
      [24.3, -189.4],
      [20.3, 60.2],
      [16.9, 175.7],
    ],
    parked: [
      // A row by the road, west of the plaza, clear of the tents.
      { kind: 'bike', x: 9, z: 8, yaw: WEST },
      { kind: 'bike', x: 9, z: 9.2, yaw: WEST },
      { kind: 'scooter', x: 8.8, z: 10.4, yaw: WEST },
      { kind: 'scooter', x: 8.8, z: 11.4, yaw: WEST },
      { kind: 'cart', x: 8.8, z: 16.5, yaw: Math.PI },
      { kind: 'sedan', x: -5, z: 70.8, yaw: EAST },
      { kind: 'suv', x: -5, z: 73.6, yaw: EAST },
      { kind: 'bike', x: 34, z: -160, yaw: 0 },
      { kind: 'scooter', x: 35.4, z: -160, yaw: 0 },
      { kind: 'pickup', x: -5, z: 76.5, yaw: EAST },
    ],
  },
  marietta: {
    lanes: [
      {
        through: [
          [-67.7, -354.2],
          [157, -356.3],
          [417.7, 94.1],
          [436, 125.9],
          [-1.3, 176.5],
          [-304, 95],
          [-304.4, 77.5],
        ],
        loop: true,
        speed: 10,
        tight: [425, -146],
        cars: 7,
        shuttles: 3,
      },
      {
        through: [
          [157, -356],
          [-67.7, -354.2],
          [-304.4, 77.5],
          [-304, 95],
          [-1.3, 176.5],
          [436, 125.9],
          [417.7, 94.1],
          [433, -128],
          [164.2, -356.1],
        ],
        loop: true,
        speed: 11,
        cars: 8,
      },
    ],
    stops: [
      { id: 'wilson', name: 'Wilson Student Center', at: [54, -364] },
      { id: 'courtyard', name: 'University Courtyard', at: [380, -190] },
      { id: 'commons', name: 'Commons Apartments', at: [421, 40] },
      { id: 'architecture', name: 'Architecture Building', at: [190, 176] },
      { id: 'hornet', name: 'Hornet Village', at: [-90, 195] },
      { id: 'stingers', name: 'Stingers Dining', at: [-300, 40] },
      { id: 'engineering', name: 'Engineering Technology', at: [-280, -90] },
      { id: 'mathematics', name: 'Mathematics Building', at: [-75, -300] },
    ],
    signals: [{ id: 'technology', at: [160.6, -356.2], axis: 0, shift: 0 }],
    halts: [[436, 125.9]],
    parked: [
      { kind: 'bike', x: 36, z: -246.5, yaw: 1 },
      { kind: 'bike', x: 35.4, z: -248, yaw: 1.1 },
      { kind: 'scooter', x: 35, z: -249.6, yaw: 1.2 },
      { kind: 'cart', x: 58, z: -262.5, yaw: 0.8 },
      { kind: 'bike', x: 60, z: -357, yaw: EAST },
      { kind: 'scooter', x: 60, z: -355.6, yaw: EAST },
      { kind: 'sedan', x: 100.6, z: -382, yaw: 0 },
      { kind: 'suv', x: 100.6, z: -389, yaw: 0 },
      { kind: 'pickup', x: 100.6, z: -396, yaw: 0 },
    ],
  },
};

const CURB = 1.05;
const fleets = new Map<CampusId, Fleet>();

export function getFleet(id: CampusId): Fleet {
  let fleet = fleets.get(id);
  if (fleet) return fleet;
  const plan = PLANS[id];
  const lanes = plan.lanes.map(({ through, loop, speed, tight }) =>
    buildLane(id, through, { loop, speed, tight }),
  );
  const vehicles: Vehicle[] = [];
  plan.lanes.forEach(({ cars, shuttles = 0 }, lane) => {
    const { length, loop } = lanes[lane];
    const total = cars + shuttles;
    for (let i = 0; i < total; i += 1) {
      const shuttle = shuttles > 0 && i % Math.ceil(total / shuttles) === 0;
      const index = vehicles.length;
      vehicles.push({
        index,
        kind: shuttle
          ? 'shuttle'
          : (['sedan', 'suv', 'sedan', 'pickup', 'suv'] as const)[(index * 7) % 5],
        paint: (index * 0.618) % 1,
        lane,
        start: ((i + 0.5) / total) * (loop ? length : length - 40) + (loop ? 0 : 20),
      });
    }
  });
  for (const { kind, x, z, yaw } of plan.parked)
    vehicles.push({
      index: vehicles.length,
      kind,
      paint: (vehicles.length * 0.618) % 1,
      home: { x, z, yaw },
    });
  const [line] = lanes;
  const stops = plan.stops
    .map(({ id: stop, name, at }): Stop => {
      const wanted = nearestOnLane(line, ...at);
      const out = VEHICLES.shuttle.width / 2 + CURB;
      const spot = (s: number, off = 0): Stop => {
        const point = laneAt(line, s);
        return {
          id: stop,
          name,
          s,
          x: point.x + Math.cos(point.yaw) * (out + off),
          z: point.z - Math.sin(point.yaw) * (out + off),
          facing: point.yaw + Math.PI / 2,
        };
      };
      // Where another road joins, the stop moves along until there is a kerb to wait on.
      for (let shift = 0; shift < 60; shift += 3)
        for (const s of [wanted + shift, wanted - shift])
          for (const off of [0, 1, 2, 3]) {
            const found = spot(s, off);
            if (!onRoad(id, found.x, found.z)) return found;
          }
      return spot(wanted);
    })
    .sort((a, b) => a.s - b.s);
  const halts = lanes.map((lane) =>
    plan.halts
      .map((at) => ({ at, s: nearestOnLane(lane, ...at) }))
      .filter(({ at, s }) => {
        const point = laneAt(lane, s);
        return Math.hypot(point.x - at[0], point.z - at[1]) < 6;
      })
      // The line is painted a car's length short of the junction.
      .map(({ s }) => (s - 9 + lane.length) % lane.length),
  );
  fleet = {
    campus: id,
    lanes,
    vehicles,
    stops,
    signals: plan.signals.map(({ id: signal, at, axis, shift }) => ({
      id: signal,
      x: at[0],
      z: at[1],
      axis,
      shift,
    })),
    halts,
  };
  fleets.set(id, fleet);
  return fleet;
}

/** Posts beside the road: shuttle stops, stop signs, and the masts of traffic lights. */
export interface Post {
  kind: 'stop' | 'halt' | 'signal';
  x: number;
  z: number;
  /** Direction of the traffic that reads it. */
  yaw: number;
  /** From the post to the middle of the lane. */
  reach: number;
  stop?: Stop;
  signal?: Signal;
}

const posts = new Map<CampusId, Post[]>();
export function getPosts(id: CampusId): Post[] {
  let list = posts.get(id);
  if (list) return list;
  const { lanes, stops, halts, signals } = getFleet(id);
  list = stops.map((stop) => {
    // Past the front door, so nobody has to walk round it.
    const point = laneAt(lanes[0], stop.s + 5.2);
    const from = laneAt(lanes[0], stop.s);
    const reach = Math.hypot(stop.x - from.x, stop.z - from.z) - 0.3;
    return { kind: 'stop', ...beside(point, reach), yaw: point.yaw, reach, stop };
  });
  const place = (kind: 'halt' | 'signal', lane: Lane, s: number, signal?: Signal): void => {
    const point = laneAt(lane, s);
    for (let reach = 2.4; reach < 9; reach += 0.3) {
      const at = beside(point, reach);
      if (onRoad(id, at.x, at.z, 0.4)) continue;
      if (!list!.some((o) => o.kind === kind && Math.hypot(o.x - at.x, o.z - at.z) < 4))
        list!.push({ kind, ...at, yaw: point.yaw, reach, ...(signal ? { signal } : {}) });
      return;
    }
  };
  lanes.forEach((lane, i) => {
    for (const s of halts[i]) place('halt', lane, s);
    for (const signal of signals) {
      const s = stopLine(lane, signal);
      if (s !== null) place('signal', lane, s + 1, signal);
    }
  });
  posts.set(id, list);
  return list;
}

const beside = ({ x, z, yaw }: { x: number; z: number; yaw: number }, right: number) => ({
  x: x + Math.cos(yaw) * right,
  z: z - Math.sin(yaw) * right,
});

/** Where a lane waits for a light, if it passes under it. */
export function stopLine(lane: Lane, signal: Signal): number | null {
  for (let i = 0; i < lane.x.length; i += 1)
    if (Math.hypot(lane.x[i] - signal.x, lane.z[i] - signal.z) < 17) return i;
  return null;
}

export type Light = 'green' | 'yellow' | 'red';
export const SIGNAL_CYCLE = 46;

/** What traffic heading `yaw` sees. Everyone reads the same clock, so nothing is sent. */
export function lightAt(signal: Signal, yaw: number, now: number): Light {
  const t = (now / 1000 + signal.shift) % SIGNAL_CYCLE;
  const main = Math.abs(Math.cos(yaw - signal.axis)) > 0.72;
  const phase = main ? t : (t + 16) % SIGNAL_CYCLE;
  const green = main ? 27 : 12;
  return phase < green ? 'green' : phase < green + 3 ? 'yellow' : 'red';
}

/** Ground height under a vehicle, taken from the campus rather than whatever is parked on it. */
export const roadHeight = (id: CampusId, x: number, z: number): number =>
  getCampus(id).height(x, z);
