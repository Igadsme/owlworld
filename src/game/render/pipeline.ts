import * as THREE from 'three';
import type { GraphicsQuality, Settings } from '../../../shared/core/settings';
import type { PhotoLook } from '../../state/store';
import { mirrorUniform, worldUniforms } from './materials';
import * as PASS from './passes';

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
  /** Seconds since the picture before. */
  dt: number;
  /** Counts up whenever the view jumps, so that nothing of the last place shows in the next. */
  cut: number;
  /** Smear while the camera turns, 0 to 1, and how near whoever it follows stays sharp. */
  drag: number;
  spare: number;
}

const LOOKS: Record<
  PhotoLook,
  { tint: [number, number, number]; saturation: number; lift: number }
> = {
  natural: { tint: [1, 1, 1], saturation: 0.92, lift: 0 },
  warm: { tint: [1.07, 1, 0.88], saturation: 1.1, lift: 0.006 },
  cool: { tint: [0.92, 1, 1.09], saturation: 1, lift: 0.004 },
  faded: { tint: [1.02, 1, 0.96], saturation: 0.72, lift: 0.045 },
  mono: { tint: [1, 1, 1], saturation: 0, lift: 0.01 },
};

const BLOOM_LEVELS = 5;
const SAMPLES: Record<GraphicsQuality, number> = { low: 6, medium: 9, high: 12, ultra: 24 };
const STEPS: Record<GraphicsQuality, number> = { low: 12, medium: 16, high: 26, ultra: 44 };
/** Where in a pixel each picture is taken: spread as evenly as sixteen points can be. */
const SHAKES = Array.from({ length: 16 }, (_, i) => {
  const halton = (base: number): number => {
    let [sum, f] = [0, 1];
    for (let n = i + 1; n > 0; n = Math.floor(n / base)) {
      f /= base;
      sum += f * (n % base);
    }
    return sum - 0.5;
  };
  return [halton(2), halton(3)] as const;
});

type PassName =
  | 'occlusion'
  | 'smooth'
  | 'mirror'
  | 'soften'
  | 'shafts'
  | 'compose'
  | 'steady'
  | 'drag'
  | 'shrink'
  | 'grow'
  | 'lens'
  | 'meter'
  | 'finish';

/**
 * Turns the lit scene into the finished picture. The scene is drawn with its full range of light
 * into a smoothed buffer. Corners are darkened, shiny ground mirrors what stands on it, and the air
 * glows towards the sun; the picture settles over a few frames; bright spots bleed; and everything
 * is developed like a photograph.
 */
export class Pipeline {
  private readonly scene: THREE.WebGLRenderTarget;
  private readonly occlusion: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private readonly lit: THREE.WebGLRenderTarget;
  private readonly chain: THREE.WebGLRenderTarget[] = [];
  private readonly rise: THREE.WebGLRenderTarget[] = [];
  private meter: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  /** High only: sunbeams, reflections, and the pictures before this one. */
  private readonly rich: {
    shafts: THREE.WebGLRenderTarget;
    mirror: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
    history: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  } | null;
  /** Made the first time something needs it. */
  private readonly spare: { lens?: THREE.WebGLRenderTarget; drag?: THREE.WebGLRenderTarget } = {};
  private readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly stage = new THREE.Scene();
  private readonly eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly project = new THREE.Matrix4();
  private readonly unproject = new THREE.Matrix4();
  private readonly clip = new THREE.Vector2();
  private readonly turn = { value: 0 };
  private readonly sunView = new THREE.Vector3();
  private readonly sunAt = new THREE.Vector2();
  /** From a place in this picture to its place in the last one. */
  private readonly before = new THREE.Matrix4();
  private readonly lastView = new THREE.Matrix4();
  private readonly pass: Record<PassName, THREE.ShaderMaterial>;
  private readonly blank: THREE.DataTexture;
  private width = 0;
  private height = 0;
  private count = 0;
  private cut = -1;
  private known = false;

