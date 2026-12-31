import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Appearance } from '../../shared/core/appearance';
import { teachActs } from '../../src/game/character/acts';
import { openPeople } from '../../src/game/character/material';
import type { ClipName } from '../../src/game/character/poses';
import { CharacterView } from '../../src/game/scene/CharacterView';

/** One figure on the sheet: who, doing what, for how long, seen from where. */
export interface Figure {
  look: Appearance;
  clip?: ClipName;
  /** Seconds of standing still, then of the clip, before the picture. */
  seconds?: number;
  speed?: number;
  /** Radians the camera goes round. 0 faces the figure. */
  yaw?: number;
  view?: 'body' | 'face' | 'feet' | 'portrait' | 'outfit';
}
declare global {
  interface Window {
    /** `still` keeps everybody from doing anything but standing there. */
    sheet: { figures: Figure[]; columns: number; cell: [number, number]; still?: boolean };
  }
}

const { figures, columns, cell, still } = window.sheet;
const canvas = document.querySelector('canvas')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.3;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.setSize(columns * cell[0], Math.ceil(figures.length / columns) * cell[1]);
renderer.setScissorTest(true);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#9fb0ba');
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(
  new RoomEnvironment(),
  0.04,
).texture;
scene.environmentIntensity = 0.55;
const sun = new THREE.DirectionalLight('#fff2e2', 2.6);
sun.position.set(2.2, 4, 3.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.normalBias = 0.02;
Object.assign(sun.shadow.camera, { left: -1.6, right: 1.6, top: 2.4, bottom: -1.4, far: 12 });
const floor = new THREE.Mesh(
  new THREE.CircleGeometry(3, 48).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: '#8b8a84', roughness: 0.9 }),
);
floor.receiveShadow = true;
scene.add(sun, floor, new THREE.HemisphereLight('#eef3ff', '#a08a68', 0.35));
const camera = new THREE.PerspectiveCamera(28, cell[0] / cell[1], 0.05, 40);
const kit = await openPeople({ rich: true, direct: true, renderer });
if (still) teachActs(null);
const people = figures.map(({ look }, i) => new CharacterView(look, kit, true, 0.37 + i * 1.7));
await Promise.all(people.map((person) => person.ready));
figures.forEach(({ clip = 'idle', seconds = 1, speed = 0, yaw = 0, view = 'body' }, i) => {
  const person = people[i];
  scene.add(person.group);
  const at = { x: 0, y: 0, z: 0, facing: Math.PI, clip: 'idle' as ClipName, speed: 0 };
  // Whoever moves arrives at the middle of the floor just in time for the picture.
  const start = -speed * seconds;
  for (let t = 0; t < 0.5; t += 1 / 60) person.update({ ...at, z: start }, 1 / 60);
  for (let t = 0; t < seconds; t += 1 / 60)
    person.update({ ...at, z: start + speed * t, clip, speed }, 1 / 60);
  const face = person.height - 0.11;
  const [y, far] = {
    body: [0.95, 4.4],
    face: [face, 1.0],
    feet: [0.3, 2],
    portrait: [person.height - 0.1, 0.72],
    outfit: [0.82, 3.7],
  }[view];
  camera.position.set(Math.sin(yaw) * far, y + 0.08, Math.cos(yaw) * far);
  camera.lookAt(0, y, 0);
  const row = Math.ceil(figures.length / columns) - 1 - Math.floor(i / columns);
  const box = [(i % columns) * cell[0], row * cell[1], cell[0], cell[1]] as const;
  renderer.setViewport(...box);
  renderer.setScissor(...box);
  renderer.render(scene, camera);
  scene.remove(person.group);
  person.dispose();
});
document.body.dataset.ready = 'true';
