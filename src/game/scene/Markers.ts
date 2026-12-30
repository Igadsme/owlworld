import type { ZoneId } from '../../../shared/world/types';
import { BALLS, ballsIn, type BallKind } from '../../../shared/sim/LooseBalls';
import * as THREE from 'three';
import type { Pickup } from '../../../shared/activities/pickups';
import type { Point } from '../../../shared/nav/grid';
import { GeoBuilder } from '../render/geo';
import { worldUniforms } from '../render/materials';

const GOLD = '#f0b73a';

function featherGeometry(): THREE.BufferGeometry {
  const g = new GeoBuilder();
  g.capsule(0.018, 0.5, '#fff1c2', {}, 5);
  for (let i = 0; i < 9; i += 1) {
    const y = -0.16 + i * 0.05;
    const w = 0.17 * Math.sin(((i + 1.4) / 10.5) * Math.PI) + 0.03;
    for (const side of [-1, 1])
      g.box(w, 0.055, 0.016, i % 3 === 0 ? '#ffd873' : GOLD, {
        x: side * w * 0.42,
        y,
        rz: side * 0.62,
      });
  }
  return g.build();
}

const LOST: Record<string, () => THREE.BufferGeometry> = {
  'lost-keys': () =>
    new GeoBuilder()
      .torus(0.09, 0.018, '#d8a93c', { rx: Math.PI / 2, y: 0.12 })
      .box(0.04, 0.2, 0.02, '#c7ccd2', { x: 0.05, y: -0.1, rz: 0.4 })
      .box(0.04, 0.18, 0.02, '#d8a93c', { x: -0.05, y: -0.08, rz: -0.35 })
      .build(),
  'lost-headphones': () =>
    new GeoBuilder()
      .torus(0.15, 0.022, '#2a2d38', {})
      .cylinder(0.08, 0.08, 0.06, '#c8553d', { x: 0.15, y: -0.06, rz: Math.PI / 2 }, 14)
      .cylinder(0.08, 0.08, 0.06, '#c8553d', { x: -0.15, y: -0.06, rz: Math.PI / 2 }, 14)
      .build(),
  'lost-sketchbook': () =>
    new GeoBuilder()
      .box(0.3, 0.4, 0.05, '#34466f', { y: -0.2 })
      .box(0.27, 0.37, 0.055, '#f4eee1', { x: 0.012, y: -0.185 })
      .box(0.3, 0.4, 0.012, '#34466f', { y: -0.2, z: 0.03 })
      .build(),
};

/** Collectibles floating over the ground with a soft halo, visible day and night. */
export class PickupField {
  readonly group = new THREE.Group();
  private readonly geometries = new Map<string, THREE.BufferGeometry>();
  private readonly halo: THREE.MeshBasicMaterial;
  private readonly ring = new THREE.RingGeometry(0.28, 0.42, 28).rotateX(-Math.PI / 2);
  private readonly items = new Map<string, THREE.Group>();

  constructor(private readonly material: THREE.Material) {
    this.halo = new THREE.MeshBasicMaterial({
      color: '#ffd873',
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
    });
  }

  private geometry(item: string | undefined): THREE.BufferGeometry {
    const key = item && item in LOST ? item : 'feather';
    let geometry = this.geometries.get(key);
    if (!geometry) {
      geometry = key === 'feather' ? featherGeometry() : LOST[key]();
      this.geometries.set(key, geometry);
    }
    return geometry;
  }

  sync(pickups: Pickup[], time: number, heightAt: (x: number, z: number) => number): void {
    const wanted = new Set(pickups.map((pickup) => pickup.id));
    for (const [id, group] of this.items)
      if (!wanted.has(id)) {
        group.removeFromParent();
        this.items.delete(id);
      }
    for (const pickup of pickups) {
      let group = this.items.get(pickup.id);
      if (!group) {
        group = new THREE.Group();
        const mesh = new THREE.Mesh(this.geometry(pickup.item), this.material);
        mesh.rotation.z = pickup.kind === 'feather' ? 0.35 : 0;
        mesh.castShadow = true;
        const ring = new THREE.Mesh(this.ring, this.halo);
        ring.position.y = 0.05;
        group.add(mesh, ring);
        group.position.set(pickup.x, heightAt(pickup.x, pickup.z), pickup.z);
        this.items.set(pickup.id, group);
        this.group.add(group);
      }
      group.children[0].position.y = 0.85 + Math.sin(time * 2 + pickup.x) * 0.09;
      group.children[0].rotation.y = time * 1.4 + pickup.z;
      group.children[1].scale.setScalar(1 + Math.sin(time * 2.4 + pickup.x) * 0.14);
    }
  }

  dispose(): void {
    for (const geometry of this.geometries.values()) geometry.dispose();
    this.ring.dispose();
    this.halo.dispose();
    this.group.removeFromParent();
  }
}

