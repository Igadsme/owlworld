import * as THREE from 'three';
import type { GraphicsQuality, Settings } from '../../../shared/core/settings';
import type { PhotoLook } from '../../state/store';
import { worldUniforms } from './materials';

/** What the last step does to the finished picture. */
export interface Finish {
  /** Direction to the sun, and how strongly it glows through the air. Zero indoors and at night. */
  sun: THREE.Vector3;
  sunColor: THREE.Color;
  air: number;
  /** Multiplies the light reaching the film. */
  exposure: number;
  look: PhotoLook;
  /** Photo mode only: distance in metres that is sharp, and how fast the rest blurs. */
  focus: number;
  aperture: number;
}

const LOOKS: Record<
  PhotoLook,
  { tint: [number, number, number]; saturation: number; lift: number }
> = {
  natural: { tint: [1, 1, 1], saturation: 1, lift: 0 },
  warm: { tint: [1.07, 1, 0.88], saturation: 1.1, lift: 0.006 },
  cool: { tint: [0.92, 1, 1.09], saturation: 1, lift: 0.004 },
  faded: { tint: [1.02, 1, 0.96], saturation: 0.72, lift: 0.045 },
  mono: { tint: [1, 1, 1], saturation: 0, lift: 0.01 },
};

const VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const DEPTH = `
uniform sampler2D tDepth;
uniform mat4 uUnproject;
uniform vec2 uClip;
/** Metres in front of the camera. */
float metres(float depth) {
  float z = depth * 2.0 - 1.0;
  return 2.0 * uClip.x * uClip.y / (uClip.y + uClip.x - z * (uClip.y - uClip.x));
}
vec3 viewAt(vec2 uv) {
  float depth = texture2D(tDepth, uv).x;
  vec4 p = uUnproject * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
float hash12(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}`;

const OCCLUSION = `
varying vec2 vUv;
uniform vec2 uTexel;
uniform float uReach;
${DEPTH}
void main() {
  float raw = texture2D(tDepth, vUv).x;
  if (raw >= 0.99999) { gl_FragColor = vec4(1.0, 1.0, 0.0, 1.0); return; }
  vec3 p = viewAt(vUv);
  // The nearer neighbour on each side gives a clean direction at silhouettes.
  vec3 r = viewAt(vUv + vec2(uTexel.x, 0.0)) - p;
  vec3 l = p - viewAt(vUv - vec2(uTexel.x, 0.0));
  vec3 u = viewAt(vUv + vec2(0.0, uTexel.y)) - p;
  vec3 d = p - viewAt(vUv - vec2(0.0, uTexel.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  // Search a fixed distance in the world, but never more than a slice of the screen.
  float radius = clamp(uReach / -p.z, uTexel.y * 3.0, 0.16);
  float reach = radius * -p.z;
  float turn = hash12(gl_FragCoord.xy) * 6.2831853;
  float jitter = hash12(gl_FragCoord.yx + 17.0);
  float dark = 0.0;
  float aspect = uTexel.x / uTexel.y;
  for (int i = 0; i < SAMPLES; i++) {
    float t = (float(i) + jitter) / float(SAMPLES);
    float a = turn + float(i) * 2.3999632;
    vec2 at = vUv + vec2(cos(a) * aspect, sin(a)) * radius * (0.04 + t * t * 0.96);
    vec3 v = viewAt(at) - p;
    float far = length(v);
    float bias = 0.03 + -p.z * 0.0012;
    float hit = max(0.0, dot(v, n) - bias) / (far + 1e-4);
    dark += hit * smoothstep(1.6, 0.35, far / max(reach, 1e-3));
  }
  float open = clamp(1.0 - dark * 2.1 / float(SAMPLES), 0.0, 1.0);
  // Far away a pixel covers more than the search, so the effect bows out.
  open = mix(open, 1.0, smoothstep(60.0, 160.0, -p.z));
  gl_FragColor = vec4(open, clamp(-p.z / 200.0, 0.0, 1.0), 0.0, 1.0);
}`;

