import * as THREE from 'three';
import type { Appearance } from '../../../shared/core/appearance';
import { clamp, damp, wrapAngle } from '../../../shared/core/math';
import { likeness } from '../../../shared/core/people';
import { accessorise } from '../character/accessorise';
import { dressAvatar, frameOf, type Dress, type Frame } from '../character/avatars';
import { LODS } from '../character/wear';
import type { PeopleKit } from '../character/material';
import {
  Animator,
  drinking,
  HIP,
  LID_REST,
  LID_SHUT,
  measure,
  PLANTED,
  plantFeet,
  type Build,
  type ClipName,
  type Pose,
} from '../character/poses';
import { isDuet } from '../../../shared/protocol/binary';
import type { Sex } from '../character/motion';
import { makeProp, type Prop } from '../character/props';
import { handAt, reachFor } from '../character/reach';
import { makeUmbrella } from '../character/umbrella';
import { Sway } from '../character/sway';
import type { Expression, Mouth } from '../character/face';
import {
  BONE,
  createSkeleton,
  FIRST_SLIDING,
  LAST_SLIDING,
  PARENT,
  placeBones,
} from '../character/rig';

/** Somebody's measures, known at once, and what they are drawn with, which arrives a little later. */
interface PersonModel {
  frame: Frame;
  /** Head, outfit, and accessories. Empty until the files are here. */
  dresses: Dress[];
  ready: Promise<void>;
}

/** Same look, same body: crowds and repeat visits share buffers instead of rebuilding them. */
class ModelCache {
  private readonly entries = new Map<string, { model: PersonModel; users: number }>();

  knows(look: Appearance): boolean {
    return this.entries.has(JSON.stringify(look));
  }

  acquire(look: Appearance, kit: PeopleKit): { key: string; model: PersonModel } {
    const key = JSON.stringify(look);
    const entry = this.entries.get(key) ?? { model: this.make(key, look, kit), users: 0 };
    entry.users += 1;
    this.entries.set(key, entry);
    return { key, model: entry.model };
  }

  private make(key: string, look: Appearance, kit: PeopleKit): PersonModel {
    const frame = frameOf(kit.wardrobe, look);
    const model: PersonModel = { frame, dresses: [], ready: Promise.resolve() };
    model.ready = dressAvatar(kit.wardrobe, look, frame, kit.direct).then(({ head, body }) => {
      // Whoever has left in the meantime needs no clothes.
      if (this.entries.get(key)?.model !== model) {
        this.undress(look, [head, body], kit);
        return;
      }
      model.dresses.push(head, body, ...accessorise(kit, look, frame, head, body));
    });
    model.ready.catch((error: unknown) => console.error(error));
    return model;
  }

  release(key: string, kit: PeopleKit): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    entry.users -= 1;
    if (entry.users > 0) return;
    this.entries.delete(key);
    const { dresses } = entry.model;
    if (dresses.length) this.undress(JSON.parse(key) as Appearance, dresses, kit);
  }

  private undress(look: Appearance, [head, body, extra]: Dress[], kit: PeopleKit): void {
    const { person, outfit } = likeness(look);
    head.material.dispose();
    body.material.dispose();
    for (const lod of extra?.lods ?? []) lod.dispose();
    kit.wardrobe.giveBack(person, 'head');
    kit.wardrobe.giveBack(outfit, 'body');
  }

  get size(): number {
    return this.entries.size;
  }
}

/** Clips in which somebody stands on the spot with both feet on the ground. */
const STANDING = new Set<ClipName>([
  'idle',
  'talk',
  'phone',
  'wave',
  'clap',
  'point',
  'shrug',
  'eat',
  'browse',
  'call',
  'sip',
]);

const HOLDS: Partial<Record<ClipName, Prop>> = {
  phone: 'phone',
  'sit-phone': 'phone',
  call: 'phone',
  sip: 'cup',
  'sit-sip': 'cup',
  'sit-read': 'book',
  'sit-write': 'pen',
};

/** The order in which scripts/assets/avatars.py stores them. */
export const SHAPES = [
  'open',
  'aa',
  'ee',
  'oh',
  'oo',
  'press',
  'teeth',
  'smile',
  'frown',
  'blink',
  'squint',
  'raise-left',
  'raise-right',
  'raise',
  'lower',
] as const;
type ShapeName = (typeof SHAPES)[number];

