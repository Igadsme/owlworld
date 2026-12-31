import { beforeEach, describe, expect, it } from 'vitest';
import { COURSES, courseKey, CLASSES_NEEDED } from '../../shared/activities/classes';
import { emptyProgress, type Progress } from '../../shared/activities/quests';
import { DEFAULT_APPEARANCE } from '../../shared/core/appearance';
import { TICK_RATE } from '../../shared/core/controller';
import { DAY_MS, HOUR_MS } from '../../shared/env/clock';
import { isHeld, lessonsOn, termOf, YEAR_DAYS } from '../../shared/env/calendar';
import { activeEvents, clubKey, daysLabel, EVENTS, hoursUntil } from '../../shared/env/events';
import { daysKnown, metKey, type Moment } from '../../shared/npc/character';
import { getNpcs } from '../../shared/npc/npcs';
import { npcPose } from '../../shared/npc/routine';
import { parseClientMessage, type ServerMessage } from '../../shared/protocol/messages';
import { GATHERING_MS, Gatherings } from '../../shared/sim/Gatherings';
import { WorldSim } from '../../shared/sim/WorldSim';
import { getCampus } from '../../shared/world/campus';
import { getZone } from '../../shared/world/zones';
import { onGround } from '../support/places';

const [SX, SZ] = getCampus('kennesaw').anchors.spawn;
let sim: WorldSim;
let now: number;
let sent: { to: string; message: ServerMessage }[];
let hidden: Set<string>;
let group: Set<string>;

/** Presence is looked at twice a second, so whole seconds can pass in one go. */
const seconds = (count: number): void => {
  for (let i = 0; i < count * TICK_RATE; i += 1) {
    now += 1000 / TICK_RATE;
    sim.step();
  }
};
const join = (id: string, x = SX, progress: Partial<Progress> = {}): void => {
  sim.join({
    id,
    name: id,
    appearance: DEFAULT_APPEARANCE,
    guest: false,
    staff: false,
    progress: { ...emptyProgress(), ...progress },
    inventory: {},
  });
  sim.place(id, 'kennesaw', onGround('kennesaw', x, SZ), 0);
};
const got = <T extends ServerMessage['t']>(to: string, t: T) =>
  sent
    .filter((it) => it.to === to && it.message.t === t)
    .map((it) => it.message as Extract<ServerMessage, { t: T }>);
const list = (id: string) => got(id, 'gatherings').at(-1)?.list ?? [];
const stats = (id: string) => sim.get(id)!.progress.stats;

beforeEach(() => {
  // Monday, in the middle of the night, when nothing else is going on.
  now = 3 * HOUR_MS;
  sent = [];
  hidden = new Set();
  group = new Set();
  sim = new WorldSim(
    {
      send: (to, message) => sent.push({ to, message }),
      sendBinary: () => undefined,
      hidden: (a, b) => hidden.has(`${a}|${b}`) || hidden.has(`${b}|${a}`),
      grouped: (a, b) => group.has(a) && group.has(b),
    },
    () => now,
  );
});

describe('the campus week', () => {
  it('has its own events on its own days', () => {
    const at = (day: number, hour: number) =>
      activeEvents(day * DAY_MS + hour * HOUR_MS).map(({ id }) => id);
    expect(at(2, 12)).toEqual(['midday-market', 'career-fair']);
    expect(at(9, 12)).toContain('career-fair');
    expect(at(3, 12)).not.toContain('career-fair');
    expect(daysLabel([1, 3])).toBe('Tuesday and Thursday');
    expect(daysLabel()).toBe('Every day');
    const fair = { days: [2] };
    expect(hoursUntil(10, (day) => isHeld(fair, day), 12 * HOUR_MS)).toBeCloseTo(46);
    expect(hoursUntil(10, (day) => isHeld({}, day), 12 * HOUR_MS)).toBeCloseTo(22);
    expect(hoursUntil(10, () => false, 0)).toBe(Infinity);
  });

  it('has a year with exams, graduation, breaks, and a quiet summer', () => {
    const year = Array.from({ length: YEAR_DAYS }, (_, day) => termOf(day));
    expect(new Set(year).size).toBe(5);
    expect(termOf(-1)).toBe(termOf(YEAR_DAYS - 1));
    const on = (day: number) => EVENTS.filter((event) => isHeld(event, day)).map(({ id }) => id);
    year.forEach((term, day) => {
      const today = on(day);
      expect(today.includes('commencement')).toBe(term === 'graduation');
      expect(today.includes('finals-breakfast')).toBe(term === 'exams');
      expect(today.includes('lantern-evening')).toBe(term === 'break');
      // What happens every day keeps happening, because quests count on it.
      expect(today).toContain('sunset-sessions');
      if (term === 'exams') expect(today).not.toContain('film-night');
      if (term === 'break') expect(lessonsOn(undefined, day)).toBe(false);
    });
  });

  it('places every event and class somewhere real', () => {
    for (const { area, indoors, campus } of EVENTS) {
      expect(Boolean(area) !== Boolean(indoors)).toBe(true);
      if (indoors) expect(getZone(indoors).campus).toBe(campus);
    }
    for (const { zone, campus } of COURSES) {
      expect(getZone(zone).campus).toBe(campus);
      expect(
        getZone(zone).interactables.filter(({ tag }) => tag === 'classroom').length,
      ).toBeGreaterThan(20);
    }
  });
});