/** Smooths the speckle of the search without smearing it across edges in depth. */
const SMOOTH = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform vec2 uStep;
void main() {
  vec2 mid = texture2D(tMap, vUv).rg;
  float sum = mid.r;
  float weight = 1.0;
  for (int i = 1; i <= 3; i++) {
    for (int s = -1; s <= 1; s += 2) {
      vec2 there = texture2D(tMap, vUv + uStep * float(i * s)).rg;
      float w = exp(-abs(there.g - mid.g) * 260.0 / (0.08 + mid.g * 2.0)) * (1.0 - float(i) * 0.22);
      sum += there.r * w;
      weight += w;
    }
  }
  gl_FragColor = vec4(sum / weight, mid.g, 0.0, 1.0);
}`;

const SHRINK = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform vec2 uTexel;
uniform float uFirst;
vec3 at(vec2 o) { return min(texture2D(tMap, vUv + o * uTexel).rgb, vec3(24.0)); }
void main() {
  vec3 c = at(vec2(0.0)) * 0.25;
  c += (at(vec2(-1.0)) + at(vec2(1.0)) + at(vec2(-1.0, 1.0)) + at(vec2(1.0, -1.0))) * 0.125;
  c += (at(vec2(-2.0, 0.0)) + at(vec2(2.0, 0.0)) + at(vec2(0.0, 2.0)) + at(vec2(0.0, -2.0))) * 0.0625;
  if (uFirst > 0.5) {
    float bright = max(c.r, max(c.g, c.b));
    c *= smoothstep(1.1, 3.2, bright);
  }
  gl_FragColor = vec4(c, 1.0);
}`;

const GROW = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform sampler2D tAdd;
uniform vec2 uTexel;
vec3 at(vec2 o) { return texture2D(tMap, vUv + o * uTexel).rgb; }
void main() {
  vec3 c = at(vec2(0.0)) * 0.25;
  c += (at(vec2(-1.0, 0.0)) + at(vec2(1.0, 0.0)) + at(vec2(0.0, 1.0)) + at(vec2(0.0, -1.0))) * 0.125;
  c += (at(vec2(-1.0)) + at(vec2(1.0)) + at(vec2(-1.0, 1.0)) + at(vec2(1.0, -1.0))) * 0.0625;
  gl_FragColor = vec4(c * 0.72 + texture2D(tAdd, vUv).rgb, 1.0);
}`;

/** Rays through gaps in the leaves: sky that is visible, smeared away from the sun. */
const SHAFTS = `
varying vec2 vUv;
uniform sampler2D tDepth;
uniform vec2 uSunAt;
uniform float uAspect;
float hash12(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec2 way = (uSunAt - vUv) * 0.72;
  float jitter = hash12(gl_FragCoord.xy);
  float light = 0.0;
  for (int i = 0; i < 28; i++) {
    float t = (float(i) + jitter) / 28.0;
    vec2 at = vUv + way * t;
    vec2 off = (uSunAt - at) * vec2(uAspect, 1.0);
    float sky = step(0.99999, texture2D(tDepth, clamp(at, 0.0, 1.0)).x);
    light += sky * exp(-dot(off, off) * 14.0) * (1.0 - t * 0.35);
  }
  gl_FragColor = vec4(vec3(light / 28.0), 1.0);
}`;

const LENS = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform float uFocus;
uniform float uAperture;
uniform float uAspect;
${DEPTH}
float blur(float z) { return clamp(abs(1.0 / uFocus - 1.0 / z) * uAperture * 0.05, 0.0, 0.022); }
void main() {
  float here = blur(metres(texture2D(tDepth, vUv).x));
  vec3 sum = texture2D(tMap, vUv).rgb;
  float weight = 1.0;
  float turn = hash12(gl_FragCoord.xy) * 6.2831853;
  for (int i = 1; i < 56; i++) {
    float r = sqrt(float(i) / 56.0) * 0.022;
    float a = turn + float(i) * 2.3999632;
    vec2 at = vUv + vec2(cos(a) / uAspect, sin(a)) * r;
    float there = blur(metres(texture2D(tDepth, at).x));
    // A blurred thing spreads over its neighbours; a sharp one never does.
    float w = smoothstep(r - 0.002, r + 0.002, max(there, min(here, there + 0.004)));
    vec3 c = min(texture2D(tMap, at).rgb, vec3(12.0));
    w *= 1.0 + dot(c, vec3(0.15));
    sum += c * w;
    weight += w;
  }
  gl_FragColor = vec4(sum / weight, 1.0);
}`;