const IDENTITY = new THREE.Matrix4();
const GOAL = new THREE.Vector3();
const TURN = new THREE.Quaternion();
const BODY = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0);
/** Screen towards the head, lower end towards the mouth. */
const EAR = new THREE.Euler(0.35, Math.PI / 2, 0, 'YXZ');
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
  /** What their voice does to their mouth. */
  mouth?: Mouth | null;
  feeling?: Partial<Expression>;
  /** They hold the camera they look into with their left hand. */
  selfie?: boolean;
  /** A ball between their hands: its middle in the world, and its radius. */
  ball?: readonly [x: number, y: number, z: number, radius: number] | null;
  /** Under an open umbrella; the number picks its colour. */
  umbrella?: number;
  /** Turns of the cranks, for somebody on a bicycle. */
  crank?: number;
  /** In a car, where the floor is close under the seat. */
  car?: boolean;
}

export type Detail = 0 | 1 | 2;

/** One animated body. Distance decides its mesh detail and how often its bones update. */
export class CharacterView {
  readonly group = new THREE.Group();
  readonly animator: Animator;
  private readonly bones: THREE.Bone[];
  private skeletons: THREE.Skeleton[] = [];
  private meshes: THREE.SkinnedMesh[] = [];
  private worn: Dress[] = [];
  /** How much of each expression shows; shared by every mesh that has them. */
  private readonly expression: number[] = SHAPES.map(() => 0);
  private casts: boolean;
  private readonly steps: [number, number] = [0, 0];
  private readonly at = new THREE.Vector3();
  private readonly attention = { yaw: 0, pitch: 0 };
  private model: PersonModel;
  private build: Build;
  private key: string;
  private readonly props = new Map<Prop, THREE.Object3D>();
  private umbrella: THREE.Group | null = null;

  /** Whether there is anything of them to see yet. */
  get dressed(): boolean {
    return Boolean(this.model?.dresses.length);
  }

  private readonly was = { x: 0, z: 0, facing: 0, speed: 0, seen: false };
  /** Which way each foot points in the world, and how far through a step it is. */
  private readonly feet = [
    { yaw: 0, step: 1, from: 0 },
    { yaw: 0, step: 1, from: 0 },
  ];
  private readonly sway = new Sway();
  private settling = 0;
  private detail: Detail = 0;
  private owed = 0;

  constructor(
    look: Appearance,
    private readonly kit: PeopleKit,
    private readonly shadows: boolean,
    seed = 0,
  ) {
    const { key, model } = characterModels.acquire(look, kit);
    this.key = key;
    this.model = model;
    this.casts = shadows;
    this.build = measure(model.frame.joints);
    const rig = createSkeleton(model.frame.joints);
    this.bones = rig.bones;
    this.animator = new Animator(seed, this.build, likeness(look).person[0] as Sex);
    this.group.add(rig.root);
    this.wear(model);
  }

  /** Puts on whatever has arrived. Until then nobody is there to be seen. */
  private wear(model: PersonModel): void {
    if (model.dresses.length === 0) {
      void model.ready.then(
        () => {
          if (this.key && this.model === model && model.dresses.length) this.wear(model);
        },
        () => undefined,
      );
      return;
    }
    this.undress();
    this.worn = model.dresses;
    const known = new Map<THREE.Matrix4[], THREE.Skeleton>();
    for (const { lods, material, inverses } of model.dresses) {
      let skeleton = known.get(inverses);
      if (!skeleton) {
        skeleton = new THREE.Skeleton(this.bones, inverses);
        known.set(inverses, skeleton);
      }
      const mesh = new THREE.SkinnedMesh(lods[this.detail], material);
      mesh.bind(skeleton, IDENTITY);
      mesh.morphTargetInfluences = this.expression;
      mesh.castShadow = this.casts;
      mesh.receiveShadow = this.shadows;
      // Bones move vertices outside the rest bounds; a fixed generous sphere keeps culling correct.
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.7);
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
    this.skeletons = [...known.values()];
  }

  private undress(): void {
    for (const mesh of this.meshes) mesh.removeFromParent();
    for (const skeleton of this.skeletons) skeleton.dispose();
    this.meshes = [];
    this.skeletons = [];
  }

