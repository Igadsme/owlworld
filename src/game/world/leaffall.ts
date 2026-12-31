import * as THREE from 'three';
import type { Season, Weather } from '../../../shared/env/clock';
import { worldUniforms } from '../render/materials';

/** Colours of what comes off the trees, darkest first. */
const FALLING: Record<Season, { amount: number; size: number; tints: readonly string[] }> = {
  autumn: { amount: 1, size: 1, tints: ['#7a3412', '#b4521a', '#c98a1f', '#8f6a2c'] },
  spring: { amount: 0.55, size: 0.42, tints: ['#e9b6cb', '#f3d3de', '#f8e8ee', '#dca0bb'] },
  summer: { amount: 0.05, size: 0.9, tints: ['#56702f', '#6d8338', '#7b7a35', '#4c6228'] },
  winter: { amount: 0.03, size: 0.9, tints: ['#5d4630', '#6f573a', '#4d3b2a', '#7a6246'] },
};
const COUNT = 900;
const REACH = 18;
const HIGH = 9;

/** How many leaves are in the air, from none to all. Rain keeps them down, wind shakes them loose. */
export function leavesInAir(season: Season, { wind, rain, snow }: Weather): number {
  const calm = FALLING[season].amount * (0.35 + wind * 1.3);
  return Math.min(1, calm * (1 - rain * 0.5) * (1 - snow));
}

/** Leaves in autumn and petals in spring, tumbling down around whoever looks. */
export class LeafFall {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private season: Season | null = null;

  constructor() {
    const leaf = new THREE.InstancedBufferGeometry();
    // A small blade, bent along the middle, so that it catches the light as it turns.
    leaf.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [0, 0, -0.5, 0.3, 0.09, 0, 0, 0, 0.5, -0.3, 0.09, 0, 0, -0.04, 0],
        3,
      ),
    );
    leaf.setIndex([0, 4, 1, 1, 4, 2, 2, 4, 3, 3, 4, 0]);
    const seeds = new Float32Array(COUNT * 4);
    for (let i = 0; i < COUNT; i += 1)
      seeds.set(
        [(i * 0.7548776) % 1, (i * 0.5698402) % 1, (i * 0.381966) % 1, (i * 0.61803) % 1],
        i * 4,
      );
    leaf.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
    leaf.instanceCount = 0;
    this.mesh = new THREE.Mesh(
      leaf,
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: {
          uTime: worldUniforms.uTime,
          uWind: worldUniforms.uWind,
          uEye: { value: new THREE.Vector3() },
          uFloor: { value: 0 },
          uSize: { value: 1 },
          uTints: { value: [0, 1, 2, 3].map(() => new THREE.Color()) },
          uSun: { value: new THREE.Vector3(0, 1, 0) },
          uLight: { value: new THREE.Color() },
          uShade: { value: new THREE.Color() },
        },
        vertexShader: `
          attribute vec4 seed;
          uniform float uTime; uniform float uWind; uniform vec3 uEye; uniform float uFloor; uniform float uSize;
          uniform vec3 uTints[4];
          varying vec3 vTint; varying vec3 vNormalWorld;
          mat3 turned(vec3 a) {
            vec3 s = sin(a); vec3 c = cos(a);
            return mat3(c.y * c.z, c.y * s.z, -s.y,
              s.x * s.y * c.z - c.x * s.z, s.x * s.y * s.z + c.x * c.z, s.x * c.y,
              c.x * s.y * c.z + s.x * s.z, c.x * s.y * s.z - s.x * c.z, c.x * c.y);
          }
          void main() {
            float own = seed.w;
            float box = ${(REACH * 2).toFixed(1)};
            float fall = 0.55 + own * 0.45;
            float down = seed.y * ${HIGH.toFixed(1)} - uTime * fall;
            // Each way down is another leaf, from another place.
            float round_ = floor(down / ${HIGH.toFixed(1)});
            float height = down - round_ * ${HIGH.toFixed(1)};
            float sway = uTime * (1.3 + own) + own * 40.0;
            vec2 start = fract(seed.xz + round_ * vec2(0.371, 0.713)) * box;
            vec2 drift = vec2((uWind - 0.6) * 0.9 * uTime + sin(sway) * 0.35, uTime * 0.12 + cos(sway * 0.7) * 0.3);
            vec2 place = mod(start + drift - uEye.xz, box) - box * 0.5;
            // The last stretch is spent lying on the ground.
            float lying = smoothstep(0.06, 0.0, height);
            vec3 at = vec3(uEye.x + place.x, uFloor + max(height, 0.02), uEye.z + place.y);
            vec3 spin = vec3(sway * 1.7, uTime * (0.6 + own * 1.6) + own * 9.0, sin(sway) * 1.1) * (1.0 - lying);
            mat3 turn = turned(spin);
            float near = smoothstep(0.7, 1.6, distance(at, uEye)) * smoothstep(box * 0.5, box * 0.4, length(place));
            vec3 local = turn * (position * (0.095 + own * 0.06) * uSize * near);
            vNormalWorld = turn * vec3(position.x * -1.4, 1.0, 0.0);
            int pick = int(floor(fract(seed.x * 13.7) * 4.0));
            vTint = pick == 0 ? uTints[0] : pick == 1 ? uTints[1] : pick == 2 ? uTints[2] : uTints[3];
            gl_Position = projectionMatrix * viewMatrix * vec4(at + local, 1.0);
          }`,
        fragmentShader: `
          uniform vec3 uSun; uniform vec3 uLight; uniform vec3 uShade;
          varying vec3 vTint; varying vec3 vNormalWorld;
          void main() {
            float facing = abs(dot(normalize(vNormalWorld), uSun));
            gl_FragColor = vec4(vTint * (uShade + uLight * (0.25 + 0.75 * facing)), 0.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  update(
    season: Season,
    weather: Weather,
    eye: THREE.Vector3,
    /** Height of the ground at the player's feet. */
    floor: number,
    sun: THREE.DirectionalLight,
    fill: THREE.HemisphereLight,
    toSun: THREE.Vector3,
  ): void {
    const { geometry, material } = this.mesh;
    geometry.instanceCount = Math.round(COUNT * leavesInAir(season, weather));
    this.mesh.visible = geometry.instanceCount > 8;
    if (!this.mesh.visible) return;
    const { uniforms } = material;
    if (season !== this.season) {
      this.season = season;
      const { tints, size } = FALLING[season];
      tints.forEach((tint, i) => (uniforms.uTints.value as THREE.Color[])[i].set(tint));
      uniforms.uSize.value = size;
    }
    (uniforms.uEye.value as THREE.Vector3).copy(eye);
    uniforms.uFloor.value = floor;
    (uniforms.uSun.value as THREE.Vector3).copy(toSun);
    (uniforms.uLight.value as THREE.Color).copy(sun.color).multiplyScalar(sun.intensity * 0.26);
    (uniforms.uShade.value as THREE.Color)
      .copy(fill.color)
      .multiplyScalar(0.12 + fill.intensity * 0.16 + 0.75 * (1 - worldUniforms.uNight.value));
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
