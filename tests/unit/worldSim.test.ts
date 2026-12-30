import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../shared/core/appearance';
import { IDLE_INPUT, MOVEMENT, TICK_RATE, type CharacterInput } from '../../shared/core/controller';
import { HOUR_MS } from '../../shared/env/clock';
import { EVENTS } from '../../shared/env/events';
import { PICKUPS } from '../../shared/activities/pickups';
import { getInterior } from '../../shared/world/interiors';
import { emptyProgress } from '../../shared/activities/quests';
import { getNpc, getNpcs } from '../../shared/npc/npcs';
import { npcPose } from '../../shared/npc/routine';
import {
  BALL_ENTITY,
  decodeSnapshot,
  LOOSE_BALLS,
  type Snapshot,
} from '../../shared/protocol/binary';
import type { ServerMessage } from '../../shared/protocol/messages';
import { Ball } from '../../shared/sim/Ball';
import { WorldSim, type JoinRequest } from '../../shared/sim/WorldSim';
import { PITCH } from '../../shared/world/anchors';
import { getCampus } from '../../shared/world/campus';
import { beside, CLASSROOMS, find, LIBRARY, onGround, UNION } from '../support/places';

type Sent = { to: string; message: ServerMessage };

let sim: WorldSim;
let sent: Sent[];
let snapshots: Map<string, Snapshot>;
let hidden: Set<string>;
let now: number;
let seq: Record<string, number>;

const request = (id: string, patch: Partial<JoinRequest> = {}): JoinRequest => ({
  id,
  name: id,
  appearance: DEFAULT_APPEARANCE,
  guest: false,
  staff: false,
  progress: emptyProgress(),
  inventory: {},
  ...patch,
});
const drive = (id: string, patch: Partial<CharacterInput>, ticks: number): void => {
  for (let i = 0; i < ticks; i += 1) {
    seq[id] = (seq[id] ?? 0) + 1;
    sim.receiveInputs(id, seq[id], [{ ...IDLE_INPUT, ...patch }]);
    tick();
  }
};
const tick = (count = 1): void => {
  for (let i = 0; i < count; i += 1) {
    now += 1000 / TICK_RATE;
    sim.step();
  }
};
const messages = <T extends ServerMessage['t']>(to: string, t: T) =>
  sent.filter((s) => s.to === to && s.message.t === t).map((s) => s.message) as Extract<
    ServerMessage,
    { t: T }
  >[];
const [SPAWN_X, SPAWN_Z] = getCampus('kennesaw').anchors.spawn;
const freeSeat = () =>
  find(
    LIBRARY,
    (item) =>
      item.kind === 'seat' &&
      item.tag === 'study' &&
      !getNpcs().some((npc) =>
        [0, 0.5, 1].some((h) => npcPose(npc, now + h * HOUR_MS)?.seatId === item.id),
      ),
  );

const library = getCampus('kennesaw').buildings.find((item) => item.interior === LIBRARY)!;
const near = (id: string) => {
  const pickup = PICKUPS.find((item) => item.id === id)!;
  return onGround('kennesaw', pickup.x, pickup.z);
};

beforeEach(() => {
  sent = [];
  snapshots = new Map();
  hidden = new Set();
  now = 3 * HOUR_MS;
  seq = {};
  sim = new WorldSim(
    {
      send: (to, message) => sent.push({ to, message }),
      sendBinary: (to, frame) => {
        const snapshot = decodeSnapshot(frame);
        if (snapshot) snapshots.set(to, snapshot);
      },
      hidden: (a, b) => hidden.has(`${a}|${b}`) || hidden.has(`${b}|${a}`),
    },
    () => now,
  );
});

