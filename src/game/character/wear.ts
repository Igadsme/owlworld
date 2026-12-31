import * as THREE from 'three';
import { GeoBuilder } from '../render/geo';
import { roomLit } from '../render/indoors';
import { dressUp, type Figure } from './accessories';

/** How many shapes of everything there are, from close by to far off. */
export const LODS = 3;

/** One shape per distance for everything somebody carries or wears on top of their outfit. */
export function buildWear(figure: Figure): THREE.BufferGeometry[] | null {
  const lods = Array.from({ length: LODS }, (_, level) => {
    const g = new GeoBuilder();
    const runs = dressUp(g, figure, level);
    if (g.empty) return null;
    const geometry = g.build();
    // How rough it is, and whether it is woven.
    const surface = new Float32Array(g.vertices * 2);
    let run = 0;
    for (let i = 0; i < g.vertices; i += 1) {
      while (run < runs.length - 1 && i >= runs[run].until) run += 1;
      surface.set([runs[run].rough, runs[run].tile === 'weave' ? 1 : 0], i * 2);
    }
    return geometry.setAttribute('surface', new THREE.BufferAttribute(surface, 2));
  });
  const [near, middle, far] = lods;
  if (!near) return null;
  return [near, middle ?? near, far ?? middle ?? near];
}

/** Cloth, plastic, and metal with a weave drawn by the graphics card. */
export function wearMaterial(rich: boolean, direct = false): THREE.Material {
  const shared = { vertexColors: true, side: THREE.DoubleSide };
  const material = rich
    ? new THREE.MeshStandardMaterial({ ...shared, roughness: 1, metalness: 0 })
    : new THREE.MeshLambertMaterial(shared);
  material.shadowSide = THREE.FrontSide;
  if (!rich) return material;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec2 surface;\nvarying vec2 vSurface;\nvarying vec2 vWeave;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvSurface = surface;\nvWeave = uv;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vSurface;\nvarying vec2 vWeave;',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float wearNear = vSurface.y * (1.0 - smoothstep(1.0, 4.0, vViewPosition.z));
vec2 wearThread = sin(vWeave * vec2(210.0, 260.0));
diffuseColor.rgb *= 1.0 - 0.16 * wearNear * (0.5 - 0.5 * wearThread.x * wearThread.y);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        'float roughnessFactor = clamp(vSurface.x, 0.05, 1.0);',
      );
    if (!direct) roomLit(shader);
  };
  material.customProgramCacheKey = () => `wear-${rich}-${direct}`;
  return material;
}
