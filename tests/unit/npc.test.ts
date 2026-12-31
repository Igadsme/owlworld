import { describe, expect, it } from 'vitest';
import { MOVEMENT } from '../../shared/core/controller';
import { DAY_MS, HOUR_MS, isFoul } from '../../shared/env/clock';
import { distance2d } from '../../shared/core/math';
import { CLUBS, clubKey, EVENTS } from '../../shared/env/events';
import { getQuest, QUESTS } from '../../shared/activities/quests';
import {
  askedPlaces,
  daysKnown,
  greeting,
  type Listener,
  meetAgain,
  metKey,
  sharedClub,
  temperOf,
  wayTo,
} from '../../shared/npc/character';
import { crowdDialogue, DIALOGUE, dialogueNode } from '../../shared/npc/dialogue';
import { getNpc, getNpcs } from '../../shared/npc/npcs';
import roster from '../../shared/npc/data/roster.json';
import { buildRoster, waysBetween } from '../../shared/npc/walks';
import { eventVenue } from '../../shared/npc/roster';
import { getLeg, npcPose } from '../../shared/npc/routine';
import { campusOf, getCampus, isOutdoors } from '../../shared/world/campus';
import { getInterior, riserHeight } from '../../shared/world/interiors';
import type { CollisionWorld } from '../../shared/core/collision';
import type { ZoneId } from '../../shared/world/types';
import { createCollision, getZone } from '../../shared/world/zones';
import { LIBRARY, UNION } from '../support/places';

const collisions = new Map<ZoneId, CollisionWorld>();
const collisionOf = (id: ZoneId): CollisionWorld => {
  let collision = collisions.get(id);
  if (!collision) {
    collision = createCollision(id);
    for (const box of getZone(id).boxes) if (box.id) collision.openDoors.add(box.id);
    collisions.set(id, collision);
  }
  return collision;
};