  /** Settles once the person can be seen. */
  get ready(): Promise<void> {
    return this.model.ready;
  }

  /** Eye height above the ground when standing, in metres. */
  get height(): number {
    return this.model.frame.height;
  }

  setLook(look: Appearance): void {
    if (JSON.stringify(look) === this.key) return;
    const { key, model } = characterModels.acquire(look, this.kit);
    const before = this.key;
    this.key = key;
    this.model = model;
    this.build = measure(model.frame.joints);
    this.animator.resize(this.build, likeness(look).person[0] as Sex);
    const change = (): void => {
      // The old clothes stay on until the new ones are here.
      characterModels.release(before, this.kit);
      if (this.key !== key) return;
      placeBones(this.bones, model.frame.joints);
      this.wear(model);
    };
    if (model.dresses.length) change();
    else void model.ready.then(change, change);
  }

  setDetail(detail: Detail): void {
    if (detail === this.detail) return;
    this.detail = Math.min(detail, LODS - 1) as Detail;
    this.meshes.forEach((mesh, i) => {
      mesh.geometry = this.worn[i].lods[this.detail];
    });
  }

  /** `skip` leaves the bones alone this frame; the skipped time is made up on the next one. */
  update(frame: CharacterFrame, dt: number, skip = false): void {
    this.group.position.set(frame.x, frame.y, frame.z);
    this.group.rotation.y = frame.facing + Math.PI;
    this.owed += dt;
    if (skip) return;
    const { animator } = this;
    animator.play(frame.clip);
    this.hold(HOLDS[frame.clip]);
    animator.mouth = frame.mouth ?? null;
    animator.feeling = frame.feeling ?? {};
    animator.lowFloor = frame.car ?? false;
    this.carry(frame, this.owed);
    animator.attention = this.watching(frame);
    const pose = animator.update(this.owed, frame.speed, frame.crank);
    this.feel(frame, this.owed);
    this.pivot(frame, pose, this.owed);
    const passed = this.owed;
    this.owed = 0;
    const hips = plantFeet(pose, this.build, this.lifts(pose));
    for (let i = 0; i < FIRST_SLIDING; i += 1)
      this.bones[i].rotation.set(pose[i * 3], pose[i * 3 + 1], pose[i * 3 + 2]);
    const { joints } = this.model.frame;
    for (let i = FIRST_SLIDING; i <= LAST_SLIDING; i += 1) {
      const up = PARENT[i] * 3;
      const at = i * 3;
      this.bones[i].position.set(
        joints[at] - joints[up] + pose[at],
        joints[at + 1] - joints[up + 1] + pose[at + 1],
        joints[at + 2] - joints[up + 2] + pose[at + 2],
      );
    }
    this.bones[0].position.set(joints[0] + pose[HIP], hips, joints[2] + pose[HIP + 2]);
    this.swing(passed);
    if (this.detail === 0) this.express(pose);
    this.meet(frame.clip);
    this.steady(frame.clip);
    if (frame.selfie && frame.watch) this.film(frame.watch);
    if (frame.ball) this.cradle(frame.ball);
    else this.shelter(frame.umbrella);
  }

  /** Faces up close move by the artist's own shapes: vowels for the voice, and moods. */
  private express(pose: Pose): void {
    if (this.meshes.length === 0) return;
    const { mood } = this.animator;
    const talk = clamp(mood.open, 0, 1);
    const wide = clamp(mood.wide, -1, 1);
    const lids = clamp((pose[BONE.lidL * 3] - LID_REST) / LID_SHUT, 0, 1);
    const left = clamp(mood.brows + mood.doubt, -1, 1);
    const right = clamp(mood.brows - mood.doubt, -1, 1);
    const up = clamp(mood.brows, 0, 1);
    const values: Record<ShapeName, number> = {
      open: talk * 0.25,
      aa: talk * (1 - Math.abs(wide)) * 0.9,
      ee: Math.max(0, wide) * Math.min(1, talk * 1.6) * 0.9,
      oh: Math.max(0, -wide) * talk * 0.8,
      oo: Math.max(0, -wide) * Math.min(1, talk * 1.6) * 0.6,
      press: mood.speaking * (1 - Math.min(1, talk * 5)) * 0.6,
      teeth: 0,
      smile: clamp(mood.smile, 0, 1) * 0.75,
      frown: clamp(-mood.smile, 0, 1) * 0.7,
      blink: lids,
      squint: clamp(mood.squint, 0, 1) * 0.8,
      'raise-left': Math.max(0, left) * 0.6,
      'raise-right': Math.max(0, right) * 0.6,
      raise: up * 0.5,
      lower: Math.max(0, -Math.min(left, right)) * 0.7,
    };
    SHAPES.forEach((name, i) => (this.expression[i] = values[name]));
  }