/** A floating pennant over wherever the player is headed. */
export class Beacon {
  readonly group = new THREE.Group();
  private readonly geometry: THREE.BufferGeometry;
  private readonly beam: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;

  constructor(material: THREE.Material) {
    this.geometry = new GeoBuilder()
      .cylinder(0, 0.2, 0.42, GOLD, { y: 0, rx: Math.PI }, 4)
      .cylinder(0.2, 0, 0.24, '#ffd873', { y: 0, rx: Math.PI }, 4)
      .build();
    this.geometry.center();
    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.55, 26, 20, 1, true).translate(0, 13, 0),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader:
          'varying float vY; void main() { vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader:
          'varying float vY; void main() { gl_FragColor = vec4(vec3(1.0, 0.76, 0.28) * (1.0 - vY) * (1.0 - vY) * 0.34, 1.0); }',
      }),
    );
    this.group.add(new THREE.Mesh(this.geometry, material), this.beam);
    this.group.visible = false;
  }

  update(target: { x: number; y: number; z: number } | null, time: number): void {
    this.group.visible = target !== null;
    if (!target) return;
    this.group.position.set(target.x, target.y, target.z);
    const [gem] = this.group.children;
    gem.position.y = 2.55 + Math.sin(time * 2.2) * 0.12;
    gem.rotation.y = time * 1.5;
  }

  dispose(): void {
    this.geometry.dispose();
    this.beam.geometry.dispose();
    this.beam.material.dispose();
    this.group.removeFromParent();
  }
}

/** Painted dashes along the walking route, flowing toward the destination. */
export class RouteRibbon {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private drawn: readonly Point[] | null = null;
  private static readonly MAX = 700;

  constructor() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(RouteRibbon.MAX * 6), 3),
    );
    geometry.setAttribute(
      'along',
      new THREE.BufferAttribute(new Float32Array(RouteRibbon.MAX * 4), 2),
    );
    const index: number[] = [];
    for (let i = 0; i < RouteRibbon.MAX - 1; i += 1)
      index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
        uniforms: { uTime: worldUniforms.uTime },
        vertexShader: `
          attribute vec2 along; varying vec2 vAlong;
          void main() { vAlong = along; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `
          uniform float uTime; varying vec2 vAlong;
          void main() {
            float side = abs(vAlong.y);
            float phase = fract(vAlong.x / 1.5 - uTime * 0.7 + side * 0.22);
            float dash = smoothstep(0.04, 0.12, phase) * smoothstep(0.62, 0.54, phase);
            float edge = smoothstep(1.0, 0.8, side);
            float fade = smoothstep(0.6, 2.4, vAlong.x) * smoothstep(75.0, 45.0, vAlong.x);
            gl_FragColor = vec4(1.0, 0.74, 0.25, dash * edge * fade * 0.85);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 2;
  }

  /** `rise` gives the height at each point where the ground alone does not say, as on stairs. */
  update(
    points: readonly Point[] | null,
    heightAt: (x: number, z: number) => number,
    rise: readonly number[] | null = null,
  ): void {
    this.mesh.visible = Boolean(points && points.length > 1);
    if (!points || points.length < 2 || points === this.drawn) return;
    this.drawn = points;
    const position = this.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const along = this.mesh.geometry.attributes.along as THREE.BufferAttribute;
    let count = 0;
    let travelled = 0;
    for (
      let i = 0;
      i < points.length - 1 && count < RouteRibbon.MAX - 2 && travelled < 78;
      i += 1
    ) {
      const [ax, az] = points[i];
      const [bx, bz] = points[i + 1];
      const length = Math.hypot(bx - ax, bz - az);
      if (length < 1e-3) continue;
      const nx = -(bz - az) / length;
      const nz = (bx - ax) / length;
      const pieces = Math.max(1, Math.ceil(length));
      for (let k = 0; k <= pieces && count < RouteRibbon.MAX; k += 1) {
        const x = ax + ((bx - ax) * k) / pieces;
        const z = az + ((bz - az) * k) / pieces;
        const y =
          (rise ? rise[i] + ((rise[i + 1] - rise[i]) * k) / pieces : heightAt(x, z)) + 0.045;
        const at = travelled + (length * k) / pieces;
        position.setXYZ(count * 2, x + nx * 0.2, y, z + nz * 0.2);
        position.setXYZ(count * 2 + 1, x - nx * 0.2, y, z - nz * 0.2);
        along.setXY(count * 2, at, 1);
        along.setXY(count * 2 + 1, at, -1);
        count += 1;
      }
      travelled += length;
    }
    position.needsUpdate = true;
    along.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, Math.max(0, count - 1) * 6);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.removeFromParent();
  }
}

/** Dark discs under feet when real shadows are off, so nobody appears to float. */
export class BlobShadows {
  readonly mesh: THREE.InstancedMesh;
  private readonly matrix = new THREE.Matrix4();
  private count = 0;

