import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDLE_INPUT, stepCharacter } from '../../../shared/core/controller';
import { distance2d } from '../../../shared/core/math';
import type { Snapshot } from '../../../shared/protocol/binary';
import { stepDrive } from '../../../shared/traffic/drive';
import { getFleet } from '../../../shared/traffic/fleet';
import { VEHICLES, type VehicleKind } from '../../../shared/traffic/kinds';
import { createCollision, getZone } from '../../../shared/world/zones';
import { setClient, type GameSound } from '../../../src/game/client/GameClient';
import { Predictor, VehicleTrack } from '../../../src/game/client/prediction';
import { useGameStore } from '../../../src/state/store';
import { onGround } from '../../support/places';
import { place, startSolo, type SoloGame } from './support';

const world = createCollision('kennesaw');
const { spawn } = getZone('kennesaw');
const store = () => useGameStore.getState();
const { vehicles } = getFleet('kennesaw');
const parked = (kind: VehicleKind) => vehicles.find((it) => it.kind === kind && it.home)!;

describe('predicting a vehicle', () => {
  const home = parked('sedan').home!;
  const start = (): Predictor => {
    const predictor = new Predictor(world, spawn);
    predictor.reconcile({
      ack: 0,
      self: {
        position: [home.x, world.groundHeight(home.x, home.z, 200), home.z],
        velocity: [0, 0, 0],
        facing: home.yaw,
        grounded: true,
        jumpWasDown: false,
        movement: 'idle',
        animation: 'driving',
        epoch: 1,
        ride: null,
      },
    } as unknown as Snapshot);
    predictor.wheel = { kind: 'sedan', campus: 'kennesaw', cap: Infinity };
    return predictor;
  };

  it('agrees with the server about every tick at the wheel', () => {
    const predictor = start();
    let server = predictor.state;
    const input = { ...IDLE_INPUT, z: -1, x: 0.4 };
    for (let i = 0; i < 20; i += 1) predictor.step(input);
    for (let i = 0; i < 12; i += 1)
      server = stepDrive(server, input, world, 'sedan', 'kennesaw', Infinity);
    const result = predictor.reconcile({
      ack: 12,
      self: { ...server, epoch: 1, animation: 'driving', ride: null },
    } as unknown as Snapshot);
    expect(result).toBe('agreed');
  });

  it('follows without a say as a passenger', () => {
    const predictor = start();
    predictor.step(IDLE_INPUT);
    predictor.follow({
      self: { position: [5, 6, 7], facing: 1, epoch: 9 },
    } as unknown as Snapshot);
    const drawn: [number, number, number] = [0, 0, 0];
    predictor.sample(1, 0, drawn);
    expect(drawn).toEqual([5, 6, 7]);
  });

  it('walks round parked cars instead of through them', () => {
    const [x, y, z] = [spawn[0], spawn[1], spawn[2]];
    const predictor = new Predictor(world, spawn);
    predictor.bodies = [{ kind: 'sedan', x, y, z: z - 4, yaw: Math.PI / 2 }];
    for (let i = 0; i < 90; i += 1) predictor.step({ ...IDLE_INPUT, z: -1 });
    expect(predictor.state.position[2]).toBeGreaterThan(z - 4);
    let free = predictor.state;
    for (let i = 0; i < 5; i += 1) free = stepCharacter(free, IDLE_INPUT, world);
    expect(free.position[1]).toBeCloseTo(predictor.state.position[1], 1);
  });

  it('draws other vehicles between two snapshots, and jumps when they were moved', () => {
    const track = new VehicleTrack();
    expect(track.sample(0)).toBeNull();
    expect(track.newest).toBeNull();
    const at = { index: 1, state: 0, x: 0, y: 0, z: 0, yaw: 0, speed: 2 };
    track.push(100, at);
    track.push(200, { ...at, x: 1, yaw: 0.2, state: 2 });
    track.push(150, { ...at, x: 50 });
    expect(track.sample(150)).toMatchObject({ x: 0.5, state: 2 });
    expect(track.sample(900)!.x).toBe(1);
    track.push(300, { ...at, x: 80 });
    expect(track.sample(250)!.x).toBe(80);
    expect(track.latest).toBe(300);
    for (let i = 0; i < 40; i += 1) track.push(400 + i, { ...at, x: 80 });
    expect(track.newest!.x).toBe(80);
  });
});