describe('classes and clubs', () => {
  const course = COURSES[0];
  const free = (): string => {
    const taken = new Set(
      getNpcs().flatMap((npc) =>
        [0, 0.5, 1].map((later) => npcPose(npc, now + later * HOUR_MS)?.seatId),
      ),
    );
    return getZone(course.zone).interactables.find(
      ({ kind, tag, id }) => kind === 'seat' && tag === 'classroom' && !taken.has(id),
    )!.id;
  };
  const attend = (day: number): void => {
    now = day * DAY_MS + (course.start + 0.1) * HOUR_MS;
    const id = free();
    const seat = getZone(course.zone).interactables.find((item) => item.id === id)!;
    sim.place('ann', course.zone, [seat.x, seat.y, seat.z], 0);
    sim.handle('ann', { t: 'interact', id });
    expect(sim.get('ann')!.seat).toBe(id);
    seconds(32);
    sim.handle('ann', { t: 'stand' });
  };

  it('count a class once a day for whoever signed up and sat down', () => {
    join('ann', SX, { quests: { 'first-class': { status: 'active', step: 0, count: 0 } } });
    attend(0);
    expect(stats('ann')[courseKey(course.id)]).toBeUndefined();

    sim.handle('ann', { t: 'join', what: 'class', id: course.id, on: true });
    expect(stats('ann')[courseKey(course.id)]).toBe(0);
    attend(2);
    expect(stats('ann')[courseKey(course.id)]).toBe(1);
    expect(sim.get('ann')!.progress.quests['first-class'].status).toBe('done');
    attend(2);
    expect(stats('ann')[courseKey(course.id)]).toBe(1);

    // Tuesday is not one of its days.
    attend(8);
    expect(stats('ann')[courseKey(course.id)]).toBe(1);
    attend(4);
    const before = sim.get('ann')!.progress.feathers;
    // Nobody teaches on graduation day.
    attend(7);
    expect(stats('ann')[courseKey(course.id)]).toBe(2);
    attend(9);
    expect(stats('ann')[courseKey(course.id)]).toBe(CLASSES_NEEDED);
    expect(sim.get('ann')!.progress.feathers).toBeGreaterThanOrEqual(before + 75);
    expect(sim.get('ann')!.progress.achievements).toContain('enrolled');

    // What is finished stays finished.
    sim.handle('ann', { t: 'join', what: 'class', id: course.id, on: false });
    expect(stats('ann')[courseKey(course.id)]).toBe(CLASSES_NEEDED);
  }, 20_000);

  it('cannot be collected or made up', () => {
    join('ann');
    for (const { id } of COURSES) sim.handle('ann', { t: 'join', what: 'class', id, on: true });
    expect(Object.keys(stats('ann')).filter((key) => key.startsWith('course:'))).toHaveLength(3);
    expect(got('ann', 'toast').some(({ kind }) => kind === 'warning')).toBe(true);
    sim.handle('ann', { t: 'join', what: 'class', id: COURSES[0].id, on: false });
    expect(stats('ann')[courseKey(COURSES[0].id)]).toBeUndefined();
    const before = { ...stats('ann') };
    for (const id of ['nonsense', '__proto__', 'feathers', 'stargazing-club'])
      sim.handle('ann', { t: 'join', what: 'class', id, on: true });
    sim.handle('ann', { t: 'join', what: 'club', id: 'secret', on: true });
    sim.handle('ann', { t: 'join', what: 'club', id: 'film-club', on: false });
    expect(stats('ann')).toEqual(before);
  });

  it('thanks club members twice at their own meeting', () => {
    const [ramble] = EVENTS.filter(({ id }) => id === 'morning-ramble');
    join('ann');
    join('ben', SX + 3);
    sim.handle('ann', { t: 'join', what: 'club', id: 'trail-club', on: true });
    expect(stats('ann')[clubKey('trail-club')]).toBe(1);
    // The first Saturday of the summer term.
    now = 12 * DAY_MS + 9.2 * HOUR_MS;
    for (const id of ['ann', 'ben'])
      sim.place(id, 'kennesaw', onGround('kennesaw', ...ramble.marker), 0);
    seconds(21);
    const thanks = (id: string) =>
      got(id, 'toast').find(({ title }) => title === ramble.name)?.body;
    expect(thanks('ann')).toContain(`+${ramble.reward * 2} feathers`);
    expect(thanks('ben')).toContain(`+${ramble.reward} feathers`);
  });

  it('counts an indoor event anywhere in its building', () => {
    join('ann');
    now = 2 * DAY_MS + 10.2 * HOUR_MS;
    const fair = EVENTS.find(({ id }) => id === 'career-fair')!;
    const { spawn } = getZone(fair.indoors!);
    sim.place('ann', fair.indoors!, spawn, 0);
    seconds(21);
    expect(stats('ann')['attended:career-fair']).toBe(2);
  });
});

