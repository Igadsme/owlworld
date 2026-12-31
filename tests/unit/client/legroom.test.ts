import { describe, expect, it } from 'vitest';
import { Animator, type Build, type ClipName } from '../../../src/game/character/poses';
import { BONE } from '../../../src/game/character/rig';

const BUILD: Build = {
  hips: 0.95,
  thigh: 0.42,
  shin: 0.42,
  ankle: 0.08,
  drop: 0.05,
  heel: -0.06,
  ball: 0.12,
};

/** How far one heel ends up below the hip joint, and how far ahead of it. */
function heel(clip: ClipName, lowFloor: boolean): { below: number; ahead: number } {
  const animator = new Animator(0, BUILD);
  animator.lowFloor = lowFloor;
  animator.play(clip);
  let pose = animator.update(0.5);
  for (let i = 0; i < 20; i += 1) pose = animator.update(0.1);
  const thigh = pose[BONE.hips * 3] + pose[BONE.thighL * 3];
  const shin = thigh + pose[BONE.shinL * 3];
  return {
    below: BUILD.thigh * Math.cos(thigh) + BUILD.shin * Math.cos(shin),
    ahead: -BUILD.thigh * Math.sin(thigh) - BUILD.shin * Math.sin(shin),
  };
}

describe('legs in a car', () => {
  // A sedan's seat is 0.42 m above the road and its floor about 0.2 m.
  it.each(['driving', 'sitting', 'sit-wave'] as const)('stay above the floor when %s', (clip) => {
    const { below, ahead } = heel(clip, true);
    expect(below).toBeLessThan(0.18);
    expect(ahead).toBeLessThan(0.85);
  });

  it('hang down to the ground from a chair', () => {
    expect(heel('sitting', false).below).toBeGreaterThan(0.3);
  });
});
