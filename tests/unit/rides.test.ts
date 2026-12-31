import { beforeEach, describe, expect, it } from 'vitest';
import { emptyProgress } from '../../shared/activities/quests';
import { DEFAULT_APPEARANCE } from '../../shared/core/appearance';
import { IDLE_INPUT, TICK_RATE, type CharacterInput } from '../../shared/core/controller';
import { distance2d } from '../../shared/core/math';
import { HOUR_MS } from '../../shared/env/clock';
import { decodeSnapshot, type Snapshot } from '../../shared/protocol/binary';
import { parseClientMessage, type ServerMessage } from '../../shared/protocol/messages';
import { WorldSim } from '../../shared/sim/WorldSim';
import { getFleet } from '../../shared/traffic/fleet';
import { VEHICLES, type VehicleKind } from '../../shared/traffic/kinds';
import { DOOR_TIME, STATE } from '../../shared/traffic/Traffic';
import { LIBRARY, onGround } from '../support/places';

const { vehicles } = getFleet('kennesaw');
const parked = (kind: VehicleKind) =>
  vehicles.find((it) => it.kind === kind && it.home) as (typeof vehicles)[number] & {
    home: NonNullable<(typeof vehicles)[number]['home']>;
  };

let sim: WorldSim;
let now: number;
let sent: { to: string; message: ServerMessage }[];
let snaps: Map<string, Snapshot>;
let hidden: Set<string>;
let seq: Record<string, number>;

const join = (id: string, near?: { x: number; z: number }): void => {
  sim.join({
    id,
    name: id,
    appearance: DEFAULT_APPEARANCE,
    guest: false,
    staff: false,
    progress: emptyProgress(),
    inventory: {},
  });
  if (near) sim.place(id, 'kennesaw', onGround('kennesaw', near.x + 1.2, near.z), 0);
};
const tick = (count = 1): void => {
  for (let i = 0; i < count; i += 1) {
    now += 1000 / TICK_RATE;
    sim.step();
  }
};
const hold = (id: string, patch: Partial<CharacterInput>, ticks: number): void => {
  for (let i = 0; i < ticks; i += 1) {
    seq[id] = (seq[id] ?? 0) + 1;
    sim.receiveInputs(id, seq[id], [{ ...IDLE_INPUT, ...patch }]);
    tick();
  }
};
const board = (id: string, vehicle: number): void => sim.handle(id, { t: 'board', vehicle });
const ride = (id: string) => sim.get(id)!.ride;

beforeEach(() => {
  now = 11 * HOUR_MS;
  sent = [];
  snaps = new Map();
  hidden = new Set();
  seq = {};
  sim = new WorldSim(
    {
      send: (to, message) => sent.push({ to, message }),
      sendBinary: (to, frame) => {
        const snapshot = decodeSnapshot(frame);
        if (snapshot) snaps.set(to, snapshot);
      },
      hidden: (a, b) => hidden.has(`${a}|${b}`) || hidden.has(`${b}|${a}`),
    },
    () => now,
  );
});