describe('NPC routines', () => {
  it('leaves the height of a walk unasked for, because indoors it needs the whole building', () => {
    let walking = 0;
    for (const npc of getNpcs()) {
      const pose = npcPose(npc, 9.05 * HOUR_MS);
      if (pose?.motion !== 'walk') continue;
      walking += 1;
      expect(Object.getOwnPropertyDescriptor(pose, 'y')?.get).toBeTypeOf('function');
      expect(Number.isFinite(pose.y)).toBe(true);
    }
    expect(walking).toBeGreaterThan(0);
  });
  it('ships the roster that the campus, rooms, and schedules lead to', () => {
    // When this fails, something people depend on has moved: run `npm run npcs`.
    expect(buildRoster()).toEqual(roster);
  }, 60_000);

  it('are identical for every observer at the same time', () => {
    const time = DAY_MS * 3 + 9.3 * HOUR_MS;
    for (const npc of getNpcs()) expect(npcPose(npc, time)).toEqual(npcPose(npc, time));
  });
  it('never walk through walls or furniture', () => {
    for (const npc of getNpcs())
      npc.schedule.forEach((slot, i) => {
        const previous = npc.schedule[(i + npc.schedule.length - 1) % npc.schedule.length];
        for (const part of waysBetween(previous, slot).flatMap((ends) => getLeg(...ends).legs)) {
          // Stair flights are straight and have their own checks.
          if (part.toFloor !== undefined) continue;
          const collision = collisionOf(part.zone);
          const floorY = isOutdoors(part.zone)
            ? null
            : part.floor * getInterior(part.zone).floorHeight;
          // The first and last hops step on and off seats, so only the walk between is checked.
          for (let p = 2; p < part.points.length - 1; p += 1) {
            const [ax, az] = part.points[p - 1];
            const [bx, bz] = part.points[p];
            const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.3);
            for (let s = 0; s <= steps; s += 1) {
              const x = ax + ((bx - ax) * s) / steps;
              const z = az + ((bz - az) * s) / steps;
              const y =
                floorY === null
                  ? getCampus(campusOf(part.zone)).height(x, z)
                  : floorY + riserHeight(getInterior(part.zone), part.floor, x, z);
              if (collision.overlaps(x, y, z, 0.15, MOVEMENT.height))
                expect.fail(`${npc.id} clips something in ${part.zone} at ${x},${z}`);
            }
          }
        }
      });
  });
  it('move continuously at walking speed', () => {
    getNpcs().forEach((npc, i) => {
      // Everybody gets a different day, so that weekends and rain have their turn.
      const start = (i % 30) * DAY_MS;
      let before = npcPose(npc, start);
      const quickest = Math.max(...npc.schedule.map((slot) => slot.hurry ?? 1)) * 1.2;
      for (let t = start + 500; t < start + DAY_MS * 1.2; t += 500) {
        const now = npcPose(npc, t);
        if (before && now && before.zone === now.zone) {
          const moved = Math.hypot(now.x - before.x, now.z - before.z);
          if (moved > npc.walkSpeed * quickest * 0.5 + 0.05)
            expect.fail(`${npc.id} jumped ${moved}m at hour ${t / HOUR_MS}`);
        }
        before = now;
      }
    });
  });
  it('never share a seat', () => {
    // Two weeks see every weekday, and both dry and wet weather.
    for (let hour = 0; hour < 24 * 14; hour += 0.5) {
      const taken = new Set<string>();
      for (const npc of getNpcs()) {
        const pose = npcPose(npc, hour * HOUR_MS);
        if (!pose?.seatId) continue;
        const seat = `${pose.zone} ${pose.seatId}`;
        expect(taken.has(seat), `${seat} at ${hour}`).toBe(false);
        taken.add(seat);
      }
    }
  });
  it('gather at campus events', () => {
    for (const event of EVENTS) {
      expect(eventVenue(event.id)).toBeDefined();
      const time =
        (event.days?.[0] ?? 0) * DAY_MS + ((event.start + event.end) / 2 + 0.3) * HOUR_MS;
      const crowd = getNpcs().filter((npc) => {
        const pose = npcPose(npc, time);
        const { area, indoors } = event;
        if (!area) return pose !== null && pose.zone === indoors;
        return (
          pose?.zone === event.campus &&
          pose.x > area.minX &&
          pose.x < area.maxX &&
          pose.z > area.minZ &&
          pose.z < area.maxZ
        );
      });
      expect(crowd.length, event.id).toBeGreaterThanOrEqual(3);
    }
  });
  it('line up for food, hurry to class, and stand together in small groups', () => {
    const doing = (activity: string, time: number) =>
      getNpcs()
        .map((npc) => npcPose(npc, time))
        .filter((pose) => pose?.activity === activity && pose.motion === 'stand');
    const lunches = [12.2, 12.6, 13, 13.4].map((hour) => doing('queueing', hour * HOUR_MS).length);
    expect(Math.max(...lunches)).toBeGreaterThanOrEqual(4);
    const dry = Array.from({ length: 30 }, (_, day) => day * DAY_MS + 22 * HOUR_MS).find(
      (time) => !isFoul(time) && !isFoul(time - 3 * HOUR_MS),
    )!;
    const together = doing('chatting', dry).filter(
      (one, _, all) =>
        all.filter(
          (other) =>
            other!.zone === one!.zone && distance2d(one!.x, one!.z, other!.x, other!.z) < 1.3,
        ).length > 1,
    );
    expect(together.length).toBeGreaterThanOrEqual(10);
    expect(getNpcs().some((npc) => npc.schedule.some((slot) => slot.hurry))).toBe(true);
  });
  it('stay away from classrooms at the weekend and from benches in the rain', () => {
    const inClass = (day: number) =>
      getNpcs().filter((npc) => npcPose(npc, day * DAY_MS + 11 * HOUR_MS)?.activity === 'in class')
        .length;
    expect(inClass(2)).toBeGreaterThan(8);
    expect(inClass(5)).toBeLessThan(inClass(2) / 4);
    const sitting = (time: number) =>
      getNpcs().filter((npc) => {
        const pose = npcPose(npc, time);
        return (
          pose && isOutdoors(pose.zone) && pose.activity === 'relaxing' && pose.motion === 'sit'
        );
      }).length;
    const days = Array.from({ length: 60 }, (_, day) => day * DAY_MS + 15.5 * HOUR_MS);
    const mean = (times: number[]) =>
      times.reduce((sum, time) => sum + sitting(time), 0) / times.length;
    const wet = days.filter((time) => isFoul(time) && isFoul(time - 4 * HOUR_MS));
    const dry = days.filter((time) => !isFoul(time) && !isFoul(time - 4 * HOUR_MS));
    expect(mean(dry)).toBeGreaterThan(2);
    expect(mean(wet)).toBeLessThan(mean(dry) / 3);
  });
  it('sleep, eat, and study at sensible hours', () => {
    const at = (hour: number, zone: string): number =>
      getNpcs().filter((npc) => npcPose(npc, hour * HOUR_MS)?.zone === zone).length;
    expect(at(12.6, 'kennesaw/the-commons')).toBeGreaterThan(10);
    expect(at(3, 'kennesaw') + at(3, 'marietta')).toBeLessThan(10);
    expect(at(15.5, 'kennesaw/sturgis-library')).toBeGreaterThan(3);
  });
});

