import * as THREE from 'three';
import { lerp } from '../../../shared/core/math';
import { daylight, goldenHour, lightDirection, type Weather } from '../../../shared/env/clock';
import { worldUniforms } from '../render/materials';

const color = (hex: string): THREE.Color => new THREE.Color(hex);
const PALETTE = {
  zenith: {
    day: color('#2b7fd0'),
    dusk: color('#4a5590'),
    night: color('#0c1430'),
    storm: color('#6d7a86'),
  },
  horizon: {
    day: color('#c2e2ee'),
    dusk: color('#f6a564'),
    night: color('#243056'),
    storm: color('#a5adb0'),
  },
  sun: { day: color('#fff1d6'), dusk: color('#ffb26b'), night: color('#8ea6e0') },
  fill: { day: color('#c9e0ee'), dusk: color('#c9a7b5'), night: color('#5a6fb0') },
  bounce: { day: color('#8a8a5c'), dusk: color('#8a6247'), night: color('#262c40') },
};

/** Sky dome, sun or moon, stars, clouds, and the light they cast. */
export class SkyRig {
  readonly group = new THREE.Group();
  readonly sun = new THREE.DirectionalLight('#ffffff', 2);
  readonly fill = new THREE.HemisphereLight('#ffffff', '#888888', 1);
  readonly fog = new THREE.Fog('#cfe4e6', 90, 420);
  private readonly dome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly rain: THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly zenith = new THREE.Color();
  private readonly horizon = new THREE.Color();
  private readonly direction = new THREE.Vector3();
  private readonly shadowMode: 'off' | 'low' | 'high';

