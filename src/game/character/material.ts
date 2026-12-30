import * as THREE from 'three';
import { loadPicture } from '../render/pictures';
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
}
float soft(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(grain(i), grain(i + vec3(1, 0, 0)), f.x),
        mix(grain(i + vec3(0, 1, 0)), grain(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(grain(i + vec3(0, 0, 1)), grain(i + vec3(1, 0, 1)), f.x),
        mix(grain(i + vec3(0, 1, 1)), grain(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
bool isHair() { return vSurface.z > 0.4 && vSurface.z < 0.6; }
bool isSkin() { return vSurface.z > 0.9; }
bool isCloth() { return vSurface.z < 0.1 && vSurface.x > 0.5; }
// Tight coils break up in every direction; other hair runs in strands down the head.
vec3 strand() {
  return vSurface.x > 0.8 ? vRest * 230.0 : vRest * vec3(620.0, 26.0, 620.0);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  float near = 1.0 - smoothstep(1.5, 5.0, vViewPosition.z);
  float hairs = grain(floor(vRest * vec3(900.0, 420.0, 900.0)));
  diffuseColor.rgb *= 1.0 + vSurface.y * near * (hairs - 0.5) * 0.55;
  if (isHair()) {
    float lock = soft(strand());
    // The hairline thins out strand by strand instead of ending in a clean edge.
    if (vSurface.w > 0.02 && lock < vSurface.w * 0.95 - 0.12) discard;
    diffuseColor.rgb *= mix(1.0, 0.55 + lock * 0.9, near);
    diffuseColor.rgb *= 0.86 + 0.28 * soft(vRest * vec3(90.0, 9.0, 90.0));
  } else if (isSkin()) {
    float blotch = soft(vRest * 38.0) - 0.5;
    diffuseColor.rgb *= vec3(1.0) + vec3(0.05, -0.05, -0.07) * blotch;
  } else if (isCloth()) {
    float fade = soft(vRest * vec3(14.0, 7.0, 14.0));
    diffuseColor.rgb *= 0.91 + fade * 0.18;
  }
  if (isSkin() && vSurface.w > 0.01) {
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
      // Pores, weave, wrinkles, and strands: relief worked out from the figure at rest.
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
if (vViewPosition.z < 9.0) {
  float close = 1.0 - smoothstep(1.2, 3.5, vViewPosition.z);
  float middle = 1.0 - smoothstep(4.0, 9.0, vViewPosition.z);
  float relief = 0.0;
  if (isHair()) relief = soft(strand()) * (vSurface.x > 0.8 ? 0.0021 : 0.0006) * middle;
  else if (isSkin()) relief = soft(vRest * 900.0) * 0.00007 * close;
  else if (isCloth()) {
    vec3 drape = vRest * vec3(17.0, 9.0, 17.0);
    drape.y += soft(vRest * 11.0) * 2.4;
    relief = abs(soft(drape) - 0.5) * 0.011 * middle
      + (soft(vRest * vec3(1300.0, 700.0, 1300.0)) - 0.5) * 0.00022 * close;
  }
  vec3 px = dFdx(-vViewPosition);
  vec3 py = dFdy(-vViewPosition);
  vec3 r1 = cross(py, normal);
  vec3 r2 = cross(normal, px);
  float det = dot(px, r1);
  vec3 slope = sign(det) * (dFdx(relief) * r1 + dFdy(relief) * r2);
  normal = normalize(max(abs(det), 1e-12) * normal - slope);
}`,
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
  if (isHair() && vSurface.x < 0.8) {
    // Two bands of shine across the strands, the second in the colour of the hair.
    vec3 along = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    vec3 fibre = normalize(along - normal * dot(along, normal) + normal * (soft(strand()) - 0.5) * 0.35);
    vec3 half_ = normalize(directionalLights[0].direction + normalize(vViewPosition));
    float across = sqrt(max(0.0, 1.0 - pow(dot(fibre, half_), 2.0)));
    float lit = clamp(around * 0.7 + 0.3, 0.0, 1.0);
    reflectedLight.directSpecular *= 0.25;
    reflectedLight.directSpecular += directionalLights[0].color * lit
      * (pow(across, 140.0) * 0.012 + pow(across, 34.0) * 0.055 * diffuseColor.rgb);
  }
  // Wet corners of the eyes and lips glint, but never outshine the sky.
  reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(isSkin() ? 0.35 : 1.2));
}
#endif`,
      )
      // Slivers of triangle at the lips and eyelids can have no usable normal.
      .replace(
        '#include <opaque_fragment>',
        `vec3 usual = diffuseColor.rgb * 0.35;
if (any(isnan(outgoingLight)) || any(isinf(outgoingLight))) outgoingLight = usual;
outgoingLight = min(outgoingLight, vec3(12.0));
#include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => `person-${rich}`;
  return material;
}

/** Loads the picture atlas. `limit` halves it for graphics cards with little memory. */
export async function loadAtlas(limit = 4096): Promise<THREE.Texture> {
  const texture = await loadPicture('/assets/people.webp');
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
  return texture;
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
