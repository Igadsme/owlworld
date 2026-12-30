import { describe, expect, it } from 'vitest';
import { MOVEMENT } from '../../shared/core/controller';
import { DAY_MS, HOUR_MS } from '../../shared/env/clock';
import { EVENTS } from '../../shared/env/events';
import { getQuest, QUESTS } from '../../shared/activities/quests';
import { crowdDialogue, DIALOGUE, dialogueNode } from '../../shared/npc/dialogue';
import { getNpc, getNpcs } from '../../shared/npc/npcs';
import roster from '../../shared/npc/data/roster.json';
import { buildRoster } from '../../shared/npc/walks';
import { eventVenue } from '../../shared/npc/roster';
import { getLeg, npcPose } from '../../shared/npc/routine';
import { campusOf, getCampus, isOutdoors } from '../../shared/world/campus';
import { getInterior } from '../../shared/world/interiors';
import type { CollisionWorld } from '../../shared/core/collision';
import type { ZoneId } from '../../shared/world/types';
import { createCollision, getZone } from '../../shared/world/zones';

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
        if (previous === slot) return;
        for (const part of getLeg(previous.spot, slot.spot).legs) {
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
              const y = floorY ?? getCampus(campusOf(part.zone)).height(x, z);
              if (collision.overlaps(x, y, z, 0.15, MOVEMENT.height))
                expect.fail(`${npc.id} clips something in ${part.zone} at ${x},${z}`);
            }
          }
        }
      });
  });
  it('move continuously at walking speed', () => {
    for (const npc of getNpcs().slice(0, 30)) {
      let before = npcPose(npc, 0);
      for (let t = 500; t < DAY_MS; t += 500) {
        const now = npcPose(npc, t);
        if (before && now && before.zone === now.zone) {
          const moved = Math.hypot(now.x - before.x, now.z - before.z);
          if (moved > npc.walkSpeed * 0.5 + 0.05)
            expect.fail(`${npc.id} jumped ${moved}m at hour ${t / HOUR_MS}`);
        }
        before = now;
      }
    }
  });
  it('never share a seat', () => {
    for (let hour = 0; hour < 24; hour += 0.5) {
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
      const time = ((event.start + event.end) / 2 + 0.3) * HOUR_MS;
      const crowd = getNpcs().filter((npc) => {
        const pose = npcPose(npc, time);
        return (
          pose?.zone === event.campus &&
          pose.x > event.area.minX &&
          pose.x < event.area.maxX &&
          pose.z > event.area.minZ &&
          pose.z < event.area.maxZ
        );
      });
      expect(crowd.length, event.id).toBeGreaterThanOrEqual(3);
    }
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
  it('generates crowd small talk about what they are doing', () => {
    const npc = getNpcs().find((candidate) => !candidate.named)!;
    const time = 12 * HOUR_MS;
    const pose = npcPose(npc, time)!;
    const tree = crowdDialogue(npc, pose, time);
    expect(tree.plan.text).toContain(npc.name);
    expect(dialogueNode(npc, pose, time, 'start')).toBeDefined();
    expect(dialogueNode(npc, pose, time, '__proto__')).toBeUndefined();
  });
});
