import * as THREE from 'three';
import type { Appearance } from '../../../shared/core/appearance';
import { clamp, damp, wrapAngle } from '../../../shared/core/math';
import { buildPerson, LODS, type PersonModel } from '../character/build';
import type { PeopleLibrary } from '../character/library';
import type { PeopleKit } from '../character/material';
import { Animator, HIP, measure, plantFeet, type Build, type ClipName } from '../character/poses';
import { makeUmbrella } from '../character/umbrella';
import { BONE, BONES, createSkeleton, placeBones, rebind } from '../character/rig';

/** Same look, same body: crowds and repeat visits share buffers instead of rebuilding them. */
class ModelCache {
  private readonly entries = new Map<string, { model: PersonModel; users: number }>();

  knows(look: Appearance): boolean {
    return this.entries.has(JSON.stringify(look));
  }

  acquire(look: Appearance, library: PeopleLibrary): { key: string; model: PersonModel } {
    const key = JSON.stringify(look);
    const entry = this.entries.get(key) ?? { model: buildPerson(library, look), users: 0 };
    entry.users += 1;
    this.entries.set(key, entry);
    return { key, model: entry.model };
  }

  release(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    entry.users -= 1;
    if (entry.users > 0) return;
    for (const geometry of entry.model.lods) geometry.dispose();
    this.entries.delete(key);
  }

  get size(): number {
    return this.entries.size;
  }
}

const DOWN = new THREE.Vector3(0, -1, 0);
const PHONE = new THREE.BoxGeometry(0.074, 0.152, 0.009);
const PHONE_BODY = new THREE.MeshStandardMaterial({ color: '#15171c', roughness: 0.35 });
const PHONE_SCREEN = new THREE.MeshStandardMaterial({
  color: '#20242c',
  emissive: '#a9c4e8',
  emissiveIntensity: 0.75,
  roughness: 0.2,
});

export const characterModels = new ModelCache();

export interface CharacterFrame {
  x: number;
  y: number;
  z: number;
  facing: number;
  clip: ClipName;
  speed: number;
  /** Ground height near the feet, for people close enough to see them on steps and slopes. */
  ground?: (x: number, z: number) => number;
  /** A point in the world to look at. */
  watch?: readonly [number, number, number];
  speaking?: boolean;
  /** Under an open umbrella; the number picks its colour. */
  umbrella?: number;
  /** Turns of the cranks, for somebody on a bicycle. */
  crank?: number;
}

export type Detail = 0 | 1 | 2;

/** One animated body. Distance decides its mesh detail and how often its bones update. */
export class CharacterView {
  readonly group = new THREE.Group();
  readonly animator: Animator;
  private readonly bones: THREE.Bone[];
  private readonly skeleton: THREE.Skeleton;
  private readonly mesh: THREE.SkinnedMesh;
  private readonly steps: [number, number] = [0, 0];
  private readonly attention = { yaw: 0, pitch: 0 };
  private model: PersonModel;
  private build: Build;
  private key: string;
  private phone: THREE.Mesh | null = null;
  private umbrella: THREE.Group | null = null;
  private detail: Detail = 0;
  private owed = 0;

