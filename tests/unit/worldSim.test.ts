import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../shared/core/appearance';
import { IDLE_INPUT, MOVEMENT, TICK_RATE, type CharacterInput } from '../../shared/core/controller';
import { HOUR_MS } from '../../shared/env/clock';
import { emptyProgress } from '../../shared/activities/quests';
import { getNpcs } from '../../shared/npc/npcs';
import { npcPose } from '../../shared/npc/routine';
import { BALL_ENTITY, decodeSnapshot, type Snapshot } from '../../shared/protocol/binary';
import type { ServerMessage } from '../../shared/protocol/messages';
import { Ball } from '../../shared/sim/Ball';
import { WorldSim, type JoinRequest } from '../../shared/sim/WorldSim';
import { SOCCER } from '../../shared/world/campus';
import { getZone } from '../../shared/world/zones';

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
const nearNpcFree = (zone: 'library'): string =>
  getZone(zone).interactables.find(
    (item) =>
      item.kind === 'seat' &&
      item.tag === 'study' &&
      !getNpcs().some((npc) =>
        [0, 0.5, 1].some((h) => npcPose(npc, now + h * HOUR_MS)?.seatId === item.id),
      ),
  )!.id;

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
    drive('ann', { z: -1 }, 30);
    const snap = snapshots.get('ann')!;
    expect(snap.ack).toBe(30);
    expect(snap.self.position[2]).toBeLessThan(80);
    expect(snap.self.animation).toBe('walking');
  });
  it('ignores input floods, so sending faster does not move faster', () => {
    sim.join(request('ann'));
    const start = sim.get('ann')!.state.position[2];
    let next = 1;
    for (let i = 0; i < 30; i += 1) {
      const burst = Array.from({ length: 12 }, () => ({ ...IDLE_INPUT, z: -1, sprint: true }));
      sim.receiveInputs('ann', next, burst);
      next += burst.length;
      tick();
    }
    const travelled = start - sim.get('ann')!.state.position[2];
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
    drive('ann', { jump: true }, 6);
    expect(sim.get('ann')!.state.position[1]).toBeGreaterThan(0.5);
    tick(60);
    expect(sim.get('ann')!.state.position[1]).toBe(0);
  });
  it('restores legal saves and rejects tampered ones', () => {
    const ok = sim.join(
      request('ann', { save: { zone: 'library', position: [0, 0, 9], facing: 1 } }),
    );
    expect(ok.zone).toBe('library');
    const inWall = sim.join(
      request('bob', { save: { zone: 'campus', position: [64, 0, 8], facing: 0 } }),
    );
    expect(inWall.state.position[2]).toBeGreaterThan(70);
    const nowhere = sim.join(
      request('cat', { save: { zone: 'moon', position: [NaN, 0, 0], facing: 0 } }),
    );
    expect(nowhere.zone).toBe('campus');
  });
});