describe('dialogue', () => {
  it('has no dangling choices and only starts real quests', () => {
    for (const [npc, tree] of Object.entries(DIALOGUE)) {
      expect(getNpc(npc), npc).toBeDefined();
      for (const node of Object.values(tree)) {
        expect(node.choices.some((choice) => !choice.next) || node.choices.length > 0).toBe(true);
        for (const choice of node.choices) {
          if (choice.next) expect(tree[choice.next], `${npc}:${choice.next}`).toBeDefined();
          if (choice.startQuest)
            expect(getQuest(choice.startQuest), choice.startQuest).toBeDefined();
        }
      }
    }
  });
  it('lets every quest be started by talking to someone', () => {
    const offered = new Set(
      Object.values(DIALOGUE).flatMap((tree) =>
        Object.values(tree).flatMap((node) => node.choices.flatMap((c) => c.startQuest ?? [])),
      ),
    );
    expect(offered.size).toBe(QUESTS.length);
  });
  const listener: Listener = { name: 'Robin', zone: 'kennesaw', x: 57, z: 16, stats: {} };
  it('has people remember who they met, each in their own way', () => {
    const crowd = getNpcs().filter((candidate) => !candidate.named);
    expect(new Set(crowd.map(({ id }) => temperOf(id))).size).toBe(4);
    let held: number | undefined;
    const said: string[] = [];
    for (const day of [3, 3, 4, 5, 6, 7]) {
      held = meetAgain(held, day);
      said.push(greeting(crowd[0], { ...listener, stats: { [metKey(crowd[0].id)]: held } }));
    }
    expect(daysKnown(held)).toBe(5);
    expect(said[0]).not.toContain('Robin');
    expect(said[1]).toBe(said[0]);
    expect(said[2]).toContain('Robin');
    expect(said[4]).not.toBe(said[3]);
    expect(said[5]).toBe(said[4]);
    expect(daysKnown(meetAgain(9_999, 40))).toBe(999);
  });

  it('gives true directions from outdoors and from inside a building', () => {
    for (const zone of ['kennesaw', 'marietta'] as const)
      expect(askedPlaces(zone).map(({ campus }) => campus)).toEqual(Array(4).fill(zone));
    const [library] = askedPlaces('kennesaw');
    // The library stands to the west of the green, 170 metres away.
    expect(wayTo(library, listener)).toMatch(
      /^West from here, about 2 minutes on foot\. It is close to/,
    );
    expect(wayTo(library, { ...listener, zone: LIBRARY, x: 5, z: 5 })).toContain('practically');
    expect(wayTo(library, { ...listener, zone: UNION, x: 5, z: 5 })).toMatch(
      /^Out the front door, then /,
    );
  });

  it('brings up a club that both belong to', () => {
    const stats = Object.fromEntries(CLUBS.map(({ id }) => [clubKey(id), 1]));
    const members = getNpcs().filter((npc) => sharedClub(npc, { ...listener, stats }));
    expect(members.length).toBeGreaterThan(50);
    expect(members.length).toBeLessThan(200);
    expect(getNpcs().some((npc) => sharedClub(npc, listener))).toBe(false);
  });

  it('generates crowd small talk about what they are doing', () => {
    const npc = getNpcs().find((candidate) => !candidate.named)!;
    const time = 12 * HOUR_MS;
    const pose = npcPose(npc, time)!;
    const tree = crowdDialogue(npc, pose, time, listener);
    expect(tree.plan.text).toContain(npc.name);
    expect(dialogueNode(npc, pose, time, 'start', listener)).toBeDefined();
    expect(dialogueNode(npc, pose, time, '__proto__', listener)).toBeUndefined();
  });
});
