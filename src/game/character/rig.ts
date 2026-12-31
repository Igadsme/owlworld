import * as THREE from 'three';

/**
 * Bone order is fixed: geometry, poses and the people file all refer to bones by number.
 * scripts/assets/people.py writes the same list, and a test compares the two.
 * The bones of the face and the hair at the end are our own: `face.ts` adds them when the file is read.
 */
const SIDE = [
  'clav',
  'arm',
  'fore',
  'hand',
  'thumb',
  'knuckle',
  'finger',
  'thigh',
  'shin',
  'foot',
  'toe',
  'eye',
  'lid',
] as const;
const FACE = ['brow', 'corner'] as const;
export type SidedBone = (typeof SIDE)[number] | (typeof FACE)[number];
type CentreBone = 'hips' | 'spine' | 'chest' | 'neck' | 'head' | 'jaw' | 'mane';
export type BoneName = CentreBone | `${SidedBone}${'L' | 'R'}`;
export const BONES: readonly BoneName[] = [
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'jaw',
  ...SIDE.map((bone): BoneName => `${bone}L`),
  ...SIDE.map((bone): BoneName => `${bone}R`),
  ...FACE.map((bone): BoneName => `${bone}L`),
  ...FACE.map((bone): BoneName => `${bone}R`),
  // Long hair hangs from this one.
  'mane',
];
/** These bones slide instead of turning: brows and the corners of the mouth. */
export const FIRST_SLIDING = BONES.indexOf('browL');
export const LAST_SLIDING = FIRST_SLIDING + FACE.length * 2 - 1;
export const BONE = Object.fromEntries(BONES.map((name, i) => [name, i])) as Record<
  BoneName,
  number
>;

const SIDED_PARENT: Record<SidedBone, CentreBone | SidedBone> = {
  clav: 'chest',
  arm: 'clav',
  fore: 'arm',
  hand: 'fore',
  thumb: 'hand',
  knuckle: 'hand',
  finger: 'knuckle',
  thigh: 'hips',
  shin: 'thigh',
  foot: 'shin',
  toe: 'foot',
  eye: 'head',
  lid: 'head',
  brow: 'head',
  corner: 'head',
};

export const PARENT: readonly number[] = BONES.map((name) => {
  if (name === 'hips') return -1;
  if (name === 'spine') return BONE.hips;
  if (name === 'chest') return BONE.spine;
  if (name === 'neck') return BONE.chest;
  if (name === 'head') return BONE.neck;
  if (name === 'jaw' || name === 'mane') return BONE.head;
  const side = name.slice(-1);
  const parent = SIDED_PARENT[name.slice(0, -1) as SidedBone];
  return BONE[parent as BoneName] ?? BONE[`${parent}${side}` as BoneName];
});

/** Bones at one person's joints, three numbers each in metres. The model faces +Z; left is +X. */
export function createSkeleton(joints: Float32Array): {
  root: THREE.Bone;
  bones: THREE.Bone[];
  skeleton: THREE.Skeleton;
} {
  const bones = BONES.map((name) => {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.rotation.order = 'YXZ';
    return bone;
  });
  bones.forEach((bone, i) => {
    if (PARENT[i] >= 0) bones[PARENT[i]].add(bone);
  });
  placeBones(bones, joints);
  bones[0].updateMatrixWorld(true);
  return { root: bones[0], bones, skeleton: new THREE.Skeleton(bones) };
}

export function placeBones(bones: readonly THREE.Bone[], joints: Float32Array): void {
  bones.forEach((bone, i) => {
    const at = i * 3;
    const up = PARENT[i] * 3;
    if (up < 0) bone.position.set(joints[at], joints[at + 1], joints[at + 2]);
    else
      bone.position.set(
        joints[at] - joints[up],
        joints[at + 1] - joints[up + 1],
        joints[at + 2] - joints[up + 2],
      );
  });
}

/** Resets the pose and recomputes the bind matrices after a change of body shape. */
export function rebind(skeleton: THREE.Skeleton, joints: Float32Array): void {
  skeleton.boneInverses.forEach((inverse, i) =>
    inverse.makeTranslation(-joints[i * 3], -joints[i * 3 + 1], -joints[i * 3 + 2]),
  );
}
