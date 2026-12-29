import * as THREE from 'three';
import {
  AMPHITHEATER,
  amphitheaterTiers,
  BUILDINGS,
  CLOCK_TOWER,
  FOUNTAIN,
  PROPS,
  GAZEBO,
  doorPoint,
} from '../../../shared/world/campus';
import { textTexture } from '../render/materials';
import { createParts, SIDE_ROTATION, type BuildingParts } from './buildings';
import { GeoBuilder } from '../render/geo';

const STONE = '#d9cfba';
const STONE_DARK = '#b9ad95';
const TEAL = '#2f6f73';
const GOLD = '#d8a93c';

/** Owl built from overlapping solids; reused for the bronze statue and the gate finials. */
export function owl(g: GeoBuilder, body: string, light: string, eye: string): void {
  g.sphere(0.62, body, { y: 0.72, sy: 1.18, sz: 0.92, shade: 0.7 }, 16);
  g.sphere(0.46, light, { y: 0.68, z: 0.26, sy: 1.12, sz: 0.72 }, 14);
  g.sphere(0.52, body, { y: 1.5, sy: 0.88, sz: 0.9 }, 16);
  for (const side of [-1, 1]) {
    g.cylinder(0, 0.16, 0.36, body, { x: side * 0.3, y: 1.78, rz: -side * 0.42 }, 8);
    g.cylinder(
      0.24,
      0.24,
      0.12,
      light,
      { x: side * 0.21, y: 1.55, z: 0.36, rx: Math.PI / 2, ry: side * 0.2 },
      16,
    );
    g.sphere(0.115, eye, { x: side * 0.22, y: 1.55, z: 0.49 }, 10);
    g.sphere(
      0.5,
      body,
      { x: side * 0.5, y: 0.78, z: -0.05, sx: 0.32, sz: 0.72, rz: side * 0.16, shade: 0.75 },
      12,
    );
    for (const toe of [-0.09, 0, 0.09])
      g.sphere(0.07, GOLD, { x: side * 0.24 + toe, y: 0.05, z: 0.42, sz: 1.7 }, 6);
  }
  g.cylinder(0.02, 0.1, 0.22, GOLD, { y: 1.42, z: 0.44, rx: 2.5 }, 6);
}