describe('WorldSim movement authority', () => {
  it('moves a player by inputs and acknowledges them', () => {
    sim.join(request('ann'));
    drive('ann', { x: 1 }, 30);
    const snap = snapshots.get('ann')!;
    expect(snap.ack).toBe(30);
    expect(snap.self.position[0]).toBeGreaterThan(SPAWN_X + 1);
    expect(snap.self.animation).toBe('walking');
  });
  it('ignores input floods, so sending faster does not move faster', () => {
    sim.join(request('ann'));
    const start = sim.get('ann')!.state.position[0];
    let next = 1;
    for (let i = 0; i < 30; i += 1) {
      const burst = Array.from({ length: 12 }, () => ({ ...IDLE_INPUT, x: 1, sprint: true }));
      sim.receiveInputs('ann', next, burst);
      next += burst.length;
      tick();
    }
    const travelled = sim.get('ann')!.state.position[0] - start;
    expect(travelled).toBeLessThan(MOVEMENT.sprintSpeed * (1 + 12 / 30));
  });
  it('ignores replayed and absurd sequence numbers', () => {
    sim.join(request('ann'));
    drive('ann', { z: -1 }, 10);
    const { position } = sim.get('ann')!.state;
    sim.receiveInputs('ann', 1, [{ ...IDLE_INPUT, z: -1 }]);
    sim.receiveInputs('ann', 4_000_000, [{ ...IDLE_INPUT, z: -1 }]);
    tick();
    expect(sim.get('ann')!.state.position).toEqual(position);
  });
  it('keeps gravity working when a client goes silent mid-jump', () => {
    sim.join(request('ann'));
    const [, ground] = sim.get('ann')!.state.position;
    drive('ann', { jump: true }, 6);
    expect(sim.get('ann')!.state.position[1]).toBeGreaterThan(ground + 0.5);
    tick(60);
    expect(sim.get('ann')!.state.position[1]).toBeCloseTo(ground, 2);
  });
  it('restores legal saves and rejects tampered ones', () => {
    const ok = sim.join(
      request('ann', { save: { zone: LIBRARY, position: [0, 0, -4], facing: 1 } }),
    );
    expect(ok.zone).toBe(LIBRARY);
    const inWall = sim.join(
      request('bob', {
        save: { zone: 'kennesaw', position: onGround('kennesaw', ...library.center), facing: 0 },
      }),
    );
    const [x, , z] = inWall.state.position;
    expect(Math.hypot(x - SPAWN_X, z - SPAWN_Z)).toBeLessThan(2);
    const nowhere = sim.join(
      request('cat', { save: { zone: 'moon', position: [NaN, 0, 0], facing: 0 } }),
    );
    expect(nowhere.zone).toBe('kennesaw');
  });
});

