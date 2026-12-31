import * as THREE from 'three';
import { CAMPUS_IDS, getCampus } from '../../shared/world/campus';
import { createMaterials } from '../../src/game/render/materials';
import { buildExterior } from '../../src/game/world/buildings';

/** One building, seen from a side of the compass (0 is north, 90 is east). */
export interface Front {
  key: string;
  from: number;
  distance: number;
  height?: number;
  /** Aims away from the middle of the building, in metres east and south. */
  aim?: [number, number];
}
declare global {
  interface Window {
    fronts?: { views: Front[]; columns: number; cell: [number, number] };
  }
}

const { views, columns, cell } = window.fronts!;
const [w, h] = cell;
const rows = Math.ceil(views.length / columns);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(columns * w, rows * h);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.autoClear = false;
renderer.setScissorTest(true);
document.body.append(renderer.domElement);

/** A plain sky, bright at the horizon, for the glass to reflect. */
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(900, 24, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader:
      'varying vec3 at; void main() { at = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 at;
      void main() {
        float up = normalize(at).y;
        vec3 air = mix(vec3(0.72, 0.82, 0.92), vec3(0.2, 0.4, 0.72), clamp(up * 1.6, 0.0, 1.0));
        gl_FragColor = vec4(up < 0.0 ? vec3(0.24, 0.27, 0.18) : air, 1.0);
        #include <colorspace_fragment>
      }`,
  }),
);
const outside = new THREE.Scene();
outside.add(sky);
const environment = new THREE.PMREMGenerator(renderer).fromScene(outside).texture;
const materials = createMaterials({ rich: true, detail: true });

const buildings = CAMPUS_IDS.flatMap((id) => getCampus(id).buildings);
const scenes = views.map(({ key, from, distance, height = 3, aim = [0, 0] }) => {
  const building = buildings.find((one) => `${one.campus}/${one.id}` === key);
  if (!building) throw new Error(`There is no building ${key}.`);
  const { height: ground } = getCampus(building.campus);
  const scene = new THREE.Scene();
  scene.environment = environment;
  scene.background = new THREE.Color('#9fbfe0');
  for (const [channel, part] of buildExterior(building, ground, true).parts) {
    if (part.empty) continue;
    const material =
      channel === 'main'
        ? materials.main
        : channel === 'glass'
          ? materials.glass
          : channel === 'pane'
            ? materials.pane
            : channel === 'glow'
              ? materials.glow
              : materials.surface(channel);
    const mesh = new THREE.Mesh(part.build(), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  const [x, z] = [building.center[0] + aim[0], building.center[1] + aim[1]];
  const land = new THREE.PlaneGeometry(260, 260, 65, 65).rotateX(-Math.PI / 2).translate(x, 0, z);
  const spots = land.attributes.position;
  for (let i = 0; i < spots.count; i += 1)
    spots.setY(i, ground(spots.getX(i), spots.getZ(i)) - 0.05);
  land.computeVertexNormals();
  const lawn = new THREE.Mesh(land, new THREE.MeshStandardMaterial({ color: '#66803f' }));
  lawn.receiveShadow = true;
  const angle = (from / 180) * Math.PI;
  const [dx, dz] = [Math.sin(angle), -Math.cos(angle)];
  const eye = new THREE.Vector3(x + dx * distance, 0, z + dz * distance);
  eye.y = Math.max(ground(eye.x, eye.z) + 1.7, building.base + height);
  // Daylight from over the left shoulder.
  const sun = new THREE.DirectionalLight('#fff1dc', 3.4);
  const turn = angle + 0.75;
  sun.position.set(x + Math.sin(turn) * 90, building.base + 80, z - Math.cos(turn) * 90);
  sun.target.position.set(x, building.base, z);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.1;
  Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, far: 300 });
  scene.add(lawn, sun, sun.target, new THREE.HemisphereLight('#cfe0f5', '#8a8a70', 1.7));
  const camera = new THREE.PerspectiveCamera(48, w / h, 0.3, 1200);
  camera.position.copy(eye);
  camera.lookAt(x, building.base + Math.min(building.height * 0.42, 9), z);
  return { scene, camera };
});

function draw(): void {
  renderer.setScissor(0, 0, columns * w, rows * h);
  renderer.clear();
  scenes.forEach(({ scene, camera }, i) => {
    const [x, y] = [(i % columns) * w, (rows - 1 - Math.floor(i / columns)) * h];
    renderer.setViewport(x, y, w, h);
    renderer.setScissor(x, y, w, h);
    renderer.render(scene, camera);
  });
}
draw();
await materials.textures.ready();
draw();
document.body.dataset.ready = 'true';