/** Every fixed structure that is not a building or an instanced prop. */
export function buildLandmarks(): BuildingParts {
  const parts = createParts();
  const { main, brick, lit, glow } = parts;

  // Fountain
  main.at(FOUNTAIN.x, 0, FOUNTAIN.z, 0, () => {
    main.cylinder(4.2, 4.35, 0.62, STONE, { shade: 0.8 }, 32);
    main.torus(4.08, 0.17, '#e9e0cc', { y: 0.62, rx: Math.PI / 2 }, undefined, 36);
    main.cylinder(0.5, 0.8, 1.35, STONE, { y: 0.4 }, 14);
    main.cylinder(1.75, 0.5, 0.45, STONE, { y: 1.65 }, 24);
    main.torus(1.72, 0.09, '#e9e0cc', { y: 2.1, rx: Math.PI / 2 }, undefined, 24);
    main.cylinder(0.24, 0.34, 0.9, STONE, { y: 2.05 }, 12);
    // Bronze wings
    for (const side of [-1, 1])
      for (let i = 0; i < 6; i += 1)
        main.sphere(
          0.5,
          i % 2 ? '#b9812f' : '#cf9a3f',
          {
            x: side * (0.24 + i * 0.13),
            y: 3.35 + i * 0.13,
            sx: 0.22,
            sy: 1.25 - i * 0.1,
            sz: 0.14,
            rz: -side * (0.35 + i * 0.17),
          },
          10,
        );
    main.sphere(0.24, '#cf9a3f', { y: 3.1, sy: 1.5 }, 12);
  });

  // Clock tower
  const { x: tx, z: tz, size, height } = CLOCK_TOWER;
  main.at(tx, 0, tz, 0, () => {
    main.box(size + 1.2, 0.8, size + 1.2, STONE_DARK, { shade: 0.8 });
    main.box(size + 0.7, 0.5, size + 0.7, STONE, { y: 0.8 });
    for (const x of [-1, 1])
      for (const z of [-1, 1])
        main.box(0.9, height - 7, 0.9, STONE, {
          x: (x * (size - 0.6)) / 2,
          y: 1,
          z: (z * (size - 0.6)) / 2,
        });
    main.box(size + 0.9, 0.5, size + 0.9, STONE, { y: height - 6.6 });
    main.box(size + 0.1, 4.6, size + 0.1, '#f4ead4', { y: height - 6.1 });
    main.box(size + 1.1, 0.5, size + 1.1, STONE, { y: height - 1.6 });
    for (let i = 0; i < 4; i += 1)
      main.at(0, 0, 0, (i * Math.PI) / 2, () => {
        main.cylinder(
          1.85,
          1.85,
          0.2,
          GOLD,
          { y: height - 3.9, z: size / 2 + 0.02, rx: Math.PI / 2 },
          30,
        );
        for (let k = 0; k < 12; k += 1) {
          const a = (k / 12) * Math.PI * 2;
          main.box(k % 3 ? 0.07 : 0.13, k % 3 ? 0.2 : 0.34, 0.04, '#2c3350', {
            x: Math.sin(a) * 1.36 - Math.sin(a) * 0.12,
            y: height - 3.9 + Math.cos(a) * 1.24 - (k % 3 ? 0.1 : 0.17),
            z: size / 2 + 0.27,
          });
        }
      });
    main.hip(size + 1.4, 4.6, size + 1.4, '#4f9187', { y: height - 1.1 });
    main.cylinder(0.05, 0.12, 2, GOLD, { y: height + 3.4 }, 8);
    main.sphere(0.22, GOLD, { y: height + 4.6 }, 10);
  });
  glow.at(tx, 0, tz, 0, () => {
    for (let i = 0; i < 4; i += 1)
      glow.at(0, 0, 0, (i * Math.PI) / 2, () =>
        glow.cylinder(
          1.62,
          1.62,
          0.1,
          '#fff1cf',
          { y: height - 3.9, z: size / 2 + 0.17, rx: Math.PI / 2 },
          30,
        ),
      );
  });
  brick.at(tx, 0, tz, 0, () => brick.box(size, height - 6, size, '#b9634a', { y: 1, shade: 0.85 }));
  lit.at(tx, 0, tz, 0, () => {
    for (let i = 0; i < 4; i += 1)
      lit.at(0, 0, 0, (i * Math.PI) / 2, () => {
        for (const y of [4.5, 9, 13]) lit.box(0.7, 2.4, 0.1, '#49697a', { y, z: size / 2 + 0.01 });
      });
  });

  // Welcome gate
  for (const side of [-1, 1]) {
    brick.box(2.2, 6.4, 2.2, '#b9634a', { x: side * 7.5, y: 0.6, z: 93, shade: 0.85 });
    main.box(2.6, 0.7, 2.6, STONE_DARK, { x: side * 7.5, z: 93 });
    main.box(2.7, 0.4, 2.7, STONE, { x: side * 7.5, y: 6.9, z: 93 });
    main.box(2.3, 0.35, 2.3, STONE, { x: side * 7.5, y: 7.3, z: 93 });
    main.at(side * 7.5, 7.6, 93, 0, () => owl(main, '#b9812f', '#d8a93c', '#2c3350'));
    glow
      .box(0.3, 0.6, 0.12, '#ffe2a6', { x: side * 7.5, y: 4, z: 94.15 })
      .box(0.3, 0.6, 0.12, '#ffe2a6', { x: side * 7.5, y: 4, z: 91.85 });
    for (let i = 0; i < 5; i += 1) {
      const x = side * (10 + i * 2.2);
      main.box(0.35, 1.5, 0.35, STONE, { x, z: 93 });
      if (i < 4)
        main
          .box(1.85, 0.12, 0.1, '#2f3a40', { x: x + side * 1.1, y: 1.15, z: 93 })
          .box(1.85, 0.1, 0.1, '#2f3a40', { x: x + side * 1.1, y: 0.4, z: 93 });
    }
  }
  for (let i = 0; i < 16; i += 1) {
    const t = (i + 0.5) / 16;
    const a = Math.PI * t;
    main.box(1.36, 0.7, 0.5, TEAL, {
      x: -Math.cos(a) * 6.6,
      y: 5.7 + Math.sin(a) * 1.7,
      z: 93,
      rz: Math.cos(a) * 0.42,
    });
  }
  // Bronze owl
  main.at(0, 0, 90, 0, () => {
    main.cylinder(1.15, 1.3, 0.35, STONE_DARK, { shade: 0.8 }, 20);
    main.cylinder(0.85, 1, 0.75, STONE, { y: 0.35 }, 18);
    main.at(0, 1.08, 0, 0, () => owl(main, '#8a5f2c', '#b98543', '#f6e2b0'));
  });

  // Gazebo
  main.at(GAZEBO.x, 0, GAZEBO.z, 0, () => {
    main.cylinder(4, 4.1, 0.06, '#b98755', {}, 6);
    for (let i = 0; i < 6; i += 1) {
      const a = (Math.PI * 2 * (i + 0.5)) / 6;
      main.cylinder(0.11, 0.13, 3, '#fbf4e2', { x: Math.sin(a) * 3.7, z: Math.cos(a) * 3.7 }, 8);
      main.box(3.8, 0.16, 0.12, '#fbf4e2', {
        x: Math.sin(a + 0.5236) * 3.2,
        y: 2.75,
        z: Math.cos(a + 0.5236) * 3.2,
        ry: a + 0.5236,
      });
    }
    main.cylinder(0.3, 4.6, 1.7, '#c8553d', { y: 3, ry: Math.PI / 6 }, 6);
    main.cylinder(0.2, 0.7, 0.7, '#fbf4e2', { y: 4.55 }, 6);
    main.sphere(0.18, GOLD, { y: 5.35 }, 8);
    main.box(1, 0.8, 1, '#a9713f');
    for (const a of [0, 1.57, 3.14, 4.71])
      main.box(1.4, 0.46, 0.45, '#a9713f', { x: Math.sin(a) * 2.6, z: Math.cos(a) * 2.6, ry: a });
  });

  // Amphitheater
  amphitheaterTiers().forEach((tier, i) =>
    main.box(tier.size + 0.08, tier.height, tier.size + 0.08, i % 4 === 0 ? '#cfc4ad' : STONE, {
      x: tier.x,
      z: tier.z,
      shade: 0.78,
      jitter: 0.05,
    }),
  );
  const { stage } = AMPHITHEATER;
  main.at(stage.x, 0, AMPHITHEATER.z, 0, () => {
    main.box(stage.width, stage.height, stage.depth, '#8a5a36', { shade: 0.7 });
    for (let i = 0; i < 12; i += 1)
      main.box(stage.width, 0.02, 0.92, i % 2 ? '#b98755' : '#c4925d', {
        y: stage.height,
        z: -5.5 + i,
      });
    main.box(0.4, 5, stage.depth, TEAL, { x: -2.6 });
    for (const z of [-5.6, 5.6])
      main
        .box(0.3, 5.4, 0.3, '#2f3a40', { x: 2.1, z })
        .box(0.3, 5.4, 0.3, '#2f3a40', { x: -2.3, z });
    main.box(5.6, 0.3, stage.depth + 1.4, '#c8553d', { y: 5.4, rz: 0.07 });
    for (const z of [-4.8, 4.8])
      main
        .soft(0.8, 1.6, 0.9, '#23282b', { x: 1.4, y: stage.height, z })
        .cylinder(0.26, 0.26, 0.06, '#59636a', { x: 1.8, y: 2.1, z, rz: -Math.PI / 2 }, 12);
    main
      .cylinder(0.03, 0.03, 1.4, '#59636a', { x: 1, y: stage.height, z: 0 }, 6)
      .sphere(0.07, '#23282b', { x: 1, y: stage.height + 1.45, z: 0 }, 8);
    main.box(1.4, 0.45, 1.2, STONE, { z: stage.depth / 2 + 0.6 });
  });
  glow.at(stage.x, 0, AMPHITHEATER.z, 0, () => {
    ['#ff9a6b', '#ffd76b', '#7fd6c2', '#ffd76b', '#ff9a6b'].forEach((tint, i) =>
      glow.sphere(0.16, tint, { x: 2.2, y: 5.2, z: -4.4 + i * 2.2 }, 8),
    );
  });
  // Low hills beyond the tree line
  for (let i = 0; i < 26; i += 1) {
    const a = (i / 26) * Math.PI * 2;
    const r = 300 + ((i * 37) % 5) * 16;
    main.dome(
      62 + ((i * 53) % 7) * 7,
      i % 2 ? '#6d8f5c' : '#7c9b66',
      { x: Math.sin(a) * r, y: -6, z: Math.cos(a) * r, sy: 0.34 },
      14,
    );
  }
  return parts;
}