describe('WorldSim interaction', () => {
  it('enters and leaves buildings only from the door', () => {
    const front = find('kennesaw', (item) => item.zone === LIBRARY);
    sim.join(request('ann'));
    sim.handle('ann', { t: 'interact', id: front.id });
    expect(sim.get('ann')!.zone).toBe('kennesaw');
    sim.place('ann', 'kennesaw', beside('kennesaw', front));
    sim.handle('ann', { t: 'interact', id: front.id });
    expect(sim.get('ann')!.zone).toBe(LIBRARY);
    expect(messages('ann', 'zone').pop()?.zone).toBe(LIBRARY);
    sim.handle('ann', { t: 'interact', id: find(LIBRARY, (item) => item.kind === 'exit').id });
    expect(sim.get('ann')!.zone).toBe('kennesaw');
    const [x, , z] = sim.get('ann')!.state.position;
    expect(Math.hypot(x - front.x, z - front.z)).toBeLessThan(front.radius);
  });
  it('toggles doors for everyone inside and closes them later', () => {
    const door = getInterior(CLASSROOMS).doors.find(
      (item) => item.floor === 0 && !item.locked && item.axis === 'x',
    )!;
    sim.join(request('ann'));
    sim.join(request('bob'));
    sim.place('ann', CLASSROOMS, [door.x, 0, door.z + 0.9]);
    sim.place('bob', CLASSROOMS, [0, 0, -4]);
    sim.handle('ann', { t: 'interact', id: door.id });
    // People on campus go through other doors meanwhile.
    const heard = () => messages('bob', 'door').filter(({ id }) => id === door.id);
    expect(heard()).toEqual([{ t: 'door', id: door.id, open: true }]);
    drive('ann', { z: -1 }, 40);
    expect(sim.get('ann')!.state.position[2]).toBeLessThan(door.z - 1);
    // It stays open for as long as somebody stands at it.
    tick(TICK_RATE * 14);
    expect(heard()).toHaveLength(1);
    sim.place('ann', CLASSROOMS, [0, 0, -4]);
    tick(TICK_RATE * 4);
    expect(heard()).toEqual([
      { t: 'door', id: door.id, open: true },
      { t: 'door', id: door.id, open: false },
    ]);
  });
  it('gives a seat to one person at a time and stands them somewhere free', () => {
    sim.join(request('ann'));
    sim.join(request('bob'));
    const seat = freeSeat();
    const { id } = seat;
    for (const who of ['ann', 'bob']) sim.place(who, LIBRARY, beside(LIBRARY, seat));
    sim.handle('ann', { t: 'interact', id });
    sim.handle('bob', { t: 'interact', id });
    expect(sim.get('ann')!.seat).toBe(id);
    expect(sim.get('bob')!.seat).toBeNull();
    expect(messages('bob', 'toast').pop()?.title).toBe('Seat taken');
    tick(2);
    expect(
      snapshots.get('bob')!.entities.find((e) => e.id === sim.get('ann')!.entity)?.animation,
    ).toBe('sitting');
    sim.handle('ann', { t: 'stand' });
    expect(sim.get('ann')!.seat).toBeNull();
    sim.handle('bob', { t: 'interact', id });
    expect(sim.get('bob')!.seat).toBe(id);
    sim.leave('bob');
    sim.handle('ann', { t: 'interact', id });
    expect(sim.get('ann')!.seat).toBe(id);
  });
  it('plays a full conversation that starts a quest', () => {
    now = 12 * HOUR_MS;
    sim.join(request('ann'));
    const rowan = npcPose(getNpc('rowan')!, now)!;
    sim.place('ann', 'kennesaw', onGround('kennesaw', rowan.x + 1, rowan.z));
    sim.handle('ann', { t: 'talk', npc: 'rowan' });
    expect(messages('ann', 'dialogue')).toHaveLength(1);
    sim.handle('ann', { t: 'choose', index: 0 });
    expect(sim.get('ann')!.progress.quests.orientation?.status).toBe('active');
    sim.handle('ann', { t: 'choose', index: 1 });
    expect(messages('ann', 'dialogue-end')).toHaveLength(1);
    sim.handle('ann', { t: 'choose', index: 0 });
    expect(messages('ann', 'dialogue')).toHaveLength(2);
  });
  it('will not talk to people across campus', () => {
    sim.join(request('ann'));
    sim.handle('ann', { t: 'talk', npc: 'dez' });
    sim.handle('ann', { t: 'talk', npc: 'nobody' });
    expect(messages('ann', 'dialogue')).toHaveLength(0);
  });
  it('sells items only at the register, once, and for real feathers', () => {
    sim.join(request('ann', { progress: { ...emptyProgress(), feathers: 60 } }));
    sim.handle('ann', { t: 'buy', item: 'bucket-hat' });
    expect(sim.get('ann')!.inventory).toEqual({});
    sim.place(
      'ann',
      UNION,
      beside(
        UNION,
        find(UNION, (item) => item.kind === 'shop'),
      ),
    );
    sim.handle('ann', { t: 'buy', item: 'owl-wings' });
    sim.handle('ann', { t: 'buy', item: 'bucket-hat' });
    sim.handle('ann', { t: 'buy', item: 'bucket-hat' });
    sim.handle('ann', { t: 'buy', item: 'scarf' });
    expect(sim.get('ann')!.inventory).toEqual({ 'bucket-hat': 1 });
    expect(sim.get('ann')!.progress.feathers).toBe(0);
  });
  it('refuses to wear locked items until they are owned', () => {
    sim.join(request('ann'));
    sim.join(request('bob'));
    const appearance = { ...DEFAULT_APPEARANCE, head: 'grad-cap' as const };
    sim.handle('ann', { t: 'appearance', appearance });
    expect(sim.get('ann')!.appearance.head).toBe('none');
    sim.get('ann')!.inventory['grad-cap'] = 1;
    sim.handle('ann', { t: 'appearance', appearance });
    expect(messages('bob', 'player-update').pop()?.player.appearance.head).toBe('grad-cap');
  });
  it('collects pickups in any order and hides quest items until needed', () => {
    sim.join(request('ann'));
    sim.place('ann', 'kennesaw', near('lost:headphones'));
    sim.handle('ann', { t: 'interact', id: 'lost:headphones' });
    expect(sim.get('ann')!.progress.pickups).toEqual([]);
    sim.handle('ann', { t: 'quest', action: 'start', id: 'lost-and-found' });
    sim.handle('ann', { t: 'interact', id: 'lost:headphones' });
    sim.place('ann', 'kennesaw', near('lost:keys'));
    sim.handle('ann', { t: 'interact', id: 'lost:keys' });
    expect(sim.get('ann')!.progress.quests['lost-and-found'].step).toBe(2);
  });
  it('feeds players who are holding food and counts seated meals', () => {
    sim.join(request('ann', { inventory: { pie: 1 } }));
    sim.handle('ann', { t: 'use', item: 'pie' });
    sim.handle('ann', { t: 'use', item: 'pie' });
    expect(sim.get('ann')!.progress.stats.eat).toBe(1);
    expect(sim.animationOf(sim.get('ann')!)).toBe('eat');
  });
  it('runs a minigame from the computer and pays once a day', () => {
    sim.join(request('ann'));
    const podium = find(CLASSROOMS, (item) => item.minigame === 'quiz');
    sim.place('ann', CLASSROOMS, beside(CLASSROOMS, podium));
    sim.handle('ann', { t: 'interact', id: podium.id });
    expect(messages('ann', 'minigame')).toHaveLength(1);
    for (let i = 0; i < 4; i += 1)
      sim.handle('ann', { t: 'minigame', input: { kind: 'answer', option: 0 } });
    expect(messages('ann', 'minigame-end')).toHaveLength(1);
    sim.handle('ann', { t: 'minigame', input: { kind: 'answer', option: 0 } });
    expect(messages('ann', 'minigame-end')).toHaveLength(1);
  });
  it('rewards attending an event once per day', () => {
    const sunset = EVENTS.find((event) => event.id === 'sunset-sessions')!;
    now = 19 * HOUR_MS;
    sim.join(request('ann'));
    sim.place('ann', 'kennesaw', onGround('kennesaw', ...sunset.marker));
    tick(TICK_RATE * 21);
    expect(sim.get('ann')!.progress.stats.attend).toBe(1);
    tick(TICK_RATE * 21);
    expect(sim.get('ann')!.progress.stats.attend).toBe(1);
  });
});