  /** Long hair follows the head late, and streams behind somebody who runs. */
  private swing(dt: number): void {
    if (this.detail > 1) {
      this.sway.reset();
      return;
    }
    const mane = this.bones[BONE.mane];
    this.bones[BONE.head].updateWorldMatrix(true, false);
    this.sway.update(mane, dt);
  }

  /** Momentum: from how the body really moved since the last time its bones were set. */
  private carry(frame: CharacterFrame, dt: number): void {
    const { was, animator } = this;
    const { motion } = animator;
    const walking = frame.clip === 'walking' || frame.clip === 'running';
    const dx = frame.x - was.x;
    const dz = frame.z - was.z;
    const moved = Math.hypot(dx, dz);
    const known = was.seen && dt > 0 && moved < 1.5;
    const speed = known ? moved / dt : frame.speed;
    const spin = known ? clamp(wrapAngle(frame.facing - was.facing) / dt, -4, 4) : 0;
    const push = known ? clamp((frame.speed - was.speed) / dt, -14, 14) : 0;
    const ease = damp(6, dt);
    const lean = walking ? clamp(push * 0.022, -0.16, 0.14) : 0;
    const bank = walking ? clamp(spin * speed * 0.014, -0.17, 0.17) : 0;
    // Facing and travel disagree while turning round and when stepping aside.
    const away =
      walking && known && speed > 0.6 ? wrapAngle(Math.atan2(-dx, -dz) - frame.facing) : 0;
    const drift = Math.abs(away) < 1.75 ? clamp(away, -0.95, 0.95) : 0;
    motion.lean += (lean - motion.lean) * ease;
    motion.bank += (bank - motion.bank) * ease;
    motion.drift += (drift - motion.drift) * ease;
    Object.assign(was, { x: frame.x, z: frame.z, facing: frame.facing, seen: true });
    was.speed = frame.speed;
  }

  /**
   * Feet stay where they stand while the body above them turns. Once a leg is twisted too far, that
   * foot takes a small step to catch up, one foot at a time.
   */
  private pivot(frame: CharacterFrame, pose: Pose, dt: number): void {
    const { feet } = this;
    const standing = STANDING.has(frame.clip) && frame.speed < 0.3 && this.detail < 2;
    if (!standing) {
      for (const foot of feet) Object.assign(foot, { yaw: frame.facing, step: 1, from: 0 });
      return;
    }
    const twist = feet.map((foot) => wrapAngle(foot.yaw - frame.facing));
    const busy = feet.some((foot) => foot.step < 1);
    if (!busy) {
      const next = Math.abs(twist[0]) >= Math.abs(twist[1]) ? 0 : 1;
      if (Math.abs(twist[next]) > 0.42)
        Object.assign(feet[next], { step: 0, from: feet[next].yaw });
      else if (Math.abs(twist[next]) > 0.12) {
        // Once the body is still again, both feet settle under it.
        this.settling += dt;
        if (this.settling > 0.35) Object.assign(feet[next], { step: 0, from: feet[next].yaw });
      } else this.settling = 0;
    }
    feet.forEach((foot, i) => {
      if (foot.step < 1) {
        foot.step = Math.min(1, foot.step + dt / 0.24);
        const k = foot.step * foot.step * (3 - 2 * foot.step);
        foot.yaw = foot.from + wrapAngle(frame.facing - foot.from) * k;
        if (foot.step === 1) this.settling = 0;
      }
      const angle = clamp(wrapAngle(foot.yaw - frame.facing), -0.8, 0.8);
      pose[BONE[i === 0 ? 'thighL' : 'thighR'] * 3 + 1] += angle;
    });
  }