describe('WorldSim interaction', () => {
  it('enters and leaves buildings only from the door', () => {
    sim.join(request('ann'));
    sim.handle('ann', { t: 'interact', id: 'enter:library' });
    expect(sim.get('ann')!.zone).toBe('campus');
    sim.place('ann', 'campus', [0, 0, -29]);
    sim.handle('ann', { t: 'interact', id: 'enter:library' });
    expect(sim.get('ann')!.zone).toBe('library');
    expect(messages('ann', 'zone').pop()?.zone).toBe('library');
    sim.handle('ann', { t: 'interact', id: 'exit:library' });
    expect(sim.get('ann')!.zone).toBe('campus');
    expect(sim.get('ann')!.state.position[2]).toBeCloseTo(-29.2, 1);
  });
  it('toggles doors for everyone inside and closes them later', () => {
    const door = getZone('founders').interactables.find((item) => item.kind === 'door')!;
    sim.join(request('ann'));
    sim.join(request('bob'));
    sim.place('ann', 'founders', [door.x, 0, door.z + 1]);
    sim.place('bob', 'founders', [door.x + 3, 0, door.z + 3]);
    sim.handle('ann', { t: 'interact', id: door.id });
    expect(messages('bob', 'door')).toEqual([{ t: 'door', id: door.id, open: true }]);
    drive('ann', { z: -1 }, 40);
    expect(sim.get('ann')!.state.position[2]).toBeLessThan(door.z - 1);
    tick(TICK_RATE * 14);
    expect(messages('bob', 'door').pop()).toEqual({ t: 'door', id: door.id, open: false });
  });
  it('gives a seat to one person at a time and stands them somewhere free', () => {
    sim.join(request('ann'));
    sim.join(request('bob'));
    const id = nearNpcFree('library');
    const seat = getZone('library').interactables.find((item) => item.id === id)!;
    for (const who of ['ann', 'bob']) sim.place(who, 'library', [seat.x, 0, seat.z + 1.2]);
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
    sim.place('ann', 'campus', [3.6, 0, 79]);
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
    const register = getZone('bookstore').interactables.find((item) => item.kind === 'shop')!;
    sim.place('ann', 'bookstore', [register.x - 1.2, 0, register.z]);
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
    sim.place('ann', 'campus', [94, 0, -30]);
    sim.handle('ann', { t: 'interact', id: 'lost:headphones' });
    expect(sim.get('ann')!.progress.pickups).toEqual([]);
    sim.handle('ann', { t: 'quest', action: 'start', id: 'lost-and-found' });
    sim.handle('ann', { t: 'interact', id: 'lost:headphones' });
    sim.place('ann', 'campus', [-89, 0, 66]);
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
    const podium = getZone('founders').interactables.find((item) => item.minigame === 'quiz')!;
    sim.place('ann', 'founders', [podium.x, 0, podium.z + 1.2]);
    sim.handle('ann', { t: 'interact', id: podium.id });
    expect(messages('ann', 'minigame')).toHaveLength(1);
    for (let i = 0; i < 4; i += 1)
      sim.handle('ann', { t: 'minigame', input: { kind: 'answer', option: 0 } });
    expect(messages('ann', 'minigame-end')).toHaveLength(1);
    sim.handle('ann', { t: 'minigame', input: { kind: 'answer', option: 0 } });
    expect(messages('ann', 'minigame-end')).toHaveLength(1);
  });
  it('rewards attending an event once per day', () => {
    now = 19 * HOUR_MS;
    sim.join(request('ann'));
    sim.place('ann', 'campus', [104, 0, -36]);
    tick(TICK_RATE * 21);
    expect(sim.get('ann')!.progress.stats.attend).toBe(1);
    tick(TICK_RATE * 21);
    expect(sim.get('ann')!.progress.stats.attend).toBe(1);
  });
});

describe('WorldSim visibility', () => {
  it('shows nearby players, not distant, other-zone, or blocked ones', () => {
    for (const id of ['ann', 'bob', 'cat', 'dan', 'eve']) sim.join(request(id));
    sim.place('ann', 'campus', [0, 0, 70]);
    sim.place('bob', 'campus', [2, 0, 70]);
    sim.place('cat', 'campus', [0, 0, -70]);
    sim.place('dan', 'library', [0, 0, 9]);
    sim.place('eve', 'campus', [1, 0, 70]);
    hidden.add('ann|eve');
    tick(2);
    const seen = snapshots.get('ann')!.entities.map((entity) => entity.id);
    expect(seen).toEqual([sim.get('bob')!.entity]);
    expect(sim.roster('ann').map((player) => player.id)).not.toContain('eve');
    expect(sim.distanceBetween('ann', 'bob')).toBe(2);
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
    sim.place('ann', 'campus', [SOCCER.x - 1.5, 0, SOCCER.z]);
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
        { id: 'x', x: ball.x - 0.3, y: 0, z: ball.z - 0.4, vx: i % 90 < 45 ? 7 : -7, vz: 5 },
      ]);
      expect(Math.abs(ball.x - SOCCER.x)).toBeLessThan(SOCCER.length / 2 + SOCCER.goalDepth);
      expect(Math.abs(ball.z - SOCCER.z)).toBeLessThanOrEqual(SOCCER.width / 2 + 0.4);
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
      ball.z = SOCCER.z + aside;
      ball.step([
        { id: 'x', x: ball.x - Math.sign(vx) * 0.3, y: 0, z: ball.z - Math.sign(vz) * 0.3, vx, vz },
      ]);
    };
    run(60);
    for (let i = 0; i < 12; i += 1) {
      kick(7, 0, SOCCER.goalWidth);
      expect(run(30)).toBe(0);
      expect(ball.x).toBeLessThanOrEqual(SOCCER.x + SOCCER.length / 2);
    }
    let goals = 0;
    for (let i = 0; i < 40 && goals === 0; i += 1) {
      kick(7, 0);
      goals += run(30);
    }
    expect(goals).toBe(1);
    expect(run(600)).toBe(0);
    expect(ball.x).toBeCloseTo(SOCCER.x, 1);
    expect(ball.z).toBeCloseTo(SOCCER.z, 1);
  });
});