  constructor(quality: GraphicsQuality, effects: Settings['effects']) {
    const target = (options: THREE.RenderTargetOptions = {}): THREE.WebGLRenderTarget =>
      new THREE.WebGLRenderTarget(1, 1, {
        type: THREE.HalfFloatType,
        depthBuffer: false,
        ...options,
      });
    const pair = (): [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] => [target(), target()];
    this.scene = target({ depthBuffer: true, samples: 4 });
    this.scene.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.occlusion = pair();
    this.lit = target();
    this.meter = pair();
    for (let i = 0; i < BLOOM_LEVELS; i += 1) {
      this.chain.push(target());
      if (i < BLOOM_LEVELS - 1) this.rise.push(target());
    }
    this.rich = effects === 'high' ? { shafts: target(), mirror: pair(), history: pair() } : null;
    this.blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
    this.blank.needsUpdate = true;
    const depth = {
      tDepth: { value: this.scene.depthTexture },
      uUnproject: { value: this.unproject },
      uClip: { value: this.clip },
      uTurn: this.turn,
    };
    const make = (
      fragmentShader: string,
      uniforms: Record<string, unknown>,
      defines: Record<string, number> = {},
    ): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial({
        vertexShader: PASS.VERTEX,
        fragmentShader,
        uniforms: {
          ...depth,
          ...Object.fromEntries(
            Object.entries(uniforms).map(([name, value]) => [name, { value } as THREE.IUniform]),
          ),
        },
        defines,
        depthTest: false,
        depthWrite: false,
      });
    const texel = (): THREE.Vector2 => new THREE.Vector2();
    const { rich, project, before, sunView, blank } = this;
    this.pass = {
      occlusion: make(
        PASS.OCCLUSION,
        { uTexel: texel(), uReach: 0.9, uSun: sunView, uTouch: 0, uProject: project },
        { SAMPLES: SAMPLES[quality] },
      ),
      smooth: make(PASS.SMOOTH, { tMap: null, uStep: texel() }),
      mirror: make(
        PASS.MIRROR,
        { tMap: this.scene.texture, uTexel: texel(), uProject: project },
        { STEPS: STEPS[quality] },
      ),
      soften: make(PASS.SOFTEN, { tMap: null, uTexel: texel() }),
      shafts: make(PASS.SHAFTS, { uSunAt: this.sunAt, uAspect: 1 }),
      compose: make(PASS.COMPOSE, {
        tMap: this.scene.texture,
        tOcclusion: this.occlusion[0].texture,
        tMirror: rich?.mirror[1].texture ?? blank,
        tShafts: rich?.shafts.texture ?? blank,
        uTouch: 0,
        uShine: 0,
        uSun: sunView,
        uSunColor: new THREE.Color(),
        uAir: 0,
      }),
      steady: make(PASS.STEADY, {
        tMap: this.lit.texture,
        tOld: null,
        uTexel: texel(),
        uBefore: before,
        uKeep: 0,
      }),
      drag: make(PASS.DRAG, { tMap: null, uBefore: before, uOpen: 0, uSpare: 0 }),
      shrink: make(PASS.SHRINK, { tMap: null, uTexel: texel(), uFirst: 0 }),
      grow: make(PASS.GROW, { tMap: null, tAdd: null, uTexel: texel() }),
      lens: make(PASS.LENS, { tMap: null, uFocus: 5, uAperture: 0, uAspect: 1 }),
      meter: make(PASS.METER, { tMap: null, tOld: null, uPace: 1 }),
      finish: make(PASS.FINISH, {
        tMap: null,
        tBloom: this.rise[0].texture,
        tMeter: null,
        uExposure: 1,
        uAdapt: 0.5,
        uTint: new THREE.Vector3(1, 1, 1),
        uSaturation: 1,
        uLift: 0,
      }),
    };
    this.pass.finish.uniforms.uTime = worldUniforms.uTime;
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

  /** How many pictures a still view needs until it has settled. */
  get settling(): number {
    return this.rich ? SHAKES.length : 1;
  }

  resize(width: number, height: number): void {
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.known = false;
    const part = (by: number): [number, number] => [
      Math.max(1, Math.ceil(width / by)),
      Math.max(1, Math.ceil(height / by)),
    ];
    const { rich, spare } = this;
    for (const target of [this.scene, this.lit, ...(rich?.history ?? []), spare.lens, spare.drag])
      target?.setSize(width, height);
    for (const target of [...this.occlusion, ...(rich?.mirror ?? [])]) target.setSize(...part(2));
    rich?.shafts.setSize(...part(4));
    this.chain.forEach((target, i) => target.setSize(...part(2 ** (i + 1))));
    this.rise.forEach((target, i) => target.setSize(...part(2 ** (i + 1))));
  }

  private draw(
    renderer: THREE.WebGLRenderer,
    name: PassName,
    target: THREE.WebGLRenderTarget | null,
    values: Record<string, unknown> = {},
  ): THREE.Texture | null {
    const material = this.pass[name];
    for (const [key, value] of Object.entries(values)) {
      const uniform = material.uniforms[key];
      if (Array.isArray(value)) (uniform.value as THREE.Vector2).fromArray(value as number[]);
      else uniform.value = value;
    }
    this.quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(this.stage, this.eye);
    return target?.texture ?? null;
  }

  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    finish: Finish,
  ): void {
    const { rich } = this;
    if (finish.cut !== this.cut) this.known = false;
    this.cut = finish.cut;
    this.count += 1;
    const shake = SHAKES[this.count % SHAKES.length];
    this.turn.value = rich ? this.count % SHAKES.length : 0;
    this.project.copy(camera.projectionMatrix);
    this.unproject.copy(camera.projectionMatrixInverse);
    this.clip.set(camera.near, camera.far);
    if (rich) {
      const { elements } = camera.projectionMatrix;
      elements[8] += (shake[0] * 2) / this.width;
      elements[9] += (shake[1] * 2) / this.height;
    }
    mirrorUniform.value = rich ? 1 : 0;
    renderer.setRenderTarget(this.scene);
    renderer.render(scene, camera);
    mirrorUniform.value = 0;
    camera.projectionMatrix.copy(this.project);
    // The passes below read the shadows drawn above; nothing they draw casts any.
    const { shadowMap } = renderer;
    const shadows = shadowMap.autoUpdate;
    shadowMap.autoUpdate = false;
    // From the screen now, out into the world, and onto the screen of a frame ago.
    this.before.copy(this.lastView).multiply(camera.matrixWorld).multiply(this.unproject);
    this.lastView.copy(this.project).multiply(camera.matrixWorldInverse);
    const { known } = this;
    this.known = true;

    this.sunView.copy(finish.sun).transformDirection(camera.matrixWorldInverse);
    const touch = rich && finish.air > 0 ? 0.42 : 0;
    const [a, b] = this.occlusion;
    this.draw(renderer, 'occlusion', a, { uTexel: [1 / a.width, 1 / a.height], uTouch: touch });
    this.draw(renderer, 'smooth', b, { tMap: a.texture, uStep: [1 / a.width, 0] });
    this.draw(renderer, 'smooth', a, { tMap: b.texture, uStep: [0, 1 / a.height] });

    let shine = 0;
    if (rich) {
      const [from, to] = rich.mirror;
      const uTexel = [1 / from.width, 1 / from.height];
      this.draw(renderer, 'mirror', from, { uTexel });
      this.draw(renderer, 'soften', to, { tMap: from.texture, uTexel });
      if (finish.air > 0 && this.sunView.z < -0.05) {
        const at = this.sunView.clone().applyMatrix4(camera.projectionMatrix);
        this.sunAt.set(at.x * 0.5 + 0.5, at.y * 0.5 + 0.5);
        const off = Math.max(Math.abs(at.x), Math.abs(at.y));
        shine = THREE.MathUtils.clamp(1.7 - off, 0, 1) * finish.air * 0.5;
        if (shine > 0) this.draw(renderer, 'shafts', rich.shafts, { uAspect: camera.aspect });
      }
    }
    let picture = this.draw(renderer, 'compose', this.lit, {
      uTouch: touch,
      uShine: shine,
      uSunColor: finish.sunColor,
      uAir: finish.air,
    });
    if (rich) {
      const [old, next] = rich.history;
      picture = this.draw(renderer, 'steady', next, {
        tMap: picture,
        tOld: old.texture,
        uTexel: [1 / this.width, 1 / this.height],
        uKeep: known ? 0.9 : 0,
      });
      rich.history.reverse();
    }
    const extra = (name: 'lens' | 'drag'): THREE.WebGLRenderTarget =>
      (this.spare[name] ??= new THREE.WebGLRenderTarget(this.width, this.height, {
        type: THREE.HalfFloatType,
        depthBuffer: false,
      }));
    if (finish.drag > 0 && known)
      picture = this.draw(renderer, 'drag', extra('drag'), {
        tMap: picture,
        // The shutter is open for as long as a film camera's, whatever the frame rate.
        uOpen: Math.min(1, (finish.drag * 0.018) / Math.max(finish.dt, 0.004)),
        uSpare: finish.spare,
      });

    let from: THREE.Texture | null = picture;
    let size = [this.width, this.height];
    this.chain.forEach((to, i) => {
      const uTexel = [1 / size[0], 1 / size[1]];
      from = this.draw(renderer, 'shrink', to, { tMap: from, uTexel, uFirst: i === 0 ? 1 : 0 });
      size = [to.width, to.height];
    });
    for (let i = this.rise.length - 1; i >= 0; i -= 1) {
      const to = this.rise[i];
      const uTexel = [1 / size[0], 1 / size[1]];
      from = this.draw(renderer, 'grow', to, { tMap: from, tAdd: this.chain[i].texture, uTexel });
      size = [to.width, to.height];
    }
    if (finish.aperture > 0)
      picture = this.draw(renderer, 'lens', extra('lens'), {
        tMap: picture,
        uFocus: Math.max(0.3, finish.focus),
        uAperture: finish.aperture,
        uAspect: camera.aspect,
      });
    const [seen, next] = this.meter;
    this.draw(renderer, 'meter', next, {
      tMap: this.lit.texture,
      tOld: seen.texture,
      uPace: known ? 1 - Math.exp(-finish.dt * 1.6) : 1,
    });
    this.meter.reverse();
    const look = LOOKS[finish.look];
    this.draw(renderer, 'finish', null, {
      tMap: picture,
      tMeter: next.texture,
      uExposure: finish.exposure,
      uTint: look.tint,
      uSaturation: look.saturation,
      uLift: look.lift,
    });
    shadowMap.autoUpdate = shadows;
  }

  dispose(): void {
    this.scene.depthTexture?.dispose();
    const { rich, spare } = this;
    for (const target of [
      this.scene,
      this.lit,
      ...this.occlusion,
      ...this.meter,
      ...this.chain,
      ...this.rise,
      ...(rich ? [rich.shafts, ...rich.mirror, ...rich.history] : []),
      spare.lens,
      spare.drag,
    ])
      target?.dispose();
    Object.values(this.pass).forEach((material) => material.dispose());
    this.blank.dispose();
    this.quad.geometry.dispose();
  }
}