const FINISH = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform sampler2D tOcclusion;
uniform sampler2D tBloom;
uniform sampler2D tShafts;
uniform vec4 uUse;
uniform vec3 uSun;
uniform vec3 uSunColor;
uniform float uAir;
uniform float uExposure;
uniform vec3 uTint;
uniform float uSaturation;
uniform float uLift;
uniform float uTime;
${DEPTH}
void main() {
  vec3 color = texture2D(tMap, vUv).rgb;
  float depth = texture2D(tDepth, vUv).x;
  vec3 p = viewAt(vUv);
  float away = length(p);
  if (uUse.x > 0.5) {
    float open = texture2D(tOcclusion, vUv).r;
    // Corners lose light from the sky, not from the sun, so bright spots are left alone.
    float bright = clamp(dot(color, vec3(0.2126, 0.7152, 0.0722)) * 0.5, 0.0, 1.0);
    float shade = mix(open, 1.0, bright * 0.55);
    color *= mix(vec3(shade), vec3(1.0), clamp(color * (1.0 - shade) * 0.5, 0.0, 0.35));
  }
  if (uAir > 0.0) {
    float facing = max(dot(p / away, uSun), 0.0);
    float haze = depth >= 0.99999 ? 0.0 : 1.0 - exp(-away / 520.0);
    color += uSunColor * uAir * haze * (pow(facing, 6.0) * 0.55 + 0.018);
  }
  if (uUse.y > 0.5) color += texture2D(tBloom, vUv).rgb * 0.055;
  if (uUse.z > 0.0) color += uSunColor * texture2D(tShafts, vUv).r * uUse.z;
  color *= uExposure * uTint;
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  color = gl_FragColor.rgb;
  float grey = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = max(vec3(0.0), mix(vec3(grey), color, uSaturation));
  color = color * (1.0 - uLift) + uLift;
  vec2 edge = vUv - 0.5;
  color *= 1.0 - dot(edge, edge) * 0.26;
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
  // A grain finer than one step of colour keeps skies from showing bands.
  gl_FragColor.rgb += (hash12(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 255.0;
}`;

const BLOOM_LEVELS = 5;
const SAMPLES: Record<GraphicsQuality, number> = { low: 6, medium: 9, high: 14, ultra: 24 };

/**
 * Turns the lit scene into the finished picture. The scene is drawn with its full range of light
 * into a smoothed buffer; then corners are darkened, bright spots bleed, the air glows towards the
 * sun, and everything is developed like a photograph.
 */
export class Pipeline {
  private readonly scene: THREE.WebGLRenderTarget;
  private readonly occlusion: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private readonly chain: THREE.WebGLRenderTarget[] = [];
  private readonly rise: THREE.WebGLRenderTarget[] = [];
  private readonly shafts: THREE.WebGLRenderTarget | null;
  private lensed: THREE.WebGLRenderTarget | null = null;
  private readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly stage = new THREE.Scene();
  private readonly eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly unproject = new THREE.Matrix4();
  private readonly clip = new THREE.Vector2();
  private readonly sunView = new THREE.Vector3();
  private readonly sunAt = new THREE.Vector2();
  private readonly pass: Record<
    'occlusion' | 'smooth' | 'shrink' | 'grow' | 'shafts' | 'lens' | 'finish',
    THREE.ShaderMaterial
  >;
  private readonly blank: THREE.DataTexture;
  private width = 0;
  private height = 0;

  constructor(quality: GraphicsQuality, effects: Settings['effects']) {
    const target = (options: THREE.RenderTargetOptions = {}): THREE.WebGLRenderTarget =>
      new THREE.WebGLRenderTarget(1, 1, {
        type: THREE.HalfFloatType,
        depthBuffer: false,
        ...options,
      });
    this.scene = target({ depthBuffer: true, samples: 4 });
    this.scene.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.occlusion = [target(), target()];
    for (let i = 0; i < BLOOM_LEVELS; i += 1) {
      this.chain.push(target());
      if (i < BLOOM_LEVELS - 1) this.rise.push(target());
    }
    this.shafts = effects === 'high' ? target() : null;
    this.blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this.blank.needsUpdate = true;
    const depth = {
      tDepth: { value: this.scene.depthTexture },
      uUnproject: { value: this.unproject },
      uClip: { value: this.clip },
    };
    const make = (
      fragmentShader: string,
      uniforms: Record<string, THREE.IUniform>,
      defines: Record<string, number> = {},
    ): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader,
        uniforms,
        defines,
        depthTest: false,
        depthWrite: false,
      });
    const texel = (): THREE.IUniform => ({ value: new THREE.Vector2() });
    this.pass = {
      occlusion: make(
        OCCLUSION,
        { ...depth, uTexel: texel(), uReach: { value: 0.9 } },
        { SAMPLES: SAMPLES[quality] },
      ),
      smooth: make(SMOOTH, { tMap: { value: null }, uStep: texel() }),
      shrink: make(SHRINK, { tMap: { value: null }, uTexel: texel(), uFirst: { value: 0 } }),
      grow: make(GROW, { tMap: { value: null }, tAdd: { value: null }, uTexel: texel() }),
      shafts: make(SHAFTS, {
        tDepth: depth.tDepth,
        uSunAt: { value: this.sunAt },
        uAspect: { value: 1 },
      }),
      lens: make(LENS, {
        ...depth,
        tMap: { value: this.scene.texture },
        uFocus: { value: 5 },
        uAperture: { value: 0 },
        uAspect: { value: 1 },
      }),
      finish: make(FINISH, {
        ...depth,
        tMap: { value: this.scene.texture },
        tOcclusion: { value: this.occlusion[0].texture },
        tBloom: { value: this.rise[0].texture },
        tShafts: { value: this.shafts?.texture ?? this.blank },
        uUse: { value: new THREE.Vector4(1, 1, 0, 0) },
        uSun: { value: this.sunView },
        uSunColor: { value: new THREE.Color() },
        uAir: { value: 0 },
        uExposure: { value: 1 },
        uTint: { value: new THREE.Vector3(1, 1, 1) },
        uSaturation: { value: 1 },
        uLift: { value: 0 },
        uTime: worldUniforms.uTime,
      }),
    };
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
    );
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(geometry, this.pass.finish);
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  resize(width: number, height: number): void {
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.scene.setSize(width, height);
    this.lensed?.setSize(width, height);
    const half = (by: number): [number, number] => [
      Math.max(1, Math.ceil(width / by)),
      Math.max(1, Math.ceil(height / by)),
    ];
    for (const target of this.occlusion) target.setSize(...half(2));
    this.shafts?.setSize(...half(4));
    this.chain.forEach((target, i) => target.setSize(...half(2 ** (i + 1))));
    this.rise.forEach((target, i) => target.setSize(...half(2 ** (i + 1))));
  }

  private draw(
    renderer: THREE.WebGLRenderer,
    material: THREE.ShaderMaterial,
    target: THREE.WebGLRenderTarget | null,
  ): void {
    this.quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(this.stage, this.eye);
  }

  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    finish: Finish,
  ): void {
    renderer.setRenderTarget(this.scene);
    renderer.render(scene, camera);
    // The passes below read the shadows drawn above; nothing they draw casts any.
    const { shadowMap } = renderer;
    const shadows = shadowMap.autoUpdate;
    shadowMap.autoUpdate = false;
    this.unproject.copy(camera.projectionMatrixInverse);
    this.clip.set(camera.near, camera.far);
    const { pass } = this;
    const [a, b] = this.occlusion;

    (pass.occlusion.uniforms.uTexel.value as THREE.Vector2).set(1 / a.width, 1 / a.height);
    this.draw(renderer, pass.occlusion, a);
    for (const [from, to, x, y] of [
      [a, b, 1, 0],
      [b, a, 0, 1],
    ] as const) {
      pass.smooth.uniforms.tMap.value = from.texture;
      (pass.smooth.uniforms.uStep.value as THREE.Vector2).set(x / a.width, y / a.height);
      this.draw(renderer, pass.smooth, to);
    }

    let from: THREE.WebGLRenderTarget = this.scene;
    this.chain.forEach((to, i) => {
      const { uniforms } = pass.shrink;
      uniforms.tMap.value = from.texture;
      (uniforms.uTexel.value as THREE.Vector2).set(1 / from.width, 1 / from.height);
      uniforms.uFirst.value = i === 0 ? 1 : 0;
      this.draw(renderer, pass.shrink, to);
      from = to;
    });
    for (let i = this.rise.length - 1; i >= 0; i -= 1) {
      const { uniforms } = pass.grow;
      uniforms.tMap.value = from.texture;
      uniforms.tAdd.value = this.chain[i].texture;
      (uniforms.uTexel.value as THREE.Vector2).set(1 / from.width, 1 / from.height);
      this.draw(renderer, pass.grow, this.rise[i]);
      from = this.rise[i];
    }

    const { uniforms } = pass.finish;
    this.sunView.copy(finish.sun).transformDirection(camera.matrixWorldInverse);
    let shine = 0;
    if (this.shafts && finish.air > 0 && this.sunView.z < -0.05) {
      const at = this.sunView.clone().applyMatrix4(camera.projectionMatrix);
      this.sunAt.set(at.x * 0.5 + 0.5, at.y * 0.5 + 0.5);
      const off = Math.max(Math.abs(at.x), Math.abs(at.y));
      shine = THREE.MathUtils.clamp(1.7 - off, 0, 1) * finish.air * 0.5;
      if (shine > 0) {
        pass.shafts.uniforms.uAspect.value = camera.aspect;
        this.draw(renderer, pass.shafts, this.shafts);
      }
    }
    let picture = this.scene;
    if (finish.aperture > 0) {
      this.lensed ??= new THREE.WebGLRenderTarget(this.width, this.height, {
        type: THREE.HalfFloatType,
        depthBuffer: false,
      });
      const lens = pass.lens.uniforms;
      lens.uFocus.value = Math.max(0.3, finish.focus);
      lens.uAperture.value = finish.aperture;
      lens.uAspect.value = camera.aspect;
      this.draw(renderer, pass.lens, this.lensed);
      picture = this.lensed;
    }
    const look = LOOKS[finish.look];
    uniforms.tMap.value = picture.texture;
    // A blurred corner cannot take a sharp shadow, so the lens goes without them.
    (uniforms.uUse.value as THREE.Vector4).set(finish.aperture > 0 ? 0 : 1, 1, shine, 0);
    (uniforms.uSunColor.value as THREE.Color).copy(finish.sunColor);
    uniforms.uAir.value = finish.air;
    uniforms.uExposure.value = finish.exposure;
    (uniforms.uTint.value as THREE.Vector3).set(...look.tint);
    uniforms.uSaturation.value = look.saturation;
    uniforms.uLift.value = look.lift;
    this.draw(renderer, pass.finish, null);
    shadowMap.autoUpdate = shadows;
  }

  dispose(): void {
    this.scene.depthTexture?.dispose();
    for (const target of [
      this.scene,
      ...this.occlusion,
      ...this.chain,
      ...this.rise,
      this.shafts,
      this.lensed,
    ])
      target?.dispose();
    Object.values(this.pass).forEach((material) => material.dispose());
    this.blank.dispose();
    this.quad.geometry.dispose();
  }
}
