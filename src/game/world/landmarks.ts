import * as THREE from 'three';
import { GLOWING } from '../render/materials';
import { getCampus, type Campus } from '../../../shared/world/campus';
import type { Building, CampusId, Landmark } from '../../../shared/world/types';
import { GeoBuilder } from '../render/geo';
import type { WorldMaterials } from '../render/materials';
import { DOOR_WIDTH } from './buildings';

const STONE = '#b3aca0';
const BRONZE = '#5b4a35';

function fountain(g: GeoBuilder, { radius }: Landmark): void {
  const r = radius;
  g.cylinder(r, r + 0.08, 0.5, STONE, { shade: 0.8 }, 36)
    .cylinder(r + 0.1, r + 0.1, 0.09, '#c4bdb0', { y: 0.48 }, 36)
    .cylinder(r - 0.28, r - 0.28, 0.02, '#46544f', { y: 0.5 }, 32)
    .cylinder(r * 0.11, r * 0.17, 1.05, STONE, { y: 0.4 }, 16)
    .cylinder(r * 0.42, r * 0.14, 0.24, STONE, { y: 1.35 }, 24)
    .cylinder(r * 0.06, r * 0.09, 0.5, STONE, { y: 1.58 }, 12);
}

/** A globe split into slabs, standing in for the campus sculptures without copying any of them. */
function sculpture(g: GeoBuilder, name: string): void {
  g.cylinder(1.35, 1.45, 0.35, STONE, { shade: 0.8 }, 28);
  if (/globe|earth/i.test(name)) {
    g.cylinder(0.16, 0.3, 0.55, BRONZE, { y: 0.35 }, 14);
    g.sphere(1.05, '#4d5a5e', { y: 1.9 }, 26);
    for (let i = 0; i < 5; i += 1) {
      const lift = -0.7 + i * 0.35;
      g.torus(
        Math.sqrt(Math.max(0.05, 1.12 - lift * lift)) * 1.01,
        0.016,
        '#a98d55',
        { y: 1.9 + lift, rx: Math.PI / 2 },
        undefined,
        30,
      );
    }
    for (let i = 0; i < 6; i += 1)
      g.torus(1.065, 0.014, '#a98d55', { y: 1.9, ry: (i / 6) * Math.PI }, undefined, 30);
    return;
  }
  for (let i = 0; i < 4; i += 1)
    g.box(0.32, 2.6 - i * 0.42, 0.16, i % 2 ? '#8a4632' : '#6d3a2b', {
      x: -0.55 + i * 0.36,
      y: 0.35,
      z: (i % 2) * 0.24 - 0.1,
      ry: i * 0.5,
      rz: (i - 1.5) * 0.08,
    });
}

/** The post that marks where the shuttle stops. */
function shuttleStop(g: GeoBuilder, glow: GeoBuilder): void {
  g.cylinder(0.045, 0.045, 2.9, '#6d7377', { x: 1.4 }, 10);
  g.soft(0.62, 0.62, 0.04, '#1f3f66', { x: 1.4, y: 2.28 }, 0.02);
  g.box(0.36, 0.2, 0.05, '#e9e6de', { x: 1.4, y: 2.52 });
  g.soft(0.42, 0.62, 0.05, '#e9e6de', { x: 1.4, y: 1.2 }, 0.01);
  glow.box(0.36, 0.05, 0.052, '#ffcf80', { x: 1.4, y: 1.7 });
}

