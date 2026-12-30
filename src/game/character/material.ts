import * as THREE from 'three';
import { TINT_SCALE } from './build';
import { loadPeople, type PeopleLibrary } from './library';

/** What it takes to draw anyone: the shared shapes and the shared material. */
export interface PeopleKit {
  library: PeopleLibrary;
  material: THREE.Material;
  dispose: () => void;
}

/**
 * One material draws whole people: skin, hair, eyes and cloth share an atlas, and a vertex
 * attribute says how rough each spot is and where hair grows straight out of the skin.
 */
export function personMaterial(atlas: THREE.Texture, rich: boolean): THREE.Material {
  const shared = {
    map: atlas,
    vertexColors: true,
    color: new THREE.Color(TINT_SCALE, TINT_SCALE, TINT_SCALE),
    alphaTest: 0.42,
    side: THREE.DoubleSide,
  };
  const material = rich
    ? new THREE.MeshStandardMaterial({ ...shared, roughness: 1, metalness: 0 })
    : new THREE.MeshLambertMaterial(shared);
  // Without this, double-sided shadow casting darkens the body's own lit side.
  material.shadowSide = THREE.FrontSide;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 surface;\nvarying vec4 vSurface;\nvarying vec3 vRest;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvSurface = surface;\nvRest = position;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec4 vSurface;
varying vec3 vRest;
float grain(vec3 p) {
  p = fract(p * vec3(0.1031, 0.103, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  float near = 1.0 - smoothstep(1.5, 5.0, vViewPosition.z);
  float hairs = grain(floor(vRest * vec3(900.0, 420.0, 900.0)));
  diffuseColor.rgb *= 1.0 + vSurface.y * near * (hairs - 0.5) * 0.55;
  if (vSurface.w > 0.01) {
    vec3 cell = vRest * 230.0;
    vec3 spot = fract(cell) - 0.5;
    float pick = grain(floor(cell) + 7.0);
    float dot_ = (1.0 - smoothstep(0.12, 0.34, length(spot))) * step(0.72, pick);
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.66, 0.52, 0.45), dot_ * vSurface.w * near);
  }
}`,
      );
    if (!rich) return;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = clamp(vSurface.x, 0.05, 1.0);`,
      )
      // Light bleeds a little past the shadow line on skin, and reddens on the way.
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
{
  float around = dot(normal, directionalLights[0].direction);
  float bleed = smoothstep(-0.35, 0.1, around) * (1.0 - smoothstep(0.1, 0.5, around));
  reflectedLight.directDiffuse += vSurface.z * step(0.9, vSurface.z) * bleed * directionalLights[0].color
    * diffuseColor.rgb * vec3(0.075, 0.022, 0.012);
}
#endif`,
      );
  };
  material.customProgramCacheKey = () => `person-${rich}`;
  return material;
}

/** Loads the picture atlas. `limit` halves it for graphics cards with little memory. */
export function loadAtlas(limit = 4096): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    new THREE.TextureLoader().load(
      '/assets/people.webp',
      (texture) => {
        const image = texture.image as HTMLImageElement | undefined;
        if (image && image.width > limit && typeof document !== 'undefined') {
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = limit;
          canvas.getContext('2d')?.drawImage(image, 0, 0, limit, limit);
          texture.image = canvas;
        }
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.flipY = false;
        texture.anisotropy = 4;
        texture.needsUpdate = true;
        resolve(texture);
      },
      undefined,
      reject,
    );
  });
}

/** Everything needed to draw people in one renderer. */
export async function openPeople(options: { rich: boolean; atlas?: number }): Promise<PeopleKit> {
  const [library, atlas] = await Promise.all([loadPeople(), loadAtlas(options.atlas)]);
  const material = personMaterial(atlas, options.rich);
  return {
    library,
    material,
    dispose: () => {
      atlas.dispose();
      material.dispose();
    },
  };
}