  constructor(readonly capacity = 90) {
    const geometry = new THREE.CircleGeometry(0.36, 20).rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({
      color: '#101820',
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  begin(): void {
    this.count = 0;
  }

  add(x: number, y: number, z: number): void {
    if (this.count >= this.capacity) return;
    this.mesh.setMatrixAt(this.count, this.matrix.makeTranslation(x, y + 0.03, z));
    this.count += 1;
  }

  end(): void {
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
    this.mesh.removeFromParent();
  }
}

type BallLook = 'football' | BallKind;

const PANELS = ['#f4f1e8', '#d8553f', '#f4f1e8', '#2f7fb8', '#f4f1e8', '#e8b53a'];

const LEATHER = new THREE.Color('#b9592a');
const SEAM = new THREE.Color('#2b1c15');

/** Colour of one spot on a ball, `at` being a unit vector. */
function looseBallColor(kind: BallKind, at: THREE.Vector3, color: THREE.Color): THREE.Color {
  if (kind === 'beach') {
    if (Math.abs(at.y) > 0.965) return color.set(PANELS[0]);
    const turn = Math.atan2(at.z, at.x) / (Math.PI * 2) + 0.5;
    return color.set(PANELS[Math.floor(turn * 6) % 6]);
  }
  // Two great circles, and a curve on either side that bows away from the middle.
  const curve = Math.abs(Math.abs(at.x) - 0.5 - 0.22 * at.z * at.z);
  const off = Math.min(Math.abs(at.x), Math.abs(at.y), curve);
  return color.lerpColors(SEAM, LEATHER, THREE.MathUtils.smoothstep(off, 0.015, 0.06));
}

function looseBallGeometry(kind: BallKind): THREE.BufferGeometry {
  const geometry = new THREE.SphereGeometry(BALLS[kind].radius, 60, 40);
  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);
  const vertex = new THREE.Vector3();
  const color = new THREE.Color();
  for (let i = 0; i < position.count; i += 1) {
    vertex.fromBufferAttribute(position, i).normalize();
    looseBallColor(kind, vertex, color).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function ballGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(0.24, 3);
  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);
  const spots = new THREE.IcosahedronGeometry(1, 0).attributes.position;
  const centers: THREE.Vector3[] = [];
  for (let i = 0; i < spots.count; i += 1)
    centers.push(new THREE.Vector3().fromBufferAttribute(spots, i).normalize());
  const vertex = new THREE.Vector3();
  const dark = new THREE.Color('#2a2d38');
  const light = new THREE.Color('#fbf7ec');
  for (let i = 0; i < position.count; i += 1) {
    vertex.fromBufferAttribute(position, i).normalize();
    const spot = centers.some((center) => center.dot(vertex) > 0.94);
    (spot ? dark : light).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/** A ball, rolling by however far it moved. */
export class BallView {
  readonly mesh: THREE.Mesh;
  private readonly axis = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();

  private readonly radius: number;

  constructor(material: THREE.Material, look: BallLook = 'football') {
    this.radius = look === 'football' ? 0.24 : BALLS[look].radius;
    this.mesh = new THREE.Mesh(
      look === 'football' ? ballGeometry() : looseBallGeometry(look),
      material,
    );
    this.mesh.castShadow = true;
    this.mesh.visible = false;
  }

  update(at: { x: number; y: number; z: number } | null): void {
    this.mesh.visible = at !== null;
    if (!at) return;
    const dx = at.x - this.mesh.position.x;
    const dz = at.z - this.mesh.position.z;
    const moved = Math.hypot(dx, dz);
    if (moved > 1e-4 && moved < 4)
      this.mesh.quaternion.premultiply(
        this.turn.setFromAxisAngle(this.axis.set(dz / moved, 0, -dx / moved), moved / this.radius),
      );
    this.mesh.position.set(at.x, at.y, at.z);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.removeFromParent();
  }
}

/** Every ball a player can pick up in the zone on screen. */
export class LooseBallField {
  readonly group = new THREE.Group();
  private readonly views = new Map<number, BallView>();
  private zone: ZoneId | null = null;

  constructor(private readonly material: THREE.Material) {}

  update(
    zone: ZoneId | null,
    at: (index: number) => { x: number; y: number; z: number } | null,
  ): void {
    if (zone !== this.zone) {
      this.dispose();
      this.zone = zone;
      if (zone)
        for (const { index, kind } of ballsIn(zone)) {
          const view = new BallView(this.material, kind);
          this.views.set(index, view);
          this.group.add(view.mesh);
        }
    }
    for (const [index, view] of this.views) view.update(at(index));
  }

  dispose(): void {
    for (const view of this.views.values()) view.dispose();
    this.views.clear();
    this.zone = null;
  }
}
