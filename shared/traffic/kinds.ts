import { onPath, onRoad } from '../world/campus';
import type { CampusId } from '../world/types';

export type VehicleKind = 'shuttle' | 'sedan' | 'suv' | 'pickup' | 'cart' | 'bike' | 'scooter';

export interface SeatSpot {
  /** Metres right of the middle, forward of the middle, and hip height above the ground. */
  right: number;
  forward: number;
  up: number;
  /** Turned this much from the direction of travel. */
  turn?: number;
}

export interface VehicleSpec {
  name: string;
  length: number;
  width: number;
  height: number;
  /** Top speed on a road, on a path, and on grass, in metres per second. */
  speed: { road: number; path: number; grass: number };
  acceleration: number;
  braking: number;
  /** Distance between the axles; short ones turn tighter. */
  wheelbase: number;
  /** Furthest the front wheels turn, in radians. */
  steer: number;
  /** The first seat is the driver's. A shuttle has its own driver, so all of its seats are open. */
  seats: SeatSpot[];
}

const busSeats: SeatSpot[] = [];
for (let row = 0; row < 7; row += 1)
  for (const right of [-0.92, -0.48, 0.48, 0.92])
    // The second door is halfway back on the right.
    if (!(right > 0 && (row === 2 || row === 3)))
      busSeats.push({ right, forward: 2.7 - row * 1.05, up: 1.02 });

export const VEHICLES: Record<VehicleKind, VehicleSpec> = {
  shuttle: {
    name: 'Campus shuttle',
    length: 10.6,
    width: 2.5,
    height: 3.05,
    speed: { road: 9, path: 9, grass: 9 },
    acceleration: 1.3,
    braking: 1.9,
    wheelbase: 5.4,
    steer: 0.6,
    seats: busSeats,
  },
  sedan: {
    name: 'Car',
    length: 4.7,
    width: 1.85,
    height: 1.45,
    speed: { road: 13, path: 3.5, grass: 3.5 },
    acceleration: 3.4,
    braking: 7,
    wheelbase: 2.75,
    steer: 0.58,
    seats: [
      { right: -0.4, forward: 0.06, up: 0.42 },
      { right: 0.4, forward: 0.06, up: 0.42 },
      { right: -0.4, forward: -0.82, up: 0.43 },
      { right: 0.4, forward: -0.82, up: 0.43 },
    ],
  },
  suv: {
    name: 'Car',
    length: 4.7,
    width: 1.9,
    height: 1.72,
    speed: { road: 13, path: 3.5, grass: 3.5 },
    acceleration: 3.2,
    braking: 7,
    wheelbase: 2.75,
    steer: 0.56,
    seats: [
      { right: -0.4, forward: 0.06, up: 0.62 },
      { right: 0.4, forward: 0.06, up: 0.62 },
      { right: -0.4, forward: -0.82, up: 0.63 },
      { right: 0.4, forward: -0.82, up: 0.63 },
    ],
  },
  pickup: {
    name: 'Pickup truck',
    length: 5.45,
    width: 1.98,
    height: 1.88,
    speed: { road: 13, path: 3.5, grass: 4.5 },
    acceleration: 3.1,
    braking: 6.8,
    wheelbase: 3.4,
    steer: 0.58,
    seats: [
      { right: -0.4, forward: 0.06, up: 0.68 },
      { right: 0.4, forward: 0.06, up: 0.68 },
      { right: -0.4, forward: -0.82, up: 0.69 },
      { right: 0.4, forward: -0.82, up: 0.69 },
    ],
  },
  cart: {
    name: 'Campus cart',
    length: 3.1,
    width: 1.3,
    height: 1.85,
    speed: { road: 6.5, path: 5.5, grass: 4 },
    acceleration: 3,
    braking: 6,
    wheelbase: 1.9,
    steer: 0.62,
    seats: [
      { right: -0.32, forward: 0.12, up: 0.78 },
      { right: 0.32, forward: 0.12, up: 0.78 },
      { right: -0.32, forward: -1.02, up: 0.78, turn: Math.PI },
      { right: 0.32, forward: -1.02, up: 0.78, turn: Math.PI },
    ],
  },
  bike: {
    name: 'Bicycle',
    length: 1.75,
    width: 0.6,
    height: 1.7,
    speed: { road: 8, path: 6.5, grass: 4.5 },
    acceleration: 3.6,
    braking: 6,
    wheelbase: 1.05,
    steer: 0.6,
    seats: [{ right: 0, forward: -0.2, up: 0.94 }],
  },
  scooter: {
    name: 'Scooter',
    length: 1.2,
    width: 0.5,
    height: 1.75,
    speed: { road: 6, path: 5, grass: 2.8 },
    acceleration: 3.2,
    braking: 6,
    wheelbase: 0.9,
    steer: 0.6,
    seats: [{ right: 0, forward: -0.08, up: 0.16 }],
  },
};

/** Closed cars, whose doors open for whoever gets in or out. */
export type CarKind = 'sedan' | 'suv' | 'pickup';
export const isCar = (kind: VehicleKind | undefined): kind is CarKind =>
  kind === 'sedan' || kind === 'suv' || kind === 'pickup';

/** How fast a vehicle may go where it is. */
export function surfaceSpeed(kind: VehicleKind, campus: CampusId, x: number, z: number): number {
  const { speed } = VEHICLES[kind];
  if (onRoad(campus, x, z, 0.6)) return speed.road;
  return onPath(campus, x, z, 0.4) ? speed.path : speed.grass;
}

/** The shuttle's own driver, whose seat nobody else can take. */
export const SHUTTLE_DRIVER: SeatSpot = { right: -0.62, forward: 4.02, up: 1.14 };

/** Where a seat is once the vehicle stands at a place and faces a way. */
export function seatPlace(
  kind: VehicleKind,
  seat: number | SeatSpot,
  at: { x: number; y: number; z: number; yaw: number },
): { x: number; y: number; z: number; facing: number } {
  const spot =
    typeof seat === 'number' ? (VEHICLES[kind].seats[seat] ?? VEHICLES[kind].seats[0]) : seat;
  const sin = Math.sin(at.yaw);
  const cos = Math.cos(at.yaw);
  return {
    x: at.x + cos * spot.right - sin * spot.forward,
    // People sit 0.46 m above the point that stands for them.
    y: at.y + (kind === 'scooter' ? spot.up : spot.up - 0.46),
    z: at.z - sin * spot.right - cos * spot.forward,
    facing: at.yaw + (spot.turn ?? 0),
  };
}