  /** Height of the ground under each foot, plus whatever a stepping foot is raised by. */
  private lifts(pose: Pose): readonly [number, number] {
    if (pose[PLANTED] <= 0) return this.steps;
    const [left, right] = this.feet.map((foot) => Math.sin(Math.PI * foot.step) * 0.055);
    return left > 0.001 || right > 0.001
      ? [this.steps[0] + left, this.steps[1] + right]
      : this.steps;
  }

  /** A phone against the ear, or a cup that stays upright however the wrist turns. */
  private steady(clip: ClipName): void {
    const calling = clip === 'call';
    if ((!calling && clip !== 'sip' && clip !== 'sit-sip') || this.detail > 1) return;
    const prop = this.props.get(calling ? 'phone' : 'cup');
    if (!prop) return;
    this.group.updateWorldMatrix(true, true);
    const drink = calling ? 0 : drinking(this.animator.elapsed);
    const head = this.bones[BONE.head];
    // The wrist belongs below and outside of whatever the hand holds.
    if (calling) GOAL.set(-0.12, -0.075, 0.03);
    else GOAL.set(-0.085, -0.1, 0.16);
    head.localToWorld(GOAL);
    reachFor(this.arm('R'), GOAL, calling ? 1 : drink);
    prop.parent!.getWorldQuaternion(TURN);
    prop.quaternion.copy(TURN.invert()).multiply(this.group.getWorldQuaternion(BODY));
    if (calling) prop.quaternion.multiply(TURN.setFromEuler(EAR));
    else prop.quaternion.multiply(TURN.setFromAxisAngle(X, -0.75 * drink));
  }

  /** Stretches the left arm towards a camera. The hand stays just below the picture. */
  private film([x, y, z]: readonly [number, number, number]): void {
    this.group.updateWorldMatrix(true, true);
    reachFor(this.arm('L'), GOAL.set(x, y - 0.3, z), 1);
  }

  /** One hand on either side of a ball. */
  private cradle([x, y, z, radius]: readonly [number, number, number, number]): void {
    if (this.detail > 1) return;
    this.group.updateWorldMatrix(true, true);
    // The body is drawn turned round, so its own left is on +X.
    for (const [side, out] of [
      ['L', 1],
      ['R', -1],
    ] as const) {
      GOAL.set(out * (radius + 0.03), 0, -0.05).applyQuaternion(this.group.quaternion);
      reachFor(this.arm(side), GOAL.add(this.at.set(x, y - 0.02, z)), 1);
    }
  }

  private arm(side: 'L' | 'R'): [THREE.Bone, THREE.Bone, THREE.Bone] {
    return [
      this.bones[BONE[`arm${side}`]],
      this.bones[BONE[`fore${side}`]],
      this.bones[BONE[`hand${side}`]],
    ];
  }

  /** Brings the right hand to exactly where the partner's hand will be. */
  private meet(clip: ClipName): void {
    if (!isDuet(clip) || this.detail > 1) return;
    const at = handAt(clip, this.animator.elapsed);
    if (!at) return;
    this.group.updateWorldMatrix(true, true);
    for (const { side, x, y, z } of at.hands)
      reachFor(this.arm(side), this.group.localToWorld(GOAL.set(x, y, z)), at.weight);
  }

  /** Whatever belongs in the right hand, made the first time it is needed. */
  private hold(wanted: Prop | undefined): void {
    for (const [kind, prop] of this.props) prop.visible = kind === wanted && this.detail < 2;
    if (!wanted || this.props.has(wanted)) return;
    const { joints } = this.model.frame;
    const [hand, knuckle] = [BONE.handR, BONE.knuckleR];
    const reach = new THREE.Vector3().fromArray(joints, knuckle * 3);
    reach.sub(new THREE.Vector3().fromArray(joints, hand * 3));
    const prop = makeProp(wanted, reach);
    this.props.set(wanted, prop);
    this.bones[hand].add(prop);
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
    this.group.updateWorldMatrix(true, true);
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
        const side = this.model.frame.joints[BONE[bone] * 3];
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
    this.attention.pitch = Math.atan2(watch[1] - y - this.model.frame.height, Math.hypot(dx, dz));
    return this.attention;
  }

  setShadow(cast: boolean): void {
    this.casts = cast && this.shadows;
    for (const mesh of this.meshes) mesh.castShadow = this.casts;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.undress();
    characterModels.release(this.key, this.kit);
    this.key = '';
  }
}
