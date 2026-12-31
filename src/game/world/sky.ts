import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../../../shared/core/math';
import { daylight, goldenHour, lightDirection, type Weather } from '../../../shared/env/clock';
import { worldUniforms } from '../render/materials';

const color = (hex: string): THREE.Color => new THREE.Color(hex);
const PALETTE = {
  zenith: {
    day: color('#38669c'),
    dusk: color('#41598e'),
    night: color('#0c1428'),
    storm: color('#616a73'),
  },
  horizon: {
    day: color('#b9cbd8'),
    dusk: color('#f0a55c'),
    night: color('#26304a'),
    storm: color('#8b9296'),
  },
  sun: { day: color('#fff3e0'), dusk: color('#ffa04e'), night: color('#93a6d2') },
  fill: { day: color('#c4d6e6'), dusk: color('#a9a7b4'), night: color('#7f90bb') },
  bounce: { day: color('#75715c'), dusk: color('#775f4d'), night: color('#3d4355') },
};

const MIST = color('#aeb6ba');
const LIGHTNING = color('#cfd8f2');

/** Sky dome, sun or moon, stars, clouds, and the light they cast. */
export class SkyRig {
  readonly group = new THREE.Group();
  readonly sun = new THREE.DirectionalLight('#ffffff', 2);
  readonly fill = new THREE.HemisphereLight('#ffffff', '#888888', 1);
  readonly fog = new THREE.Fog('#cfe4e6', 90, 420);
  /** How far the air stays clear, set to match the drawing distance. */
  reach = 460;
  private readonly dome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly rain: THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly snow: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly zenith = new THREE.Color();
  private readonly horizon = new THREE.Color();
  private readonly direction = new THREE.Vector3();
  private readonly ground = new THREE.Color();
  private readonly fogTint = new THREE.Color();
  private environment: THREE.WebGLRenderTarget | null = null;
  private pmrem: THREE.PMREMGenerator | null = null;
  private lastLight = Infinity;
  private readonly shadowMode: 'off' | 'low' | 'high';

