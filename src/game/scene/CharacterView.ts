import * as THREE from 'three';
import type { Appearance } from '../../../shared/core/appearance';
import { buildCharacter } from '../character/model';
import { Animator, type ClipName } from '../character/poses';
import { BONES, createSkeleton } from '../character/rig';

/** Same look, same geometry: crowds and repeat visits share buffers instead of rebuilding them. */
class GeometryCache {
  private readonly entries = new Map<string, { geometry: THREE.BufferGeometry; users: number }>();

  acquire(look: Appearance, detail: 0 | 1): { key: string; geometry: THREE.BufferGeometry } {
    const key = `${detail}:${JSON.stringify(look)}`;
    const entry = this.entries.get(key) ?? { geometry: buildCharacter(look, detail), users: 0 };
    entry.users += 1;
    this.entries.set(key, entry);
    return { key, geometry: entry.geometry };
  }

  release(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    entry.users -= 1;
    if (entry.users > 0) return;
    entry.geometry.dispose();
    this.entries.delete(key);
  }

  get size(): number {
    return this.entries.size;
  }
}

export const characterGeometry = new GeometryCache();

export interface CharacterFrame {
  x: number;
  y: number;
  z: number;
  facing: number;
  clip: ClipName;
  speed: number;
}

/** One animated body. Distance decides its mesh detail and how often its bones update. */
export class CharacterView {
  readonly group = new THREE.Group();
  readonly animator: Animator;
  private readonly bones: THREE.Bone[];
  private readonly skeleton: THREE.Skeleton;
  private readonly hips: THREE.Vector3;
  private readonly keys: (string | null)[] = [null, null];
  private readonly mesh: THREE.SkinnedMesh;
  private detail: 0 | 1 = 0;
  private lookKey = '';
  private owed = 0;
  private look: Appearance;

  constructor(
    look: Appearance,
    material: THREE.Material,
    private readonly shadows: boolean,
    seed = 0,
  ) {
    this.look = look;
    this.lookKey = JSON.stringify(look);
    const rig = createSkeleton();
    this.bones = rig.bones;
    this.skeleton = rig.skeleton;
    this.hips = rig.bones[0].position.clone();
    this.animator = new Animator(seed);
    this.mesh = new THREE.SkinnedMesh(this.geometry(0), material);
    this.mesh.add(rig.root);
    this.mesh.bind(this.skeleton);
    this.mesh.castShadow = shadows;
    this.mesh.receiveShadow = false;
    // Bones move vertices outside the rest bounds; a fixed generous sphere keeps culling correct.
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.7);
    this.group.add(this.mesh);
  }

  private geometry(detail: 0 | 1): THREE.BufferGeometry {
    const { key, geometry } = characterGeometry.acquire(this.look, detail);
    if (this.keys[detail]) characterGeometry.release(this.keys[detail]);
    this.keys[detail] = key;
    return geometry;
  }

  setLook(look: Appearance): void {
    const key = JSON.stringify(look);
    if (key === this.lookKey) return;
    this.look = look;
    this.lookKey = key;
    this.mesh.geometry = this.geometry(this.detail);
    const other = this.detail === 1 ? 0 : 1;
    if (this.keys[other]) characterGeometry.release(this.keys[other]);
    this.keys[other] = null;
  }

  setDetail(detail: 0 | 1): void {
    if (detail === this.detail) return;
    this.detail = detail;
    this.mesh.geometry = this.geometry(detail);
  }

  /** `skip` leaves the bones alone this frame; the skipped time is made up on the next one. */
  update(frame: CharacterFrame, dt: number, skip = false): void {
    this.group.position.set(frame.x, frame.y, frame.z);
    this.group.rotation.y = frame.facing + Math.PI;
    this.owed += dt;
    if (skip) return;
    this.animator.play(frame.clip);
    const pose = this.animator.update(this.owed, frame.speed);
    this.owed = 0;
    for (let i = 0; i < BONES.length; i += 1)
      this.bones[i].rotation.set(pose[i * 3], pose[i * 3 + 1], pose[i * 3 + 2]);
    const base = BONES.length * 3;
    this.bones[0].position.set(
      this.hips.x + pose[base],
      this.hips.y + pose[base + 1],
      this.hips.z + pose[base + 2],
    );
  }

  setShadow(cast: boolean): void {
    this.mesh.castShadow = cast && this.shadows;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.skeleton.dispose();
    for (const key of this.keys) if (key) characterGeometry.release(key);
    this.keys.fill(null);
  }
}