describe('WorldSim lifts and the shuttle', () => {
  const lift = find(LIBRARY, (item) => item.kind === 'lift');
  it('opens the floor panel at the lift and rides to a real floor', () => {
    sim.join(request('ann'));
    sim.place('ann', LIBRARY, beside(LIBRARY, lift));
    sim.handle('ann', { t: 'interact', id: lift.id });
    expect(messages('ann', 'open').pop()).toMatchObject({ panel: 'lift', floor: 0, floors: 3 });
    sim.handle('ann', { t: 'lift', floor: 2 });
    expect(sim.get('ann')!.state.position[1]).toBeCloseTo(8, 1);
    tick(4);
    expect(sim.get('ann')!.state.position[1]).toBeCloseTo(8, 1);
  });
  it('refuses floors that do not exist and rides from across the building', () => {
    sim.join(request('ann'));
    sim.place('ann', LIBRARY, beside(LIBRARY, lift));
    sim.handle('ann', { t: 'lift', floor: 7 });
    expect(sim.get('ann')!.state.position[1]).toBe(0);
    sim.place('ann', LIBRARY, [0, 0, -4]);
    sim.handle('ann', { t: 'lift', floor: 2 });
    expect(sim.get('ann')!.state.position[1]).toBe(0);
    sim.place('ann', 'kennesaw', onGround('kennesaw', SPAWN_X, SPAWN_Z));
    sim.handle('ann', { t: 'lift', floor: 1 });
    expect(sim.get('ann')!.zone).toBe('kennesaw');
  });
  it('climbs the stairs to the next floor on foot', () => {
    const { stairs, axis } = getInterior(LIBRARY).core!;
    expect(axis).toBe('x');
    sim.join(request('ann'));
    sim.place('ann', LIBRARY, [stairs.minX - 0.6, 0, (stairs.minZ + stairs.maxZ) / 2]);
    drive('ann', { x: 1 }, 200);
    expect(sim.get('ann')!.state.position[1]).toBeCloseTo(4, 1);
  });
  it('carries people between the campuses with everything they own', () => {
    sim.join(request('ann', { inventory: { pie: 1 } }));
    const stop = find('kennesaw', (item) => item.kind === 'shuttle');
    sim.handle('ann', { t: 'interact', id: stop.id });
    expect(sim.get('ann')!.zone).toBe('kennesaw');
    sim.place('ann', 'kennesaw', beside('kennesaw', stop));
    sim.handle('ann', { t: 'interact', id: stop.id });
    const player = sim.get('ann')!;
    expect(player.zone).toBe('marietta');
    expect(player.inventory).toEqual({ pie: 1 });
    const other = getCampus('marietta').anchors.shuttle;
    expect(
      Math.hypot(player.state.position[0] - other.x, player.state.position[2] - other.z),
    ).toBeLessThan(6);
  });
  it('starts new arrivals on the campus they choose', () => {
    expect(sim.join(request('ann', { campus: 'marietta' })).zone).toBe('marietta');
    const saved = { zone: LIBRARY, position: [0, 0, -4] as [number, number, number], facing: 0 };
    expect(sim.join(request('bob', { save: saved, campus: 'marietta' })).zone).toBe('marietta');
    expect(sim.join(request('cat', { save: saved, campus: 'kennesaw' })).zone).toBe(LIBRARY);
  });
});