describe('getting around', () => {
  let game: SoloGame;
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ now: 10 * 120_000 });
    game = startSolo();
  });
  afterEach(() => {
    setClient(null);
    vi.useRealTimers();
  });
  const walkUpTo = (kind: VehicleKind): (typeof vehicles)[number] => {
    const it = parked(kind);
    const { x, z, yaw } = it.home!;
    const out = VEHICLES[kind].width / 2 + 0.7;
    place(
      game,
      'kennesaw',
      onGround('kennesaw', x - Math.cos(yaw) * out, z + Math.sin(yaw) * out),
      yaw,
    );
    game.run(0.4);
    return it;
  };

  it('offers a cart, drives it, sounds the horn, and gets out beside it', () => {
    const heard: GameSound[] = [];
    game.client.onSound = (sound) => heard.push(sound);
    const cart = walkUpTo('cart');
    expect(store().prompt).toMatchObject({ kind: 'vehicle', verb: 'Drive', label: 'Campus cart' });
    game.press('KeyE');
    game.run(0.5);
    expect(game.client.ride).toMatchObject({ vehicle: cart.index, seat: 0 });
    expect(store().prompt).toMatchObject({ kind: 'leave', verb: 'Get out' });
    const yaw = game.client.camera.yaw;
    game.key('keydown', 'KeyW');
    game.run(1.5);
    expect(store().ride).toMatchObject({ kind: 'cart', driving: true, next: null });
    expect(store().ride!.mph).toBeGreaterThan(2);
    const at = game.client.vehicleNow(cart.index)!;
    expect(distance2d(at.x, at.z, cart.home!.x, cart.home!.z)).toBeGreaterThan(1.5);
    const { position } = game.client;
    expect(distance2d(at.x, at.z, position[0], position[2])).toBeLessThan(1);
    expect(game.client.predictor.corrections).toBe(0);
    expect(game.client.camera.yaw).not.toBe(yaw);
    game.press('KeyN');
    game.run(0.3);
    expect(heard).toContainEqual(expect.objectContaining({ type: 'horn', kind: 'cart' }));
    expect(heard.some((sound) => sound.type === 'step')).toBe(false);
    game.key('keyup', 'KeyW');
    game.key('keydown', 'Space');
    game.run(1);
    game.key('keyup', 'Space');
    game.press('KeyE');
    game.run(0.6);
    expect(game.client.ride).toBeNull();
    expect(store().ride).toBeNull();
  });

  it('names a bicycle ride for what it is', () => {
    walkUpTo('bike');
    expect(store().prompt).toMatchObject({ verb: 'Ride' });
    game.press('KeyE');
    game.run(0.5);
    expect(store().prompt).toMatchObject({ verb: 'Get off' });
    expect(game.client.serverAnimation).toBe('cycling');
  });

  it('boards a shuttle at its stop and says where it goes next', () => {
    const traffic = game.transport.sim.trafficOf('kennesaw');
    let bus = traffic.moving.find((it) => it.doors);
    for (let i = 0; i < 400 && !bus; i += 1) {
      game.run(0.5);
      bus = traffic.moving.find((it) => it.doors);
    }
    const [door] = traffic.doorsOf(bus!);
    place(game, 'kennesaw', onGround('kennesaw', door.x, door.z));
    game.run(0.3);
    expect(store().prompt).toMatchObject({ kind: 'vehicle', verb: 'Board' });
    game.press('KeyE');
    game.run(0.6);
    expect(store().ride).toMatchObject({ kind: 'shuttle', driving: false });
    const from = [...game.client.position];
    for (let i = 0; i < 60 && bus!.doors; i += 1) game.run(0.5);
    game.run(6);
    expect(store().ride!.next).toMatch(/^Next stop: /);
    expect(
      distance2d(from[0], from[2], game.client.position[0], game.client.position[2]),
    ).toBeGreaterThan(5);
    game.client.send({ t: 'shuttles' });
    game.run(0.1);
    expect(store().arrivals).toMatchObject({ campus: 'kennesaw' });
    expect(store().arrivals!.buses).toHaveLength(3);
    game.press('KeyN');
    expect(game.client.ride).not.toBeNull();
  });
});