describe('gatherings', () => {
  const gather = (
    id: string,
    kind: 'picnic' | null = 'picnic',
    audience: 'everyone' | 'group' = 'everyone',
  ) => sim.handle(id, { t: 'gather', kind, audience });

  it('are seen by everyone, count who is there, and thank them once a day', () => {
    join('ann');
    join('ben', SX + 60);
    gather('ann');
    expect(list('ben')).toMatchObject([{ host: 'ann', kind: 'picnic', here: 1 }]);
    seconds(25);
    expect(sim.get('ann')!.progress.feathers).toBe(20);

    sim.place('ben', 'kennesaw', onGround('kennesaw', SX + 4, SZ), 0);
    seconds(25);
    expect(list('ann')[0].here).toBe(2);
    expect(sim.get('ann')!.progress.feathers).toBe(30);
    expect(sim.get('ben')!.progress.feathers).toBe(30);
    expect(stats('ann').hosted).toBe(1);
    seconds(25);
    expect(sim.get('ben')!.progress.feathers).toBe(30);
  });

  it('end when the host says so, walks away, leaves, or time runs out', () => {
    join('ann');
    join('ben', SX + 4);
    gather('ann');
    gather('ann', null);
    expect(list('ben')).toEqual([]);
    // Nobody can fill the list by starting and stopping.
    gather('ann');
    expect(list('ben')).toEqual([]);
    seconds(11);
    gather('ann');
    expect(list('ben')).toHaveLength(1);
    gather('ann');
    expect(sim.gatheringsFor('ben')).toHaveLength(1);
    sim.place('ann', 'kennesaw', onGround('kennesaw', SX + 70, SZ), 0);
    seconds(3);
    expect(list('ben')).toEqual([]);
    seconds(11);
    gather('ann');
    sim.leave('ann');
    expect(list('ben')).toEqual([]);
    gather('ben');
    now += GATHERING_MS;
    seconds(3);
    expect(sim.gatheringsFor('ben')).toEqual([]);
  });

  it('stay private to a group, and away from blocked people', () => {
    for (const [i, id] of ['ann', 'ben', 'cat'].entries()) join(id, SX + i * 2);
    group = new Set(['ann', 'ben']);
    gather('ann', 'picnic', 'group');
    expect(sim.gatheringsFor('ben')).toHaveLength(1);
    expect(sim.gatheringsFor('cat')).toEqual([]);
    seconds(25);
    expect(sim.get('cat')!.progress.feathers).toBe(20);
    expect(list('ann')[0].here).toBe(2);
    hidden.add('ann|ben');
    sim.refreshVisibility('ann', 'ben');
    expect(list('ben')).toEqual([]);
  });

  it('cannot be started from a vehicle, and forget people who rested', () => {
    const held = new Gatherings();
    const place = { zone: 'kennesaw' as const, position: [0, 0, 0] };
    const plan = { kind: 'study' as const, audience: 'everyone' as const };
    expect(held.start({ id: 'a', name: 'a' }, place, plan, 0)).toBe(true);
    expect(held.end('a', 0)).toBe(true);
    expect(held.end('a', 0)).toBe(false);
    expect(held.start({ id: 'a', name: 'a' }, place, plan, 9_000)).toBe(false);
    expect(held.start({ id: 'a', name: 'a' }, place, plan, 11_000)).toBe(true);
    expect(held.size).toBe(1);
  });
});