  constructor(
    look: Appearance,
    private readonly kit: PeopleKit,
    private readonly shadows: boolean,
    seed = 0,
  ) {
    const { key, model } = characterModels.acquire(look, kit.library);
    this.key = key;
    this.model = model;
    this.build = measure(model.joints);
    const rig = createSkeleton(model.joints);
    this.bones = rig.bones;
    this.skeleton = rig.skeleton;
    this.animator = new Animator(seed, this.build);
    this.mesh = new THREE.SkinnedMesh(model.lods[0], kit.material);
    this.mesh.add(rig.root);
    this.mesh.bind(this.skeleton);
    this.mesh.castShadow = shadows;
    this.mesh.receiveShadow = shadows;
    // Bones move vertices outside the rest bounds; a fixed generous sphere keeps culling correct.
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.7);
    this.group.add(this.mesh);
  }

  /** Eye height above the ground when standing, in metres. */
  get height(): number {
    return this.model.height;
  }

  setLook(look: Appearance): void {
    if (JSON.stringify(look) === this.key) return;
    const { key, model } = characterModels.acquire(look, this.kit.library);
    characterModels.release(this.key);
    this.key = key;
    this.model = model;
    this.build = measure(model.joints);
    this.animator.resize(this.build);
    this.mesh.geometry = model.lods[this.detail];
    placeBones(this.bones, model.joints);
    rebind(this.skeleton, model.joints);
  }

  setDetail(detail: Detail): void {
    if (detail === this.detail) return;
    this.detail = Math.min(detail, LODS - 1) as Detail;
    this.mesh.geometry = this.model.lods[this.detail];
  }

  /** `skip` leaves the bones alone this frame; the skipped time is made up on the next one. */
  update(frame: CharacterFrame, dt: number, skip = false): void {
    this.group.position.set(frame.x, frame.y, frame.z);
    this.group.rotation.y = frame.facing + Math.PI;
    this.owed += dt;
    if (skip) return;
    const { animator, model } = this;
    animator.play(frame.clip);
    this.hold(frame.clip === 'phone' || frame.clip === 'sit-phone');
    animator.voice = frame.speaking ? 1 : 0;
    animator.attention = this.watching(frame);
    const pose = animator.update(this.owed, frame.speed, frame.crank);
    this.feel(frame, this.owed);
    this.owed = 0;
    const hips = plantFeet(pose, this.build, this.steps);
    for (let i = 0; i < BONES.length; i += 1)
      this.bones[i].rotation.set(pose[i * 3], pose[i * 3 + 1], pose[i * 3 + 2]);
    const { joints } = model;
    this.bones[0].position.set(joints[0] + pose[HIP], hips, joints[2] + pose[HIP + 2]);
    this.shelter(frame.umbrella);
  }

  /** A phone in the right hand, made the first time it is needed. */
  private hold(phone: boolean): void {
    if (this.phone) this.phone.visible = phone && this.detail < 2;
    if (this.phone || !phone) return;
    const side = [PHONE_BODY, PHONE_BODY, PHONE_BODY, PHONE_BODY, PHONE_SCREEN, PHONE_BODY];
    this.phone = new THREE.Mesh(PHONE, side);
    const { joints } = this.model;
    const [hand, knuckle] = [BONE.handR, BONE.knuckleR];
    const reach = new THREE.Vector3().fromArray(joints, knuckle * 3);
    reach.sub(new THREE.Vector3().fromArray(joints, hand * 3));
    this.phone.quaternion.setFromUnitVectors(DOWN, reach.clone().normalize());
    this.phone.rotateY(Math.PI / 2);
    this.phone.position.copy(reach).multiplyScalar(0.95);
    this.phone.position.x += 0.024;
    this.bones[hand].add(this.phone);
  }

  /**
   * Holds an umbrella over the head. The arm keeps still against the chest, so the umbrella hangs
   * on the chest too and stays upright while the hand would not.
   */
  private shelter(seed: number | undefined): void {
    if (this.umbrella) this.umbrella.visible = seed !== undefined;
    if (seed === undefined) return;
    this.bones[BONE.armR].rotation.set(-0.5, 0, 0.06);
    this.bones[BONE.foreR].rotation.set(-1.75, 0.35, 0);
    this.bones[BONE.handR].rotation.set(0.1, 0, 0);
    if (this.umbrella) return;
    this.umbrella = makeUmbrella(seed);
    const chest = this.bones[BONE.chest];
    this.mesh.updateWorldMatrix(true, true);
    this.bones[BONE.knuckleR].getWorldPosition(this.umbrella.position);
    chest.worldToLocal(this.umbrella.position);
    this.umbrella.rotation.z = 0.05;
    chest.add(this.umbrella);
  }

  /** Reads the ground under each foot, so that steps and slopes bend the right knee. */
  private feel(frame: CharacterFrame, dt: number): void {
    const { ground } = frame;
    const ease = damp(14, dt);
    const turn = frame.facing + Math.PI;
    (['footL', 'footR'] as const).forEach((bone, i) => {
      let height = 0;
      if (ground) {
        const side = this.model.joints[BONE[bone] * 3];
        const x = frame.x + Math.cos(turn) * side + Math.sin(turn) * 0.05;
        const z = frame.z - Math.sin(turn) * side + Math.cos(turn) * 0.05;
        height = clamp(ground(x, z) - frame.y, -0.24, 0.24);
      }
      this.steps[i] += (height - this.steps[i]) * ease;
    });
  }

  private watching({
    watch,
    x,
    y,
    z,
    facing,
  }: CharacterFrame): { yaw: number; pitch: number } | null {
    if (!watch) return null;
    const dx = watch[0] - x;
    const dz = watch[2] - z;
    const yaw = wrapAngle(Math.atan2(dx, dz) - facing - Math.PI);
    // Someone behind your back goes unnoticed.
    if (Math.abs(yaw) > 1.9) return null;
    this.attention.yaw = yaw;
    this.attention.pitch = Math.atan2(watch[1] - y - this.model.height, Math.hypot(dx, dz));
    return this.attention;
  }

  setShadow(cast: boolean): void {
    this.mesh.castShadow = cast && this.shadows;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.skeleton.dispose();
    characterModels.release(this.key);
    this.key = '';
  }
}
