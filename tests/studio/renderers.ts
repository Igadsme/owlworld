import * as THREE from 'three';

/**
 * The same scene of many separate things, drawn by the WebGL renderer the game uses and by the one
 * three.js offers for WebGPU. What is timed is the work of the processor for one frame, which is
 * what WebGPU promises to make cheaper.
 */
export interface Timing {
  renderer: 'webgl' | 'webgpu' | 'webgpu-on-webgl';
  things: number;
  /** Milliseconds of script for each frame: half of all frames were faster. */
  median: number;
  slow: number;
  /** What the renderer says it drew, so that a renderer that gave up is not called fast. */
  drawn: number;
}

const FRAMES = 60;

function crowd(count: number): THREE.Scene {
  const scene = new THREE.Scene();
  const box = new THREE.BoxGeometry(0.4, 0.4, 0.4);
  const materials = Array.from(
    { length: 24 },
    (_, i) => new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(i / 24, 0.4, 0.5) }),
  );
  for (let i = 0; i < count; i += 1) {
    const mesh = new THREE.Mesh(box, materials[i % materials.length]);
    mesh.position.set((i % 50) - 25, Math.floor(i / 50) - 12, -30);
    scene.add(mesh);
  }
  scene.add(new THREE.DirectionalLight('#fff', 3), new THREE.AmbientLight('#fff', 1));
  return scene;
}

async function time(
  name: Timing['renderer'],
  things: number,
  draw: (scene: THREE.Scene, camera: THREE.Camera) => Promise<unknown> | void,
  drawn: () => number,
): Promise<Timing> {
  const scene = crowd(things);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  const spent: number[] = [];
  let calls = 0;
  for (let i = 0; i < FRAMES + 10; i += 1) {
    scene.children.forEach((child) => (child.rotation.y += 0.01));
    const from = performance.now();
    const done = draw(scene, camera);
    const took = performance.now() - from;
    calls = drawn();
    await done;
    await new Promise(requestAnimationFrame);
    if (i >= 10) spent.push(took);
  }
  spent.sort((a, b) => a - b);
  return {
    renderer: name,
    things,
    median: Number(spent[FRAMES / 2].toFixed(2)),
    slow: Number(spent[Math.floor(FRAMES * 0.95)].toFixed(2)),
    drawn: calls,
  };
}

async function run(): Promise<{ adapter: string | null; timings: Timing[] }> {
  const timings: Timing[] = [];
  const counts = [500, 1500];
  const gl = new THREE.WebGLRenderer();
  gl.setSize(64, 64);
  for (const count of counts)
    timings.push(
      await time(
        'webgl',
        count,
        (scene, camera) => gl.render(scene, camera),
        () => gl.info.render.calls,
      ),
    );
  gl.dispose();
  const { WebGPURenderer } = await import('three/webgpu');
  const gpu = (navigator as { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
  const adapter = await gpu?.requestAdapter();
  for (const forceWebGL of adapter ? [false, true] : [true]) {
    const renderer = new WebGPURenderer({ forceWebGL });
    renderer.setSize(64, 64);
    await renderer.init();
    for (const count of counts)
      timings.push(
        await time(
          forceWebGL ? 'webgpu-on-webgl' : 'webgpu',
          count,
          (scene, camera) => renderer.render(scene, camera),
          () => renderer.info.render.drawCalls,
        ),
      );
    renderer.dispose();
  }
  return { adapter: adapter ? 'found' : null, timings };
}

declare global {
  interface Window {
    renderers?: Awaited<ReturnType<typeof run>> | { error: string };
  }
}
run().then(
  (result) => (window.renderers = result),
  (error: unknown) => (window.renderers = { error: String(error) }),
);
