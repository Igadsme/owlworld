# 5. Stay on WebGL 2

**Status:** accepted, 31 December 2026

The 5.0 brief asks for WebGPU with WebGL 2 as a fallback, and also not to change engines for novelty but to measure first.

three.js 0.171 offers WebGPU through a second renderer, `WebGPURenderer`, which has a WebGL 2 backend of its own for browsers without WebGPU. It does not run materials patched through `onBeforeCompile` or our post-processing passes: all of them would have to be rewritten in its node language.

`npm run renderers` draws the same scene of separate objects with each renderer and times the script work for one frame.

| Renderer                          | 500 objects | 1,500 objects |
| --------------------------------- | ----------- | ------------- |
| `WebGLRenderer`, used now         | 0.8 ms      | 2.0 ms        |
| `WebGPURenderer`, WebGL 2 backend | 3.8 ms      | 11.6 ms       |
| `WebGPURenderer`, WebGPU backend  | not known   | not known     |

Medians of 60 frames in Chromium on the development machine. Its software WebGPU driver loses the device before it draws, so the last row is UNVERIFIED. The same command measures it on a real computer.

## Decision

Keep `WebGLRenderer`. Everybody on the fallback would pay four to six times the script time for every frame, and everything 5.0 needs, reflections, temporal smoothing, compressed pictures, works on WebGL 2.

## Consequences

- One set of shaders, and the same picture in every browser.
- No compute shaders. Crowds and particles stay within what vertex shaders and instancing can do.
- Look again when `WebGPURenderer` is as fast as `WebGLRenderer` on its fallback, or when a measurement on a real graphics card shows that draw calls are what limits the frame rate.