/** Hands for the four clock faces; the scene rotates them to the campus time. */
export function createClockHands(material: THREE.Material): {
  group: THREE.Group;
  set: (hour: number) => void;
  dispose: () => void;
} {
  const group = new THREE.Group();
  const hand = (length: number, width: number): THREE.BufferGeometry =>
    new GeoBuilder().box(width, length, 0.05, '#2c3350', { y: -0.15 }).build();
  const geometries = [hand(0.95, 0.15), hand(1.35, 0.1)];
  const pivots: [THREE.Mesh, THREE.Mesh][] = [];
  for (let i = 0; i < 4; i += 1) {
    const face = new THREE.Group();
    face.rotation.y = (i * Math.PI) / 2;
    const pair = geometries.map((geometry, k) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(0, CLOCK_TOWER.height - 3.9, CLOCK_TOWER.size / 2 + 0.33 + k * 0.04);
      face.add(mesh);
      return mesh;
    }) as [THREE.Mesh, THREE.Mesh];
    pivots.push(pair);
    group.add(face);
  }
  group.position.set(CLOCK_TOWER.x, 0, CLOCK_TOWER.z);
  return {
    group,
    set: (hour) => {
      for (const [short, long] of pivots) {
        short.rotation.z = -((hour % 12) / 12) * Math.PI * 2;
        long.rotation.z = -(hour % 1) * Math.PI * 2;
      }
    },
    dispose: () => geometries.forEach((geometry) => geometry.dispose()),
  };
}

