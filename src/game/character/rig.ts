import * as THREE from 'three';

/** Bone order is fixed: geometry and poses both refer to bones by index. */
export const BONES = [
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'armL',
  'foreL',
  'handL',
  'armR',
  'foreR',
  'handR',
  'thighL',
  'shinL',
  'footL',
  'thighR',
  'shinR',
  'footR',
] as const;
export type BoneName = (typeof BONES)[number];
export const BONE = Object.fromEntries(BONES.map((name, i) => [name, i])) as Record<
  BoneName,
  number
>;

/** Rest positions in metres. The model faces +Z, so its left side is +X. */
export const JOINT: Record<BoneName, [number, number, number]> = {
  hips: [0, 0.86, 0],
  spine: [0, 0.96, 0],
  chest: [0, 1.12, 0],
  neck: [0, 1.34, 0],
  head: [0, 1.4, 0],
  armL: [0.165, 1.262, 0],
  foreL: [0.18, 1.02, 0],
  handL: [0.19, 0.79, 0],
  armR: [-0.165, 1.262, 0],
  foreR: [-0.18, 1.02, 0],
  handR: [-0.19, 0.79, 0],
  thighL: [0.09, 0.84, 0],
  shinL: [0.095, 0.46, 0],
  footL: [0.095, 0.09, 0],
  thighR: [-0.09, 0.84, 0],
  shinR: [-0.095, 0.46, 0],
  footR: [-0.095, 0.09, 0],
};

const PARENT: Record<BoneName, BoneName | null> = {
  hips: null,
  spine: 'hips',
  chest: 'spine',
  neck: 'chest',
  head: 'neck',
  armL: 'chest',
  foreL: 'armL',
  handL: 'foreL',
  armR: 'chest',
  foreR: 'armR',
  handR: 'foreR',
  thighL: 'hips',
  shinL: 'thighL',
  footL: 'shinL',
  thighR: 'hips',
  shinR: 'thighR',
  footR: 'shinR',
};

export function createSkeleton(): {
  root: THREE.Bone;
  bones: THREE.Bone[];
  skeleton: THREE.Skeleton;
} {
  const bones = BONES.map((name) => {
    const bone = new THREE.Bone();
    bone.name = name;
    return bone;
  });
  BONES.forEach((name, i) => {
    const parent = PARENT[name];
    const [x, y, z] = JOINT[name];
    if (parent) {
      const [px, py, pz] = JOINT[parent];
      bones[i].position.set(x - px, y - py, z - pz);
      bones[BONE[parent]].add(bones[i]);
    } else bones[i].position.set(x, y, z);
    bones[i].rotation.order = 'YXZ';
  });
  bones[0].updateMatrixWorld(true);
  return { root: bones[0], bones, skeleton: new THREE.Skeleton(bones) };
}