describe('talking to the crowd', () => {
  const near = (): string => {
    now = 12 * HOUR_MS;
    const npc = getNpcs().find((one) => {
      const pose = one.named ? null : npcPose(one, now);
      return pose?.zone === 'kennesaw' && pose.motion === 'stand';
    })!;
    const { x, z } = npcPose(npc, now)!;
    sim.place('ann', 'kennesaw', onGround('kennesaw', x + 1, z), 0);
    return npc.id;
  };
  const said = () => got('ann', 'dialogue').at(-1);

  it('is remembered, and leads to places', () => {
    join('ann');
    const npc = near();
    sim.handle('ann', { t: 'talk', npc });
    const held = stats('ann')[metKey(npc)];
    expect(daysKnown(held)).toBe(1);
    sim.handle('ann', { t: 'choose', index: said()!.choices.indexOf('Can you tell me the way?') });
    expect(said()!.way).toBeUndefined();
    sim.handle('ann', { t: 'choose', index: 0 });
    expect(said()).toMatchObject({ way: { zone: 'kennesaw', label: 'Horace W. Sturgis Library' } });
    sim.handle('ann', { t: 'choose', index: 0 });
    expect(got('ann', 'dialogue-end')).toHaveLength(1);
    sim.handle('ann', { t: 'talk', npc });
    expect(stats('ann')[metKey(npc)]).toBe(held);
  });

  it('may use fresh words, and never waits for somebody who left', async () => {
    let answer: (line: string | null) => void = () => undefined;
    const moments: Moment[] = [];
    sim = new WorldSim(
      {
        send: (to, message) => sent.push({ to, message }),
        sendBinary: () => undefined,
        line: (moment) => {
          moments.push(moment);
          return new Promise((done) => (answer = done));
        },
      },
      () => now,
    );
    join('ann');
    const npc = near();
    sim.handle('ann', { t: 'talk', npc });
    expect(said()).toBeUndefined();
    // Whoever writes the line learns nothing about the player.
    expect(JSON.stringify(moments)).not.toContain('ann"');
    answer('The $& fountain is loud today.');
    await Promise.resolve();
    expect(said()!.text).toContain('The $& fountain is loud today.');
    expect(said()!.text).not.toContain(moments[0].scripted);

    sim.handle('ann', { t: 'choose', index: 99 });
    const before = sent.length;
    sim.handle('ann', { t: 'talk', npc });
    sim.handle('ann', { t: 'choose', index: 99 });
    answer('Too late.');
    await Promise.resolve();
    expect(sent.slice(before).some(({ message }) => message.t === 'dialogue')).toBe(false);
  });
});

describe('group pictures', () => {
  it('call the people close by, and not too often', () => {
    join('ann');
    join('ben', SX + 4);
    join('cat', SX + 40);
    join('dee', SX + 2);
    hidden.add('ann|dee');
    sim.handle('ann', { t: 'photo-call' });
    sim.handle('ann', { t: 'photo-call' });
    expect(got('ben', 'photo-call')).toEqual([
      { t: 'photo-call', from: 'ann', name: 'ann', inMs: 3000 },
    ]);
    expect(got('cat', 'photo-call')).toEqual([]);
    expect(got('dee', 'photo-call')).toEqual([]);
    expect(stats('ann').photo).toBe(1);
    seconds(7);
    sim.handle('ann', { t: 'photo-call' });
    expect(got('ben', 'photo-call')).toHaveLength(2);
  });
});

it('refuses malformed student life messages', () => {
  for (const message of [
    { t: 'join', what: 'gang', id: 'x', on: true },
    { t: 'join', what: 'club', id: '', on: true },
    { t: 'join', what: 'club', id: 'film-club', on: 'yes' },
    { t: 'gather', kind: 'riot', audience: 'everyone' },
    { t: 'gather', kind: 'study', audience: 'staff' },
    { t: 'gather', kind: 'study', audience: 'everyone', title: 'anything I like' },
    { t: 'photo-call', people: 50 },
  ])
    expect(parseClientMessage(JSON.stringify(message)), JSON.stringify(message)).toBeNull();
});