export function buildLandmarks(
  id: CampusId,
  materials: WorldMaterials,
): { group: THREE.Group; dispose: () => void } {
  const campus = getCampus(id);
  const group = new THREE.Group();
  const main = new GeoBuilder();
  const glow = new GeoBuilder();
  const geometries: THREE.BufferGeometry[] = [];
  for (const mark of campus.landmarks) {
    const y = campus.height(mark.x, mark.z) - 0.06;
    main.at(mark.x, y, mark.z, 0, () => {
      if (mark.kind === 'fountain') fountain(main, mark);
      else sculpture(main, mark.name);
    });
    if (mark.kind !== 'fountain') continue;
    const pool = new THREE.CircleGeometry(mark.radius - 0.2, 32).rotateX(-Math.PI / 2);
    const bowl = new THREE.CircleGeometry(mark.radius * 0.38, 24).rotateX(-Math.PI / 2);
    geometries.push(pool, bowl);
    for (const [geometry, lift] of [
      [pool, 0.44],
      [bowl, 1.56],
    ] as const) {
      const mesh = new THREE.Mesh(geometry, materials.water);
      mesh.position.set(mark.x, y + lift, mark.z);
      group.add(mesh);
    }
  }
  const { shuttle } = campus.anchors;
  const at = [shuttle.x, campus.height(shuttle.x, shuttle.z), shuttle.z] as const;
  main.at(...at, shuttle.facing, () =>
    glow.at(...at, shuttle.facing, () => shuttleStop(main, glow)),
  );
  // Retaining walls follow the survey lines, capped in stone.
  for (const wall of campus.walls)
    for (let i = 1; i < wall.length; i += 1) {
      const [a, b] = [wall[i - 1], wall[i]];
      const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const steps = Math.max(1, Math.ceil(run / 3));
      for (let k = 0; k < steps; k += 1) {
        const t = (k + 0.5) / steps;
        const [x, z] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const ry = -Math.atan2(b[1] - a[1], b[0] - a[0]);
        const y = campus.height(x, z);
        main
          .box(run / steps + 0.02, 0.9, 0.34, '#a49c8f', { x, y: y - 0.45, z, ry })
          .box(run / steps + 0.02, 0.07, 0.44, '#c4bdb0', { x, y: y + 0.42, z, ry });
      }
    }
  for (const [builder, material] of [
    [main, materials.main],
    [glow, materials.glow],
  ] as const) {
    if (builder.empty) continue;
    const geometry = builder.build();
    geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = material === materials.main;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return { group, dispose: () => geometries.forEach((geometry) => geometry.dispose()) };
}

const ATLAS = { width: 2048, height: 2048, columns: 3, rows: 36 };

/** The building's name over its entrance and on the panel by the path, all from one picture. */
export function createSigns(id: CampusId): { mesh: THREE.Mesh; dispose: () => void } {
  const campus = getCampus(id);
  const named = campus.buildings.filter(
    (building) => building.name && !building.context && (building.door.nx || building.door.nz),
  );
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS.width;
  canvas.height = ATLAS.height;
  const cell = [ATLAS.width / ATLAS.columns, ATLAS.height / ATLAS.rows] as const;
  const ctx = canvas.getContext('2d');
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const face = (
    [x, y, z]: readonly [number, number, number],
    [nx, nz]: readonly [number, number],
    width: number,
    height: number,
    slot: number,
    share: number,
  ): void => {
    const base = position.length / 3;
    const u0 = ((slot % ATLAS.columns) * cell[0]) / ATLAS.width;
    const v0 = 1 - (Math.floor(slot / ATLAS.columns) * cell[1]) / ATLAS.height;
    const u1 = u0 + (cell[0] * share) / ATLAS.width;
    const v1 = v0 - cell[1] / ATLAS.height;
    // Reading direction runs to the right of someone facing the sign.
    const [rx, rz] = [nz, -nx];
    for (const [s, t] of [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.5, 0.5],
      [-0.5, 0.5],
    ]) {
      position.push(x + rx * s * width, y + t * height, z + rz * s * width);
      normal.push(nx, 0, nz);
      uv.push(s < 0 ? u0 : u1, t < 0 ? v1 : v0);
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const posts = campus.props.filter((prop) => prop.kind === 'sign');
  named.slice(0, ATLAS.columns * ATLAS.rows).forEach((building, slot) => {
    const share = writeName(ctx, building, slot, cell);
    const { door } = building;
    const width = Math.min(DOOR_WIDTH + 2.4, share * 8.2);
    const height = (width / share) * (cell[1] / cell[0]);
    const lift = entranceHead(building);
    face(
      [door.x + door.nx * 0.09, building.base + lift + height / 2, door.z + door.nz * 0.09],
      [door.nx, door.nz],
      width,
      height,
      slot,
      share,
    );
    const post = nearestPost(posts, building);
    if (!post) return;
    const facing = [Math.sin(post.rotation), Math.cos(post.rotation)] as const;
    const board = Math.min(1.24, share * 2.6);
    for (const side of [1, -1])
      face(
        [post.x + facing[0] * side * 0.041, post.y + 1.38, post.z + facing[1] * side * 0.041],
        [facing[0] * side, facing[1] * side],
        board,
        (board / share) * (cell[1] / cell[0]),
        slot,
        share,
      );
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  const material = new THREE.MeshLambertMaterial({
    map: texture,
    alphaTest: 0.35,
    emissive: '#ffffff',
    emissiveMap: texture,
    emissiveIntensity: 0.12,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'signs';
  return {
    mesh,
    dispose: () => {
      texture.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}

/** Height above the ground floor where the lettering over a door sits. */
const entranceHead = ({ style, height, floors }: Building): number => {
  const head = Math.min((height - 0.9) / floors - 0.35, 2.75);
  return style === 'house' || style === 'siding' ? head + 0.08 : head + 0.62;
};

function writeName(
  ctx: CanvasRenderingContext2D | null,
  building: Building,
  slot: number,
  [width, height]: readonly [number, number],
): number {
  if (!ctx) return 1;
  const x = (slot % ATLAS.columns) * width;
  const y = Math.floor(slot / ATLAS.columns) * height;
  let size = height * 0.68;
  const font = (): string =>
    `600 ${size}px "Figtree Variable", "Helvetica Neue", Arial, sans-serif`;
  ctx.font = font();
  const text = building.name ?? '';
  let run = ctx.measureText(text).width;
  if (run > width * 0.96) {
    size *= (width * 0.96) / run;
    ctx.font = font();
    run = width * 0.96;
  }
  ctx.fillStyle = '#f2efe8';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 4, y + height * 0.52);
  return Math.min(1, (run + 10) / width);
}

function nearestPost(posts: Campus['props'], { sign }: Building): Campus['props'][number] | null {
  if (!sign) return null;
  let best = null;
  let nearest = 2;
  for (const post of posts) {
    const distance = Math.hypot(post.x - sign[0], post.z - sign[1]);
    if (distance >= nearest) continue;
    nearest = distance;
    best = post;
  }
  return best;
}

/** Falling droplets for a fountain, animated entirely on the GPU. */
export function createFountainSpray(uTime: { value: number }, radius: number): THREE.Points {
  const count = 360;
  const seeds = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    seeds[i * 3] = (i / count) * Math.PI * 2 * 21;
    seeds[i * 3 + 1] = (i * 0.618) % 1;
    seeds[i * 3 + 2] = i % 3 === 0 ? 1 : 0;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 2, 0), 6);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime, uRadius: { value: radius } },
    vertexShader: `
      uniform float uTime; uniform float uRadius;
      varying float vFade;
      void main() {
        float t = fract(position.y + uTime * (position.z > 0.5 ? 0.75 : 0.62));
        float inner = position.z;
        float reach = uRadius * mix(0.42 + t * 0.4, t * 0.36, inner);
        float start = mix(1.56, 2.1, inner);
        float height = start + mix(0.25, 1.5, inner) * t - mix(1.35, 2.1, inner) * t * t;
        vec3 p = vec3(sin(position.x) * reach, height, cos(position.x) * reach);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(26.0 / -mv.z, 1.0, 6.0);
        vFade = sin(t * 3.14159);
      }`,
    fragmentShader: `
      varying float vFade;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        gl_FragColor = vec4(0.86, 0.93, 0.95, (0.5 - d) * 1.2 * vFade);
      }`,
  });
  return new THREE.Points(geometry, material);
}

/** Warm light pools under every lamp plus soft halos, drawn additively so they cost no real lights. */
export function createLampGlow(id: CampusId, uNight: { value: number }): THREE.Group {
  const { props, height } = getCampus(id);
  const lamps = props.filter((prop) => prop.kind === 'lamp');
  const group = new THREE.Group();
  const shader = (vertex: string, strength: number): THREE.ShaderMaterial =>
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      ...GLOWING,
      uniforms: { uNight },
      vertexShader: vertex,
      fragmentShader: `
        uniform float uNight; varying vec2 vUv2;
        void main() {
          float d = length(vUv2 - 0.5) * 2.0;
          float a = pow(max(0.0, 1.0 - d), 2.0);
          gl_FragColor = vec4(vec3(1.0, 0.78, 0.48) * a * uNight * ${strength.toFixed(2)}, 1.0);
        }`,
    });
  const pools = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2),
    shader(
      'varying vec2 vUv2; void main() { vUv2 = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); gl_Position.z -= 0.002 * gl_Position.w; }',
      0.8,
    ),
    lamps.length,
  );
  const halos = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1),
    shader(
      `varying vec2 vUv2; void main() { vUv2 = uv;
        vec4 centre = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        centre.xy += position.xy * 1.9; gl_Position = projectionMatrix * centre; }`,
      0.8,
    ),
    lamps.length,
  );
  const matrix = new THREE.Matrix4();
  const up = new THREE.Vector3(0, 1, 0);
  lamps.forEach((lamp, i) => {
    const slope = new THREE.Vector3(
      height(lamp.x - 3, lamp.z) - height(lamp.x + 3, lamp.z),
      6,
      height(lamp.x, lamp.z - 3) - height(lamp.x, lamp.z + 3),
    ).normalize();
    matrix
      .makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(up, slope))
      .setPosition(lamp.x, lamp.y + 0.06, lamp.z);
    pools.setMatrixAt(i, matrix);
    halos.setMatrixAt(i, matrix.makeTranslation(lamp.x, lamp.y + 4.26, lamp.z));
  });
  for (const mesh of [pools, halos]) {
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return group;
}