  constructor(
    noise: THREE.Texture,
    clouds: THREE.Texture,
    shadows: 'off' | 'low' | 'high',
    private readonly options: { rich: boolean; ultra: boolean } = { rich: false, ultra: false },
  ) {
    this.shadowMode = shadows;
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(1400, 32, 20),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uZenith: { value: this.zenith },
          uHorizon: { value: this.horizon },
          uSunColor: { value: new THREE.Color() },
          uSun: { value: this.direction },
          uGround: { value: this.ground },
          uBounce: { value: 0 },
          uCloud: { value: 0 },
          uFog: { value: 0 },
          uGloom: { value: 0 },
          uBow: { value: 0 },
          uGold: { value: 0 },
          uNight: worldUniforms.uNight,
          uTime: worldUniforms.uTime,
          uNoise: { value: noise },
          uClouds: { value: clouds },
        },
        vertexShader: `
          varying vec3 vDirection;
          void main() {
            vDirection = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: `
          uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uSunColor; uniform vec3 uSun; uniform vec3 uGround; uniform float uBounce;
          uniform float uFog; uniform float uGloom; uniform float uBow; uniform float uGold; uniform float uCloud; uniform float uNight; uniform float uTime; uniform sampler2D uNoise; uniform sampler2D uClouds;
          varying vec3 vDirection;
          float hash(vec3 p) { return fract(sin(dot(p, vec3(12.98, 78.23, 37.71))) * 43758.5); }
          float billow(vec2 p) {
            vec2 drift = vec2(uTime * 0.0011, uTime * 0.0004);
            float big = texture2D(uNoise, p * 0.62 + drift).r;
            float mid = texture2D(uNoise, p * 1.9 + drift * 1.6 + big * 0.05).r;
            float small = texture2D(uNoise, p * 1.35 + drift * 2.2 + mid * 0.03).g;
            float wisp = texture2D(uNoise, p * 4.7 - drift * 2.0).g;
            return big * 0.5 + mid * 0.27 + small * 0.15 + wisp * 0.08;
          }
          void main() {
            vec3 d = normalize(vDirection);
            float up = max(d.y, 0.0);
            vec3 sky = mix(uHorizon, uZenith, 1.0 - pow(1.0 - up, 3.2));
            float facing = max(dot(d, uSun), 0.0);
            float clear = 1.0 - uCloud * 0.85;
            sky += uSunColor * (pow(facing, 900.0) * 3.0 + smoothstep(0.9993, 0.9997, facing) * mix(14.0, 2.0, uNight) * smoothstep(0.75, 0.3, uCloud) + pow(facing, 60.0) * 0.12 + pow(facing, 8.0) * 0.13) * clear;
            // Low sun: the air around it burns, and the far side of the sky turns rose.
            float low = exp(-up * 5.5);
            sky += uGold * clear * low * (vec3(1.0, 0.46, 0.1) * pow(facing, 5.0) * 1.1 + vec3(0.13, 0.04, 0.05) * smoothstep(0.1, -0.8, dot(d, uSun)));
            if (uNight > 0.05) {
              vec3 cell = floor(d * 105.0);
              vec3 local = fract(d * 105.0) - 0.5;
              float star = step(0.9955, hash(cell)) * smoothstep(0.36, 0.0, length(local));
              float twinkle = 0.7 + 0.3 * sin(uTime * 2.0 + hash(cell + 3.0) * 40.0);
              sky += vec3(0.95, 0.96, 1.0) * star * twinkle * uNight * clear * smoothstep(0.02, 0.25, d.y);
            }
            // Fair weather: photographed clouds, drifting slowly round.
            float fair = 1.0 - smoothstep(0.15, 0.45, uCloud);
            if (d.y > 0.0 && fair > 0.0) {
              vec2 at = vec2(atan(d.z, d.x) / 6.2831853 + uTime * 0.00004, asin(d.y) / 1.5707963);
              // Taken by level: the seam behind would otherwise show as a line.
              vec3 seen = textureLod(uClouds, at, 0.0).rgb;
              float cloud = seen.r * mix(0.55, 0.96, smoothstep(0.0, 0.12, d.y)) * fair;
              float glow = 0.55 + 0.45 * facing;
              vec3 lit = mix(uZenith * 1.1 + 0.16, uSunColor * vec3(1.75, 1.75, 1.8), pow(seen.g, 1.3)) * mix(1.0, 0.1, uNight);
              lit += uSunColor * pow(facing, 12.0) * (1.0 - seen.r) * 1.2;
              sky = mix(sky, mix(uHorizon * 1.1, lit, smoothstep(0.0, 0.14, d.y) * glow + (1.0 - glow)), cloud);
            }
            if (d.y > 0.015 && fair < 1.0) {
              vec2 p = d.xz / (d.y + 0.16) * 0.12;
              float n = billow(p);
              float cover = mix(0.56, 0.3, uCloud);
              float cloud = smoothstep(cover, cover + 0.16, n) * smoothstep(0.015, 0.2, d.y);
              if (cloud > 0.0) {
                // The side facing the sun is bright, and thick parts shade themselves.
                vec2 way = uSun.xz / (uSun.y + 0.3) * 0.02;
                float thick = smoothstep(cover, cover + 0.34, n);
                float ahead = smoothstep(cover - 0.04, cover + 0.3, billow(p + way));
                float shade = clamp(1.0 - ahead * 0.55 - thick * 0.22, 0.0, 1.0);
                vec3 dark = mix(vec3(0.56, 0.63, 0.74), vec3(0.42, 0.45, 0.49), uCloud);
                vec3 bright = mix(vec3(1.5, 1.46, 1.38), vec3(0.74, 0.78, 0.82), uCloud * 0.85);
                vec3 lit = mix(dark, bright, shade) * mix(1.0, 0.13, uNight);
                lit *= mix(vec3(1.0), uSunColor, 0.6 * clear) * mix(vec3(1.0), vec3(0.42, 0.46, 0.52), uGloom);
                // Thin edges near the sun light up.
                lit += uSunColor * pow(facing, 10.0) * (1.0 - thick) * 0.9 * clear;
                lit = mix(uHorizon, lit, smoothstep(0.02, 0.3, d.y));
                sky = mix(sky, lit, cloud * mix(0.86, 0.96, uCloud) * (1.0 - fair));
              }
            }
            if (uBow > 0.01) {
              // 42 degrees from the point opposite the sun, red outside, with a faint second one.
              float ring = acos(clamp(dot(d, -uSun), -1.0, 1.0));
              float band = (ring - 0.7) / 0.05;
              float second = (0.925 - ring) / 0.07;
              vec3 hue = clamp(vec3(1.5 - abs(band - 0.95) * 2.6, 1.3 - abs(band - 0.52) * 3.0, 1.4 - abs(band - 0.1) * 2.8), 0.0, 1.0);
              vec3 hue2 = clamp(vec3(1.5 - abs(second - 0.95) * 2.6, 1.3 - abs(second - 0.52) * 3.0, 1.4 - abs(second - 0.1) * 2.8), 0.0, 1.0);
              sky += (hue * 0.2 + hue2 * 0.045 + step(ring, 0.7) * 0.025) * uBow * smoothstep(-0.02, 0.12, d.y);
            }
            sky = mix(sky, uHorizon, uFog);
            sky = mix(sky, uGround, smoothstep(0.0, -0.08, d.y) * uBounce);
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
      const { size, reach } = this.shadowMap;
      this.sun.shadow.mapSize.set(size, size);
      const { camera } = this.sun.shadow;
      camera.left = -reach;
      camera.right = reach;
      camera.top = reach;
      camera.bottom = -reach;
      camera.near = 1;
      camera.far = 320;
      this.sun.shadow.bias = -0.0006;
      this.sun.shadow.normalBias = 0.045;
      this.sun.shadow.intensity = 0.82;
    }