/** Raised name plates over every entrance, plus the gate lettering. */
export function createSigns(): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group();
  const trash: { dispose: () => void }[] = [];
  const add = (
    texture: THREE.Texture,
    width: number,
    height: number,
    place: (mesh: THREE.Mesh) => void,
  ): void => {
    const geometry = new THREE.PlaneGeometry(width, height);
    const material = new THREE.MeshLambertMaterial({
      map: texture,
      transparent: true,
      emissive: '#ffffff',
      emissiveMap: texture,
      emissiveIntensity: 0.22,
    });
    const mesh = new THREE.Mesh(geometry, material);
    place(mesh);
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    trash.push(texture, geometry, material);
  };
  for (const building of BUILDINGS) {
    const texture = textTexture(
      [{ text: building.name, size: 76, color: '#fbf3df', weight: 700 }],
      {
        width: 768,
        height: 128,
        background: '#2c3350',
        radius: 22,
      },
    );
    const portico = building.style === 'collegiate';
    const [x, z] = doorPoint(building, portico ? 2.92 : 1.95);
    add(texture, 6, 1, (mesh) => {
      mesh.position.set(x, portico ? 7.3 : 4.35, z);
      mesh.rotation.y = SIDE_ROTATION[building.door];
    });
  }
  const gate = textTexture([{ text: 'OWLWORLD', size: 120, color: '#fbf3df', weight: 800 }], {
    width: 1024,
    height: 160,
  });
  for (const side of [1, -1])
    add(gate, 8.4, 1.3, (mesh) => {
      mesh.position.set(0, 6.55, 93 + side * 0.32);
      mesh.rotation.y = side > 0 ? 0 : Math.PI;
    });
  return { group, dispose: () => trash.forEach((item) => item.dispose()) };
}

/** Falling droplets for the fountain, animated entirely on the GPU. */
export function createFountainSpray(uTime: { value: number }): THREE.Points {
  const count = 420;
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
    uniforms: { uTime },
    vertexShader: `
      uniform float uTime;
      varying float vFade;
      void main() {
        float t = fract(position.y + uTime * (position.z > 0.5 ? 0.75 : 0.62));
        float inner = position.z;
        float reach = mix(1.75 + t * 1.5, t * 1.35, inner);
        float start = mix(2.12, 3.2, inner);
        float height = start + mix(0.35, 2.6, inner) * t - mix(1.95, 3.7, inner) * t * t;
        vec3 p = vec3(sin(position.x) * reach, height, cos(position.x) * reach);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(46.0 / -mv.z, 1.0, 9.0);
        vFade = sin(t * 3.14159);
      }`,
    fragmentShader: `
      varying float vFade;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        gl_FragColor = vec4(0.86, 0.96, 0.98, (0.5 - d) * 1.5 * vFade);
      }`,
  });
  return new THREE.Points(geometry, material);
}

/** Warm light pools under every lamp plus soft halos, drawn additively so they cost no real lights. */
export function createLampGlow(uNight: { value: number }): THREE.Group {
  const lamps = PROPS.filter((prop) => prop.kind === 'lamp');
  const group = new THREE.Group();
  const shader = (vertex: string, strength: number): THREE.ShaderMaterial =>
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uNight },
      vertexShader: vertex,
      fragmentShader: `
        uniform float uNight; varying vec2 vUv2;
        void main() {
          float d = length(vUv2 - 0.5) * 2.0;
          float a = pow(max(0.0, 1.0 - d), 2.0);
          gl_FragColor = vec4(vec3(1.0, 0.72, 0.36) * a * uNight * ${strength.toFixed(2)}, 1.0);
        }`,
    });
  const pools = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2),
    shader(
      'varying vec2 vUv2; void main() { vUv2 = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
      0.42,
    ),
    lamps.length,
  );
  const halos = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1),
    shader(
      `varying vec2 vUv2; void main() { vUv2 = uv;
        vec4 centre = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        centre.xy += position.xy * 2.6; gl_Position = projectionMatrix * centre; }`,
      0.6,
    ),
    lamps.length,
  );
  const matrix = new THREE.Matrix4();
  lamps.forEach((lamp, i) => {
    pools.setMatrixAt(i, matrix.makeTranslation(lamp.x, 0.05, lamp.z));
    halos.setMatrixAt(i, matrix.makeTranslation(lamp.x, 4.08, lamp.z));
  });
  for (const mesh of [pools, halos]) {
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return group;
}
