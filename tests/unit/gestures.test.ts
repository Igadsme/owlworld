import { beforeEach, describe, expect, it } from 'vitest';
import { emptyProgress } from '../../shared/activities/quests';
import { DEFAULT_APPEARANCE } from '../../shared/core/appearance';
import { TICK_RATE } from '../../shared/core/controller';
import { distance2d, wrapAngle } from '../../shared/core/math';
import { HOUR_MS } from '../../shared/env/clock';
import { getNpcs } from '../../shared/npc/npcs';
import { npcPose } from '../../shared/npc/routine';
import { decodeSnapshot, type Duet, type Snapshot } from '../../shared/protocol/binary';
import { parseClientMessage, type ServerMessage } from '../../shared/protocol/messages';
import { DUET_GAP, WorldSim } from '../../shared/sim/WorldSim';
import { getCampus } from '../../shared/world/campus';
import { LIBRARY, onGround } from '../support/places';

const [SX, SZ] = getCampus('kennesaw').anchors.spawn;
let sim: WorldSim;
let now: number;
let sent: { to: string; message: ServerMessage }[];
let snaps: Map<string, Snapshot>;
let hidden: Set<string>;

const tick = (count = 1): void => {
  for (let i = 0; i < count; i += 1) {
    now += 1000 / TICK_RATE;
    sim.step();
  }
};
const join = (id: string, x: number, z = SZ): void => {
  sim.join({
    id,
    name: id,
    appearance: DEFAULT_APPEARANCE,
    guest: false,
    staff: false,
    progress: emptyProgress(),
    inventory: {},
  });
  sim.place(id, 'kennesaw', onGround('kennesaw', x, z), 0);
};
const gesture = (from: string, to: string, kind: Duet): void =>
  sim.handle(from, { t: 'gesture', kind, to });
const got = (to: string, t: ServerMessage['t']) =>
  sent.filter((it) => it.to === to && it.message.t === t).map((it) => it.message);
const doing = (id: string) => {
  tick(2);
  return snaps.get(id)!.self.animation;
};

beforeEach(() => {
  now = 11 * HOUR_MS;
  sent = [];
  snaps = new Map();
  hidden = new Set();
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
  join('ann', SX);
  join('ben', SX + 1.8);
  tick(4);
});

describe('gestures for two', () => {
  it('happen only once both have agreed, face to face at arm’s length', () => {
    gesture('ann', 'ben', 'high-five');
    expect(got('ben', 'gesture-offer')).toEqual([
      { t: 'gesture-offer', from: 'ann', name: 'ann', kind: 'high-five' },
    ]);
    expect(doing('ann')).toBe('idle');
    expect(doing('ben')).toBe('idle');

    // Ben cannot turn a high five into a hug.
    gesture('ben', 'ann', 'hug');
    expect(doing('ann')).toBe('high-five');
    expect(doing('ben')).toBe('high-five');
    const [ann, ben] = [sim.get('ann')!.state, sim.get('ben')!.state];
    expect(
      distance2d(ann.position[0], ann.position[2], ben.position[0], ben.position[2]),
    ).toBeCloseTo(DUET_GAP['high-five'], 3);
    expect(Math.abs(wrapAngle(ann.facing - ben.facing))).toBeCloseTo(Math.PI, 3);
    const toward = Math.atan2(
      -(ben.position[0] - ann.position[0]),
      -(ben.position[2] - ann.position[2]),
    );
    expect(wrapAngle(toward - ann.facing)).toBeCloseTo(0, 3);
    expect(got('ann', 'gesture')).toEqual([{ t: 'gesture', with: 'ben', kind: 'high-five' }]);

    tick(3 * TICK_RATE);
    expect(doing('ann')).toBe('idle');
    // The answer used the offer up.
    sent = [];
    gesture('ben', 'ann', 'high-five');
    expect(got('ann', 'gesture')).toEqual([]);
    expect(got('ann', 'gesture-offer')).toHaveLength(1);
  });

  it('cannot reach across campus, through walls between zones, or past a block', () => {
    join('cat', SX + 9);
    gesture('ann', 'cat', 'hug');
    gesture('ann', 'ann', 'hug');
    gesture('ann', 'nobody', 'hug');
    hidden.add('ann|ben');
    gesture('ann', 'ben', 'hug');
    hidden.clear();
    sim.place('ben', LIBRARY, [0, 0, 0], 0);
    gesture('ann', 'ben', 'hug');
    expect(sent.filter((it) => it.message.t.startsWith('gesture'))).toEqual([]);
  });

  it('forget an offer after a while, and refuse a flood of them', () => {
    for (let i = 0; i < 40; i += 1) gesture('ann', 'ben', 'handshake');
    expect(got('ben', 'gesture-offer')).toHaveLength(1);
    tick(13 * TICK_RATE);
    gesture('ben', 'ann', 'handshake');
    expect(got('ann', 'gesture')).toEqual([]);
    expect(doing('ann')).toBe('idle');
  });

  it('leave somebody alone who is busy', () => {
    sim.handle('ben', { t: 'emote', emote: 'wave' });
    sim.get('ben')!.seat = 'some-chair';
    gesture('ann', 'ben', 'fist-bump');
    expect(got('ben', 'gesture-offer')).toEqual([]);
    expect(got('ann', 'toast')).toEqual([{ t: 'toast', kind: 'info', title: 'ben is busy' }]);
    sim.get('ben')!.seat = null;
  });

  it('work with people of the campus who are standing about', () => {
    const standing = getNpcs().flatMap((npc) => {
      const pose = npcPose(npc, now);
      return pose?.zone === 'kennesaw' && pose.motion === 'stand' ? [{ npc, pose }] : [];
    });
    expect(standing.length).toBeGreaterThan(3);
    const done = standing.filter(({ npc, pose }) => {
      sim.place('ann', 'kennesaw', onGround('kennesaw', pose.x + 1.4, pose.z), 0);
      sent = [];
      gesture('ann', npc.id, 'handshake');
      if (got('ann', 'gesture').length === 0) return false;
      const [x, , z] = sim.get('ann')!.state.position;
      expect(distance2d(x, z, pose.x, pose.z)).toBeCloseTo(DUET_GAP.handshake, 3);
      return true;
    });
    expect(done.length).toBeGreaterThan(standing.length / 2);
    const walking = getNpcs().find((npc) => npcPose(npc, now)?.motion === 'walk')!;
    const far = npcPose(walking, now)!;
    if (far.zone === 'kennesaw') {
      sim.place('ann', 'kennesaw', onGround('kennesaw', far.x + 1, far.z), 0);
      sent = [];
      gesture('ann', walking.id, 'hug');
      expect(got('ann', 'gesture')).toEqual([]);
    }
  });

  it('are messages the server checks before anything else', () => {
    const parse = (value: unknown) => parseClientMessage(JSON.stringify(value));
    expect(parse({ t: 'gesture', kind: 'hug', to: 'ben' })).not.toBeNull();
    expect(parse({ t: 'gesture', kind: 'punch', to: 'ben' })).toBeNull();
    expect(parse({ t: 'gesture', kind: 'hug' })).toBeNull();
    expect(parse({ t: 'gesture', kind: 'hug', to: 'x'.repeat(500) })).toBeNull();
    expect(parse({ t: 'gesture', kind: 'hug', to: 'ben', accept: true })).toBeNull();
  });
});
