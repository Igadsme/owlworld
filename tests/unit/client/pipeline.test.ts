import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Pipeline, type Finish } from '../../../src/game/render/pipeline';

const finish: Finish = {
  sun: new THREE.Vector3(0, 0.3, -1).normalize(),
  sunColor: new THREE.Color('#fff'),
  air: 0.6,
  exposure: 1,
  look: 'natural',
  focus: 4,
  aperture: 0,
  dt: 1 / 60,
  cut: 0,
  drag: 0,
  spare: 6,
};

/** Notes which buffer each pass is drawn into, and with what. */
function recorder() {
  const passes: {
    material: THREE.ShaderMaterial | null;
    target: THREE.WebGLRenderTarget | null;
  }[] = [];
  let target: THREE.WebGLRenderTarget | null = null;
  const renderer = {
    shadowMap: { autoUpdate: true },
    setRenderTarget: (next: THREE.WebGLRenderTarget | null) => (target = next),
    render: (scene: THREE.Scene) => {
      const [first] = scene.children;
      const material =
        first instanceof THREE.Mesh ? (first.material as THREE.ShaderMaterial) : null;
      passes.push({ material, target });
    },
  };
  return { passes, renderer: renderer as unknown as THREE.WebGLRenderer };
}

describe('Pipeline', () => {
  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 1000);
  camera.updateMatrixWorld();

  it('draws the scene first, finishes on the screen, and leaves shadows as it found them', () => {
    const pipeline = new Pipeline('high', 'high');
    pipeline.resize(1280, 720);
    const { passes, renderer } = recorder();
    pipeline.render(renderer, new THREE.Scene(), camera, finish);
    expect(passes[0].material).toBeNull();
    expect(passes[0].target?.width).toBe(1280);
    expect(passes.at(-1)?.target).toBeNull();
    expect(renderer.shadowMap.autoUpdate).toBe(true);
    pipeline.dispose();
  });

  it('adds passes for sunbeams and for lens blur only when they show', () => {
    const count = (effects: 'low' | 'high', more: Partial<Finish> = {}): number => {
      const pipeline = new Pipeline('medium', effects);
      pipeline.resize(640, 360);
      pipeline.resize(640, 360);
      const { passes, renderer } = recorder();
      pipeline.render(renderer, new THREE.Scene(), camera, { ...finish, ...more });
      pipeline.dispose();
      return passes.length;
    };
    const plain = count('low');
    // Reflections, their blur, and smoothing over time come with the highest setting.
    const rich = count('high', { sun: new THREE.Vector3(0, 0.3, 1).normalize() });
    expect(rich).toBe(plain + 3);
    expect(count('high')).toBe(rich + 1);
    expect(count('low', { aperture: 0.6 })).toBe(plain + 1);
  });

  it('keeps earlier pictures only while the view is the same, and puts the camera back', () => {
    const pipeline = new Pipeline('high', 'high');
    pipeline.resize(640, 360);
    const lens = camera.projectionMatrix.clone();
    const kept = (more: Partial<Finish> = {}): number[] => {
      const { passes, renderer } = recorder();
      const seen: number[] = [];
      const { render } = renderer;
      renderer.render = (scene, by) => {
        render(scene, by);
        const { material } = passes.at(-1)!;
        for (const name of ['uKeep', 'uPace', 'uOpen'])
          if (material?.uniforms[name]) seen.push(material.uniforms[name].value as number);
      };
      pipeline.render(renderer, new THREE.Scene(), camera, { ...finish, ...more });
      return seen;
    };
    expect(kept()).toEqual([0, 1]);
    const [keep, pace] = kept();
    expect(keep).toBeGreaterThan(0.5);
    expect(pace).toBeLessThan(0.1);
    // The camera went somewhere else: nothing of the old place may show, blurred or not.
    expect(kept({ cut: 1, drag: 1 })).toEqual([0, 1]);
    const [, open] = kept({ cut: 1, drag: 1 });
    expect(open).toBeCloseTo(1);
    expect(kept({ cut: 1, drag: 1, dt: 0.1 })[1]).toBeCloseTo(0.18);
    expect(camera.projectionMatrix.equals(lens)).toBe(true);
    pipeline.dispose();
  });

  it('develops each film differently', () => {
    const pipeline = new Pipeline('ultra', 'high');
    pipeline.resize(320, 180);
    const saturation = (look: Finish['look']): number => {
      const { passes, renderer } = recorder();
      pipeline.render(renderer, new THREE.Scene(), camera, { ...finish, look });
      return passes.at(-1)!.material!.uniforms.uSaturation.value as number;
    };
    expect(saturation('mono')).toBe(0);
    expect(saturation('faded')).toBeLessThan(saturation('natural'));
    pipeline.dispose();
  });
});