    const drops = 4200;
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
          uWind: worldUniforms.uWind,
          uTint: { value: new THREE.Color('#c4d4da') },
        },
        vertexShader: `
          uniform float uTime; uniform float uWind; varying float vFade;
          void main() {
            float tail = step(50.0, position.y);
            float y = mod(position.y - tail * 100.0 - uTime * 17.0, 18.0) - 4.0 + tail * 0.8;
            vec4 world = modelMatrix * vec4(position.x + (tail * 0.8 - y) * (uWind - 0.7) * 0.22, y, position.z, 1.0);
            gl_Position = projectionMatrix * viewMatrix * world;
            vFade = 1.0 - tail * 0.7;
          }`,
        fragmentShader: `
          uniform float uRain; uniform vec3 uTint; varying float vFade;
          void main() { gl_FragColor = vec4(uTint, 0.62 * uRain * vFade); }`,
      }),
    );
    this.rain.frustumCulled = false;
    const flakes = 5200;
    const places = new Float32Array(flakes * 3);
    for (let i = 0; i < flakes; i += 1)
      places.set(
        [
          ((i * 0.7548776) % 1) * 40 - 20,
          ((i * 0.5698402) % 1) * 16,
          ((i * 0.381966) % 1) * 40 - 20,
        ],
        i * 3,
      );
    this.snow = new THREE.Points(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(places, 3)),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
          uTime: worldUniforms.uTime,
          uAmount: { value: 0 },
          uLight: { value: new THREE.Color() },
          uHeight: { value: 900 },
        },
        vertexShader: `
          uniform float uTime; uniform float uHeight; varying float vShow;
          void main() {
            float own = fract(position.x * 7.13 + position.z * 3.7);
            float y = mod(position.y - uTime * (1.1 + own * 0.7), 16.0) - 3.0;
            vec3 at = position;
            at.x = mod(position.x + uTime * 0.5 + sin(uTime * 0.9 + own * 40.0) * 0.5 + 20.0, 40.0) - 20.0;
            at.z += cos(uTime * 0.7 + own * 30.0) * 0.5;
            vec4 seen = viewMatrix * modelMatrix * vec4(at.x, y, at.z, 1.0);
            gl_Position = projectionMatrix * seen;
            gl_PointSize = clamp((0.022 + own * 0.02) * uHeight / max(0.5, -seen.z), 1.2, 16.0);
            vShow = smoothstep(0.5, 1.6, -seen.z);
          }`,
        fragmentShader: `
          uniform float uAmount; uniform vec3 uLight; varying float vShow;
          void main() {
            float d = length(gl_PointCoord - 0.5);
            gl_FragColor = vec4(uLight, smoothstep(0.5, 0.2, d) * 0.9 * uAmount * vShow);
          }`,
      }),
    );
    this.snow.frustumCulled = false;
    this.group.add(this.dome, this.sun, this.sun.target, this.fill, this.rain, this.snow);
  }

  private readonly across = new THREE.Vector3();
  private readonly along = new THREE.Vector3();

  private get shadowMap(): { size: number; reach: number } {
    if (this.shadowMode !== 'high') return { size: 2048, reach: 42 };
    return this.options.ultra ? { size: 4096, reach: 110 } : { size: 4096, reach: 72 };
  }

  /**
   * Turns the current sky into the light and reflections that rich materials use. Redone only when
   * the sky has visibly changed, because filtering it takes a few milliseconds.
   */
  light(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    hour: number,
    { cloud, fog }: Weather,
  ): void {
    if (!this.options.rich) return;
    const now = hour * 4 + cloud * 6 + fog * 3;
    if (Math.abs(now - this.lastLight) < 1 && scene.environment) return;
    this.lastLight = now;
    this.pmrem ??= new THREE.PMREMGenerator(renderer);
    const parent = this.dome.parent;
    const { visible } = this.dome;
    const at = this.dome.position.clone();
    const box = new THREE.Scene();
    this.dome.visible = true;
    this.dome.position.set(0, 0, 0);
    box.add(this.dome);
    this.dome.material.uniforms.uBounce.value = 1;
    const target = this.pmrem.fromScene(box, 0, 1, 2000);
    this.dome.material.uniforms.uBounce.value = 0;
    parent?.add(this.dome);
    this.dome.visible = visible;
    this.dome.position.copy(at);
    this.environment?.dispose();
    this.environment = target;
    scene.environment = target.texture;
    // Low sun lights one side of things and leaves the other to a dimmer sky.
    scene.environmentIntensity = lerp(1.55, 0.95, goldenHour(hour) * (1 - cloud * 0.8));
  }

  /** Makes the next call to `light` start over, after something else lit the scene. */
  forgetLight(): void {
    this.lastLight = Infinity;
  }

  /** 0..1 light of a lightning strike, on top of everything else. */
  strike = 0;

  get toSun(): THREE.Vector3 {
    return this.direction;
  }

  /** How strongly the air lights up towards the sun: most at the ends of a clear day. */
  glow = 0;

  get skyColor(): THREE.Color {
    return this.horizon;
  }

  /** Blends every light and colour for the current hour, weather, and viewpoint. */
  update(
    hour: number,
    weather: Weather,
    focus: THREE.Vector3,
    eye: THREE.Vector3,
    indoor: boolean,
    /** Level direction of view, shorter when looking up or down. */
    ahead?: THREE.Vector3,
  ): void {
    const day = daylight(hour);
    const gold = goldenHour(hour) * (1 - weather.cloud * 0.6);
    const night = 1 - day;
    worldUniforms.uNight.value = Math.max(night, weather.cloud > 0.9 ? 0.35 : 0);
    this.glow = indoor ? 0 : day * (0.3 + gold * 0.9) * (1 - weather.cloud * 0.8);
    worldUniforms.uWetness.value = weather.wetness;
    worldUniforms.uOvercast.value = Math.max(weather.cloud > 0.2 ? weather.cloud : 0, weather.fog);
    worldUniforms.uRain.value = indoor ? 0 : weather.rain;
    worldUniforms.uSnow.value = indoor ? 0 : weather.cover;
    // Wind comes in gusts: two slow waves that hardly ever meet.
    const time = worldUniforms.uTime.value;
    const gust = Math.max(0, Math.sin(time * 0.31) * Math.sin(time * 0.113 + 1.7));
    worldUniforms.uWind.value = 0.7 + weather.wind * (1.45 + gust * 1.1);
    // After a shower, with the sun low behind you.
    this.dome.material.uniforms.uBow.value =
      indoor || day < 0.4
        ? 0
        : clamp(weather.wetness * 1.4 - 0.3, 0, 1) *
          (1 - smoothstep(0.25, 0.6, weather.rain)) *
          (1 - smoothstep(0.5, 0.9, weather.cloud)) *
          (1 - smoothstep(0.55, 0.75, this.direction.y));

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
    // Under a thunderhead the day goes dark.
    const gloom = weather.wind * weather.rain;
    this.zenith.multiplyScalar(1 - gloom * 0.5);
    this.horizon.multiplyScalar(1 - gloom * 0.3);
    // Fog hides the blue and glows evenly.
    const mist = this.fogTint.copy(PALETTE.horizon.night).lerp(MIST, day);
    this.horizon.lerp(mist, weather.fog * 0.8);
    this.zenith.lerp(mist, weather.fog * 0.75);
    if (!indoor && this.strike > 0) {
      this.zenith.lerp(LIGHTNING, this.strike * 0.45);
      this.horizon.lerp(LIGHTNING, this.strike * 0.35);
    }
    blend(this.sun.color, PALETTE.sun);
    blend(this.fill.color, PALETTE.fill);
    blend(this.fill.groundColor, PALETTE.bounce);
    const { uniforms } = this.dome.material;
    (uniforms.uSunColor.value as THREE.Color).copy(this.sun.color);
    uniforms.uCloud.value = weather.cloud;
    uniforms.uGold.value = gold * smoothstep(0.02, 0.35, day);
    uniforms.uFog.value = Math.min(1, weather.fog * 1.1);
    uniforms.uGloom.value = gloom * (1 - this.strike * 0.6);

    this.direction.fromArray(lightDirection(hour));
    if (indoor) {
      // Ceiling lights: soft, from straight above, and the same at any hour.
      const { rich } = this.options;
      this.sun.intensity = rich ? 1.15 : 1.1;
      this.sun.color.set('#fff6ea');
      this.direction.set(0.16, 0.98, 0.12).normalize();
      this.fill.intensity = rich ? 0.75 : 2.4;
      this.fill.color.set('#fbfaf6');
      this.fill.groundColor.set(rich ? '#8d877c' : '#a9a297');
    } else {
      const { rich } = this.options;
      this.sun.intensity =
        lerp(rich ? 1.7 : 0.9, rich ? 4.2 : 3.1, day) *
        (1 + gold * 0.45) *
        (1 - Math.max(weather.cloud * 0.88, weather.fog * 0.82));
      this.fill.intensity = rich
        ? lerp(2.6, 0.35, day)
        : lerp(1.5, 1.8, day) + weather.cloud * 0.35 * day;
      this.fill.intensity += this.strike * 2.6;
    }
    this.ground.copy(this.fill.groundColor).multiplyScalar(lerp(0.4, 0.75, day));
    this.sun.target.position.copy(focus);
    if (this.shadowMode !== 'off') {
      // Outdoors most of the map lies ahead of the camera: shadows behind it are never seen.
      const { reach, size } = this.shadowMap;
      const centre = this.sun.target.position;
      if (ahead && !indoor)
        centre
          .copy(eye)
          .setY(focus.y)
          .addScaledVector(ahead, reach * 0.62);
      // Snap to whole shadow texels, as the sun sees them, so edges do not crawl.
      const texel = (reach * 2) / size;
      this.across.set(this.direction.z, 0, -this.direction.x).normalize();
      this.along.crossVectors(this.direction, this.across);
      for (const axis of [this.across, this.along]) {
        const at = centre.dot(axis);
        centre.addScaledVector(axis, Math.round(at / texel) * texel - at);
      }
    }
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.direction, 160);
    this.sun.target.updateMatrixWorld();

    this.fog.color.copy(this.horizon).lerp(this.zenith, 0.12);
    this.fog.near = lerp(this.reach * 0.12, 40, weather.rain);
    this.fog.far = lerp(this.reach, Math.min(this.reach, 420), weather.rain);
    this.fog.near = lerp(this.fog.near, 3, weather.fog);
    this.fog.far = lerp(this.fog.far, 95, Math.sqrt(weather.fog));
    // Haze lies low: whoever looks down from high up sees further, but never to the edge.
    const above = 1 + Math.min(3, Math.max(0, eye.y - this.sun.target.position.y - 10) / 45);
    this.fog.near *= above;
    this.fog.far *= Math.min(2.1, above);
    this.dome.position.copy(eye);
    this.dome.visible = !indoor;
    this.rain.position.set(eye.x, eye.y - 4, eye.z);
    this.rain.visible = !indoor && weather.rain > 0.02;
    this.rain.material.uniforms.uRain.value = weather.rain;
    this.snow.position.set(eye.x, eye.y - 4, eye.z);
    this.snow.visible = !indoor && weather.snow > 0.02;
    this.snow.material.uniforms.uAmount.value = weather.snow;
    (this.snow.material.uniforms.uLight.value as THREE.Color)
      .set('#ffffff')
      .multiplyScalar(lerp(0.28, 0.95, day));
  }

  dispose(): void {
    this.environment?.dispose();
    this.pmrem?.dispose();
    this.dome.geometry.dispose();
    this.dome.material.dispose();
    this.rain.geometry.dispose();
    this.rain.material.dispose();
    this.snow.geometry.dispose();
    this.snow.material.dispose();
    this.sun.dispose();
    this.fill.dispose();
  }
}
