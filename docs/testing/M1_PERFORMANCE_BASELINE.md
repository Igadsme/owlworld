# M1 performance baseline

Measurements were taken from the production Vite build in the same workspace. They are bundle measurements, not a claim about hardware FPS.

| Artifact                    |            Before lazy loading |             After lazy loading |
| --------------------------- | -----------------------------: | -----------------------------: |
| Initial JavaScript          | 3,386.19 kB / 1,153.20 kB gzip |      234.03 kB / 73.07 kB gzip |
| Asynchronous gameplay chunk |                 included above | 3,152.03 kB / 1,080.14 kB gzip |
| CSS                         |        not separately recorded |         5.03 kB / 1.83 kB gzip |

The initial bundle is approximately 93% smaller by uncompressed JavaScript bytes because Three.js/R3F/Rapier are loaded only after entering the campus. The gameplay chunk remains large and Vite reports the expected chunk-size warning; splitting it further would require a larger architectural change and was not made at the expense of stable gameplay.

Implemented optimizations include lazy gameplay loading, shared procedural materials/geometry per world component, quality-controlled DPR and shadows, reduced per-frame allocations in the controller, and session-keyed cleanup on restart/menu return.

## Resource and rendering notes

The automated suite ran Chromium with ANGLE SwiftShader. WebGL2 reported `WebGL 2.0 (OpenGL ES 3.0 Chromium)` and renderer `ANGLE ... SwiftShader Device (Subzero)`. No representative hardware FPS or GPU memory benchmark was available. The shared desktop Chromium GPU path painted black; this is recorded as an environment limitation rather than a successful hardware-acceleration result.