describe('riding', () => {
  it('opens the door beside each seat, and the car waits until it has shut', () => {
    const { index, home } = parked('pickup');
    join('ada', home);
    join('ben', home);
    const state = (): number => snaps.get('ada')!.vehicles.find((it) => it.index === index)!.state;
    board('ada', index);
    tick(2);
    expect(state() & STATE.doors).toBeTruthy();
    expect(state() & (STATE.doorRight | STATE.doorBack)).toBe(0);
    hold('ada', { z: -1, sprint: true }, 10);
    const [x, , z] = sim.get('ada')!.state.position;
    expect(distance2d(x, z, home.x, home.z)).toBeLessThan(0.2);
    board('ben', index);
    tick(2);
    expect(state() & STATE.doorRight).toBeTruthy();
    tick(Math.ceil(DOOR_TIME * TICK_RATE) + 2);
    expect(state() & STATE.doors).toBe(0);
    hold('ada', { z: -1 }, 30);
    const at = sim.get('ada')!.state.position;
    expect(distance2d(at[0], at[2], home.x, home.z)).toBeGreaterThan(0.6);
  });

  it('signals the way the driver steers', () => {
    const { index, home } = parked('sedan');
    join('ada', home);
    board('ada', index);
    tick(Math.ceil(DOOR_TIME * TICK_RATE) + 2);
    const state = (): number => snaps.get('ada')!.vehicles.find((it) => it.index === index)!.state;
    expect(state() & (STATE.left | STATE.right)).toBe(0);
    hold('ada', { x: 1 }, 15);
    expect(state() & STATE.right).toBeTruthy();
    hold('ada', { x: -1 }, 25);
    expect(state() & STATE.left).toBeTruthy();
    expect(state() & STATE.right).toBe(0);
  });

  it('drives a cart with a passenger, who sees the same vehicle move', () => {
    const cart = parked('cart');
    join('ann', cart.home);
    join('ben', cart.home);
    board('ann', cart.index);
    board('ben', cart.index);
    expect([ride('ann')!.seat, ride('ben')!.seat]).toEqual([0, 1]);
    hold('ann', { z: -1 }, 60);
    const mine = snaps.get('ann')!;
    const theirs = snaps.get('ben')!;
    expect(mine.self.ride).toMatchObject({ vehicle: cart.index, seat: 0 });
    expect(mine.self.animation).toBe('driving');
    expect(theirs.self.animation).toBe('sitting');
    const at = theirs.vehicles.find((it) => it.index === cart.index)!;
    expect(distance2d(at.x, at.z, cart.home.x, cart.home.z)).toBeGreaterThan(2);
    expect(distance2d(at.x, at.z, theirs.self.position[0], theirs.self.position[2])).toBeLessThan(
      2,
    );
    // A passenger cannot steer, brake, or sound the horn.
    sent = [];
    sim.handle('ben', { t: 'horn' });
    hold('ben', { z: 1, jump: true }, 10);
    expect(sent.some(({ message }) => message.t === 'horn')).toBe(false);
    expect(sim.get('ben')!.state.position[1]).toBeLessThan(at.y + 2);
  });

  it('refuses vehicles that are far away, unknown, moving, or full', () => {
    const cart = parked('cart');
    join('ann', { x: cart.home.x + 30, z: cart.home.z });
    board('ann', cart.index);
    board('ann', 9999);
    expect(ride('ann')).toBeNull();
    const { seats } = VEHICLES.cart;
    for (let i = 0; i <= seats.length; i += 1) {
      join(`p${i}`, cart.home);
      board(`p${i}`, cart.index);
    }
    expect(ride(`p${seats.length - 1}`)!.seat).toBe(seats.length - 1);
    expect(ride(`p${seats.length}`)).toBeNull();
    const driven = vehicles.find((it) => it.kind === 'sedan' && it.lane !== undefined)!;
    tick(4);
    board('ann', driven.index);
    expect(ride('ann')).toBeNull();
    for (const vehicle of [-1, 1.5, 'cart', null, 1e9])
      expect(parseClientMessage(JSON.stringify({ t: 'board', vehicle }))).toBeNull();
  });

  it('cannot be boarded from indoors, twice, or next to somebody blocked', () => {
    const bike = parked('bike');
    const cart = parked('cart');
    join('ann');
    sim.place('ann', LIBRARY, [bike.home.x, 0, bike.home.z], 0);
    board('ann', bike.index);
    expect(ride('ann')).toBeNull();
    join('ben', cart.home);
    board('ben', cart.index);
    board('ben', bike.index);
    expect(ride('ben')!.vehicle).toBe(cart.index);
    join('cat', cart.home);
    hidden.add('ben|cat');
    board('cat', cart.index);
    expect(ride('cat')).toBeNull();
  });

  it('lets people out beside the car once it is slow, never inside anything', () => {
    const cart = parked('cart');
    join('ann', cart.home);
    board('ann', cart.index);
    hold('ann', { z: -1, sprint: true }, 60);
    sim.handle('ann', { t: 'stand' });
    expect(ride('ann')).not.toBeNull();
    expect(sent.at(-1)!.message).toMatchObject({ t: 'toast', title: 'Still moving' });
    // Asking a moment too early is remembered for a second, and no longer.
    hold('ann', { z: -1 }, 45);
    hold('ann', { jump: true }, 20);
    expect(ride('ann')).not.toBeNull();
    hold('ann', { z: -1, sprint: true }, 60);
    sim.handle('ann', { t: 'stand' });
    expect(ride('ann')).not.toBeNull();
    hold('ann', { jump: true }, 29);
    expect(ride('ann')).toBeNull();
    const [x, y, z] = sim.get('ann')!.state.position;
    tick(2);
    const at = snaps.get('ann')!.vehicles.find((it) => it.index === cart.index)!;
    expect(distance2d(x, z, at.x, at.z)).toBeGreaterThan(0.9);
    expect(distance2d(x, z, at.x, at.z)).toBeLessThan(4);
    expect(Math.abs(y - at.y)).toBeLessThan(1);
    // Walking back into it stops at the body.
    board('ann', cart.index);
    expect(ride('ann')).not.toBeNull();
  });

  it('frees the seat when a driver leaves the game, and saves a safe place', () => {
    const bike = parked('bike');
    join('ann', bike.home);
    board('ann', bike.index);
    hold('ann', { z: -1 }, 30);
    sim.leave('ann');
    join('ben');
    tick(2);
    const at = sim.trafficOf('kennesaw').get(bike.index)!;
    sim.place('ben', 'kennesaw', onGround('kennesaw', at.x + 1, at.z), 0);
    board('ben', bike.index);
    expect(ride('ben')).toMatchObject({ vehicle: bike.index, seat: 0 });
    expect(snaps.get('ben')!.self.animation).toBeDefined();
  });

  it('sounds a horn for people nearby, but not over and over', () => {
    const cart = parked('cart');
    join('ann', cart.home);
    join('ben', cart.home);
    join('cat', { x: cart.home.x + 4, z: cart.home.z + 3 });
    hidden.add('ann|cat');
    sim.handle('ann', { t: 'horn' });
    board('ann', cart.index);
    for (let i = 0; i < 20; i += 1) sim.handle('ann', { t: 'horn' });
    const heard = (id: string) =>
      sent.filter(({ to, message }) => to === id && message.t === 'horn').length;
    expect([heard('ann'), heard('ben'), heard('cat')]).toEqual([1, 1, 0]);
    tick(60);
    sim.handle('ann', { t: 'horn' });
    expect(heard('ben')).toBe(2);
  });

  it('carries a passenger by shuttle to another stop, and only opens there', () => {
    join('ann');
    const traffic = sim.trafficOf('kennesaw');
    let bus = traffic.moving.find((it) => it.doors);
    for (let i = 0; i < 4000 && !bus; i += 1) {
      tick();
      bus = traffic.moving.find((it) => it.doors);
    }
    const [door] = traffic.doorsOf(bus!);
    const from = bus!.served;
    sim.place('ann', 'kennesaw', onGround('kennesaw', door.x, door.z), 0);
    board('ann', bus!.vehicle.index);
    expect(ride('ann')).not.toBeNull();
    sim.handle('ann', { t: 'horn' });
    while (bus!.doors) tick();
    tick(90);
    sent = [];
    sim.handle('ann', { t: 'stand' });
    expect(ride('ann')).not.toBeNull();
    expect(sent.some(({ message }) => message.t === 'toast')).toBe(true);
    for (let i = 0; i < 6000 && !bus!.doors; i += 1) tick();
    expect(bus!.served).not.toBe(from);
    sim.handle('ann', { t: 'stand' });
    expect(ride('ann')).toBeNull();
    const [x, , z] = sim.get('ann')!.state.position;
    expect(distance2d(x, z, bus!.x, bus!.z)).toBeLessThan(6);
    sent = [];
    sim.handle('ann', { t: 'shuttles' });
    const [reply] = sent;
    expect(reply.message).toMatchObject({ t: 'shuttles', campus: 'kennesaw' });
  });
});