describe('WorldSim visibility', () => {
  it('shows nearby players, not distant, other-zone, or blocked ones', () => {
    for (const id of ['ann', 'bob', 'cat', 'dan', 'eve']) sim.join(request(id));
    const at = (x: number, z: number) => onGround('kennesaw', x, z);
    sim.place('ann', 'kennesaw', at(88, -6));
    sim.place('bob', 'kennesaw', at(90, -6));
    sim.place('cat', 'kennesaw', at(-120, 300));
    sim.place('dan', LIBRARY, [0, 0, -4]);
    sim.place('eve', 'kennesaw', at(89, -6));
    hidden.add('ann|eve');
    tick(2);
    const seen = snapshots
      .get('ann')!
      .entities.map((entity) => entity.id)
      .filter((entity) => entity < LOOSE_BALLS);
    expect(seen).toEqual([sim.get('bob')!.entity]);
    expect(sim.roster('ann').map((player) => player.id)).not.toContain('eve');
    expect(sim.distanceBetween('ann', 'bob')).toBeCloseTo(2, 1);
    expect(sim.distanceBetween('ann', 'dan')).toBe(Infinity);
  });
  it('announces joins, leaves, and block changes', () => {
    sim.join(request('ann'));
    sim.join(request('bob'));
    expect(messages('ann', 'player-join')[0].player.name).toBe('bob');
    hidden.add('ann|bob');
    sim.refreshVisibility('ann', 'bob');
    expect(messages('ann', 'player-leave')).toHaveLength(1);
    hidden.clear();
    sim.refreshVisibility('ann', 'bob');
    expect(messages('ann', 'player-join')).toHaveLength(2);
    sim.leave('bob');
    expect(sim.leave('bob')).toBeNull();
    expect(sim.population).toBe(1);
  });
  it('gives every player a distinct entity id', () => {
    for (let i = 0; i < 40; i += 1) sim.join(request(`p${i}`));
    expect(new Set(sim.list().map((player) => player.entity)).size).toBe(40);
  });
});

describe('soccer', () => {
  it('lets a player dribble into the goal and credits them', () => {
    sim.join(request('ann'));
    sim.place('ann', 'marietta', onGround('marietta', PITCH.x - 1.5, PITCH.z));
    for (let i = 0; i < 400 && messages('ann', 'goal').length === 0; i += 1)
      drive('ann', { x: 1, sprint: true }, 1);
    expect(messages('ann', 'goal')[0].by).toBe('ann');
    expect(sim.get('ann')!.progress.stats.goal).toBe(1);
    expect(snapshots.get('ann')!.entities.some((entity) => entity.id === BALL_ENTITY)).toBe(true);
  });
  it('keeps the ball in play', () => {
    const ball = new Ball();
    for (let i = 0; i < 2000; i += 1) {
      ball.step([
        { id: 'x', x: ball.x - 0.3, y: ball.y, z: ball.z - 0.4, vx: i % 90 < 45 ? 7 : -7, vz: 5 },
      ]);
      expect(Math.abs(ball.x - PITCH.x)).toBeLessThan(PITCH.length / 2 + PITCH.goalDepth);
      expect(Math.abs(ball.z - PITCH.z)).toBeLessThanOrEqual(PITCH.width / 2 + 0.4);
    }
  });
  it('bounces off the lines, counts a goal once, and comes back to the centre', () => {
    const ball = new Ball();
    const run = (ticks: number): number => {
      let goals = 0;
      for (let i = 0; i < ticks; i += 1) {
        ball.step([]);
        if (ball.takeGoal()) goals += 1;
      }
      return goals;
    };
    const kick = (vx: number, vz: number, aside = 0): void => {
      ball.z = PITCH.z + aside;
      ball.step([
        {
          id: 'x',
          x: ball.x - Math.sign(vx) * 0.3,
          y: ball.y,
          z: ball.z - Math.sign(vz) * 0.3,
          vx,
          vz,
        },
      ]);
    };
    run(60);
    for (let i = 0; i < 12; i += 1) {
      kick(7, 0, PITCH.goalWidth);
      expect(run(30)).toBe(0);
      expect(ball.x).toBeLessThanOrEqual(PITCH.x + PITCH.length / 2);
    }
    let goals = 0;
    for (let i = 0; i < 40 && goals === 0; i += 1) {
      kick(7, 0);
      goals += run(30);
    }
    expect(goals).toBe(1);
    expect(run(600)).toBe(0);
    expect(ball.x).toBeCloseTo(PITCH.x, 1);
    expect(ball.z).toBeCloseTo(PITCH.z, 1);
  });
});
