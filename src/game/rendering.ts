import type { GraphicsQuality } from '../../shared/core/settings';

/** The renderer needs WebGL 2; every current desktop browser has it unless it is switched off. */
export function isWebGLSupported(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    return Boolean(document.createElement('canvas').getContext('webgl2'));
  } catch {
    return false;
  }
}

const PROBE_SIZE = 768;
const PROBE_VERTEX = `#version 300 es
void main() {
  vec2 corner = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(corner, 0.0, 1.0);
}`;
const PROBE_FRAGMENT = `#version 300 es
precision highp float;
out vec4 color;
void main() {
  vec2 p = gl_FragCoord.xy * 0.01;
  for (int i = 0; i < 48; i++) p = vec2(sin(p.y + float(i)), cos(p.x * 1.3)) + p.yx * 0.5;
  color = vec4(p, 0.0, 1.0);
}`;

/** Milliseconds this computer needs for a fixed amount of shading, or null when it cannot say. */
export function timeShading(): number | null {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = PROBE_SIZE;
    const gl = canvas.getContext('webgl2', { powerPreference: 'high-performance' });
    if (!gl) return null;
    const program = gl.createProgram();
    for (const [kind, source] of [
      [gl.VERTEX_SHADER, PROBE_VERTEX],
      [gl.FRAGMENT_SHADER, PROBE_FRAGMENT],
    ] as const) {
      const shader = gl.createShader(kind);
      if (!shader) return null;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    const pixel = new Uint8Array(4);
    let spent = Infinity;
    // The first pass also pays for compiling, so the quickest one counts. Reading a pixel back
    // makes the browser finish the work.
    for (let pass = 0; pass < 4; pass += 1) {
      const from = performance.now();
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      spent = Math.min(spent, performance.now() - from);
      // No need to keep a slow machine busy once it is known to be one.
      if (pass > 0 && spent > 100) break;
    }
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return spent;
  } catch {
    return null;
  }
}

/** The graphics quality to begin with on a computer nobody has chosen one for. */
export function startingQuality(shading: number | null): GraphicsQuality {
  if (shading === null) return 'high';
  // A processor drawing on its own was measured at 47 ms. The lower step is an estimate.
  if (shading > 18) return 'low';
  return shading > 6 ? 'medium' : 'high';
}
