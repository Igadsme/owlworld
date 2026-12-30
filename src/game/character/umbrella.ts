import * as THREE from 'three';
import { GeoBuilder } from '../render/geo';

const COLOURS = ['#1f2329', '#7c2230', '#24486b', '#2f5a45', '#c9922e', '#5a5f66', '#d8d2c4'];
const RIBS = 8;
const REACH = 0.52;

let canopy: THREE.BufferGeometry | null = null;
let stick: THREE.BufferGeometry | null = null;
const cloth = new Map<string, THREE.Material>();
let handle: THREE.Material | null = null;

/** Eight panels hanging between their ribs. */
function buildCanopy(): THREE.BufferGeometry {
  const around = RIBS * 6;
  const rings = 8;
  const position: number[] = [];
  const index: number[] = [];
  for (let r = 0; r <= rings; r += 1)
    for (let i = 0; i <= around; i += 1) {
      const angle = (i / around) * Math.PI * 2;
      const t = r / rings;
      // Cloth sags between two ribs, more towards the edge.
      const between = Math.sin(((i % 6) / 6) * Math.PI);
      const out = REACH * Math.sin(t * 1.35) * (1 / Math.sin(1.35)) * (1 - between * t * 0.06);
      const y = 0.2 * Math.cos(t * 1.75) - between * t * t * -0.018;
      position.push(Math.cos(angle) * out, y, Math.sin(angle) * out);
    }
  const stride = around + 1;
  for (let r = 0; r < rings; r += 1)
    for (let i = 0; i < around; i += 1) {
      const a = r * stride + i;
      index.push(a, a + 1, a + stride, a + 1, a + stride + 1, a + stride);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** Metres from the hand up to the rim of the canopy. */
const LIFT = 0.62;

/** An open umbrella standing on its handle. Shapes and colours are shared by everyone. */
export function makeUmbrella(seed: number): THREE.Group {
  canopy ??= buildCanopy();
  if (!stick) {
    const g = new GeoBuilder();
    g.cylinder(0.006, 0.006, LIFT + 0.24, '#8d9297', { y: -0.02 }, 8)
      .cylinder(0.014, 0.012, 0.13, '#22252a', { y: -0.09 }, 10)
      .cylinder(0.002, 0.008, 0.05, '#8d9297', { y: LIFT + 0.19 }, 8);
    for (let i = 0; i < RIBS; i += 1) {
      const a = (i / RIBS) * Math.PI * 2;
      g.cylinder(0.002, 0.002, 0.3, '#5b6066', { y: LIFT + 0.02, ry: -a, rz: -1.15 }, 4);
    }
    stick = g.build();
  }
  handle ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 });
  const colour = COLOURS[Math.abs(seed) % COLOURS.length];
  let material = cloth.get(colour);
  if (!material) {
    material = new THREE.MeshStandardMaterial({
      color: colour,
      roughness: 0.55,
      side: THREE.DoubleSide,
    });
    cloth.set(colour, material);
  }
  const group = new THREE.Group();
  group.name = 'umbrella';
  const top = new THREE.Mesh(canopy, material);
  top.position.y = LIFT;
  top.castShadow = true;
  group.add(top, new THREE.Mesh(stick, handle));
  return group;
}

/** Seven people in ten think of taking one. */
export const ownsUmbrella = (seed: number): boolean => Math.abs(seed) % 10 < 7;