  constructor(noise: THREE.Texture, shadows: 'off' | 'low' | 'high') {
    this.shadowMode = shadows;
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(480, 32, 20),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uZenith: { value: this.zenith },
          uHorizon: { value: this.horizon },
          uSunColor: { value: new THREE.Color() },
          uSun: { value: this.direction },
          uCloud: { value: 0 },
          uNight: worldUniforms.uNight,
          uTime: worldUniforms.uTime,
          uNoise: { value: noise },
        },
        vertexShader: `
          varying vec3 vDirection;
          void main() {
            vDirection = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: `
          uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uSunColor; uniform vec3 uSun;
          uniform float uCloud; uniform float uNight; uniform float uTime; uniform sampler2D uNoise;
          varying vec3 vDirection;
          float hash(vec3 p) { return fract(sin(dot(p, vec3(12.98, 78.23, 37.71))) * 43758.5); }
          void main() {
            vec3 d = normalize(vDirection);
            float up = max(d.y, 0.0);
            vec3 sky = mix(uHorizon, uZenith, pow(up, 0.52));
            float facing = max(dot(d, uSun), 0.0);
            float clear = 1.0 - uCloud * 0.85;
            sky += uSunColor * (pow(facing, 900.0) * 3.0 + smoothstep(0.9993, 0.9996, facing) * 2.0 + pow(facing, 9.0) * 0.16) * clear;
            if (uNight > 0.05) {
              vec3 cell = floor(d * 105.0);
              vec3 local = fract(d * 105.0) - 0.5;
              float star = step(0.9955, hash(cell)) * smoothstep(0.36, 0.0, length(local));
              float twinkle = 0.7 + 0.3 * sin(uTime * 2.0 + hash(cell + 3.0) * 40.0);
              sky += vec3(0.95, 0.96, 1.0) * star * twinkle * uNight * clear * smoothstep(0.02, 0.25, d.y);
            }
            if (d.y > 0.015) {
              vec2 p = d.xz / (d.y + 0.16) * 0.12;
              float n = texture2D(uNoise, p + uTime * 0.0011).r * 0.62 + texture2D(uNoise, p * 2.7 - uTime * 0.0016).g * 0.38;
              float cover = mix(0.6, 0.3, uCloud);
              float cloud = smoothstep(cover, cover + 0.2, n) * smoothstep(0.015, 0.16, d.y);
              vec3 bright = mix(vec3(1.0, 0.985, 0.95), vec3(0.6, 0.64, 0.68), uCloud * 0.75);
              vec3 lit = mix(bright, uHorizon * 1.1, 0.34) * mix(1.0, 0.16, uNight);
              lit += uSunColor * pow(facing, 5.0) * 0.18 * clear;
              sky = mix(sky, lit, cloud * mix(0.72, 0.95, uCloud));
            }
            gl_FragColor = vec4(sky, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;

    this.sun.castShadow = shadows !== 'off';
    if (this.sun.castShadow) {
      const size = shadows === 'high' ? 2048 : 1024;
      const reach = shadows === 'high' ? 46 : 30;
      this.sun.shadow.mapSize.set(size, size);
      const { camera } = this.sun.shadow;
      camera.left = -reach;
      camera.right = reach;
      camera.top = reach;
      camera.bottom = -reach;
      camera.near = 1;
      camera.far = 220;
      this.sun.shadow.bias = -0.0006;
      this.sun.shadow.normalBias = 0.045;
      this.sun.shadow.intensity = 0.82;
    }

    const drops = 1500;
    const seeds = new Float32Array(drops * 6);
    for (let i = 0; i < drops; i += 1) {
      const x = ((i * 0.7548776) % 1) * 44 - 22;
      const y = ((i * 0.5698402) % 1) * 18;
      const z = ((i * 0.381966) % 1) * 44 - 22;
      seeds.set([x, y, z, x, y + 100, z], i * 6);
    }
    const rainGeometry = new THREE.BufferGeometry();
    rainGeometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
    this.rain = new THREE.LineSegments(
      rainGeometry,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
          uTime: worldUniforms.uTime,
          uRain: { value: 0 },
          uTint: { value: new THREE.Color('#c4d4da') },
        },
        vertexShader: `
          uniform float uTime; varying float vFade;
          void main() {
            float tail = step(50.0, position.y);
            float y = mod(position.y - tail * 100.0 - uTime * 17.0, 18.0) - 4.0 + tail * 0.55;
            vec4 world = modelMatrix * vec4(position.x + tail * 0.05, y, position.z, 1.0);
            gl_Position = projectionMatrix * viewMatrix * world;
            vFade = 1.0 - tail * 0.7;
          }`,
        fragmentShader: `
          uniform float uRain; uniform vec3 uTint; varying float vFade;
          void main() { gl_FragColor = vec4(uTint, 0.36 * uRain * vFade); }`,
      }),
    );
    this.rain.frustumCulled = false;
    this.group.add(this.dome, this.sun, this.sun.target, this.fill, this.rain);
  }

  /** Blends every light and colour for the current hour, weather, and viewpoint. */
  update(
    hour: number,
    weather: Weather,
    focus: THREE.Vector3,
    eye: THREE.Vector3,
    indoor: boolean,
  ): void {
    const day = daylight(hour);
    const gold = goldenHour(hour) * (1 - weather.cloud * 0.6);
    const night = 1 - day;
    worldUniforms.uNight.value = Math.max(night, weather.cloud > 0.9 ? 0.35 : 0);
    worldUniforms.uWetness.value = weather.wetness;
    worldUniforms.uWind.value = 0.7 + weather.cloud * 0.9;

    const blend = (
      target: THREE.Color,
      set: { day: THREE.Color; dusk: THREE.Color; night: THREE.Color },
    ): THREE.Color =>
      target
        .copy(set.night)
        .lerp(set.day, day)
        .lerp(set.dusk, gold * 0.85);
    blend(this.zenith, PALETTE.zenith).lerp(PALETTE.zenith.storm, weather.cloud * 0.72 * day);
    blend(this.horizon, PALETTE.horizon).lerp(PALETTE.horizon.storm, weather.cloud * 0.72 * day);
    blend(this.sun.color, PALETTE.sun);
    blend(this.fill.color, PALETTE.fill);
    blend(this.fill.groundColor, PALETTE.bounce);
    const { uniforms } = this.dome.material;
    (uniforms.uSunColor.value as THREE.Color).copy(this.sun.color);
    uniforms.uCloud.value = weather.cloud;

    this.direction.fromArray(lightDirection(hour));
    if (indoor) {
      this.sun.intensity = 1.5;
      this.sun.color.set('#fff0d8');
      this.direction.set(0.35, 0.9, 0.42).normalize();
      this.fill.intensity = 3;
      this.fill.color.set('#fff3e0');
      this.fill.groundColor.set('#b59c7c');
    } else {
      this.sun.intensity = lerp(0.95, 3, day) * (1 - weather.cloud * 0.72);
      this.fill.intensity = lerp(2.1, 1.95, day) + weather.cloud * 0.35 * day;
    }
    this.sun.target.position.copy(focus);
    if (this.shadowMode !== 'off') {
      // Snap to whole shadow texels so edges do not crawl while walking.
      const texel = this.shadowMode === 'high' ? 92 / 2048 : 60 / 1024;
      this.sun.target.position.set(
        Math.round(focus.x / texel) * texel,
        Math.round(focus.y),
        Math.round(focus.z / texel) * texel,
      );
    }
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.direction, 100);
    this.sun.target.updateMatrixWorld();

    this.fog.color.copy(this.horizon).lerp(this.zenith, 0.12);
    this.fog.near = lerp(110, 40, weather.rain);
    this.fog.far = lerp(460, 260, weather.rain);
    this.dome.position.copy(eye);
    this.dome.visible = !indoor;
    this.rain.position.set(eye.x, Math.max(0, eye.y - 4), eye.z);
    this.rain.visible = !indoor && weather.rain > 0.02;
    this.rain.material.uniforms.uRain.value = weather.rain;
  }

  dispose(): void {
    this.dome.geometry.dispose();
    this.dome.material.dispose();
    this.rain.geometry.dispose();
    this.rain.material.dispose();
    this.sun.dispose();
    this.fill.dispose();
  }
}
