import * as THREE from 'three';
import { roomLit } from '../render/indoors';

type Rgb = readonly [number, number, number];
interface Dye {
  to: Rgb;
  /** How bright the photographed cloth or hair is on average. */
  from: number;
}
/** Colours for the parts of one half. Whatever is null stays as it was photographed. */
export interface AvatarPaint {
  /** Multiplies the skin. */
  skin: Rgb;
  /** The same for the neck and chest that come with an outfit, taken from another photograph. */
  neck: Rgb;
  hair: Dye | null;
  eyes: Rgb | null;
  top: Dye | null;
  bottom: Dye | null;
  shoes: Dye | null;
  /** The edge of a hat, as a height and how much it rises per metre to the front. */
  hat: { y: number; z: number; rise: number } | null;
}

const NOISE = `
float avGrain(vec3 p) {
  p = fract(p * vec3(0.1031, 0.103, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float avSoft(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(avGrain(i), avGrain(i + vec3(1, 0, 0)), f.x),
        mix(avGrain(i + vec3(0, 1, 0)), avGrain(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(avGrain(i + vec3(0, 0, 1)), avGrain(i + vec3(1, 0, 1)), f.x),
        mix(avGrain(i + vec3(0, 1, 1)), avGrain(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}`;

/** xyz is the colour, w one over the brightness of the photograph; w of 0 changes nothing. */
const dyeing = (dye: Dye | null): THREE.Vector4 =>
  dye ? new THREE.Vector4(...dye.to, 1 / Math.max(dye.from, 0.004)) : new THREE.Vector4(0, 0, 0, 0);

/**
 * One half of a photographed person. The mask picture says how rough each spot is, how much of it
 * takes dye, and how much is skin; `_zone` on the corners says which dye.
 */
export function avatarMaterial(
  maps: { color: THREE.Texture; mask: THREE.Texture; normal: THREE.Texture | null },
  paint: AvatarPaint,
  { rich, direct, cut }: { rich: boolean; direct: boolean; cut: boolean },
): THREE.Material {
  const shared = {
    map: maps.color,
    alphaTest: cut ? 0.4 : 0,
    alphaToCoverage: cut && rich,
    side: cut ? THREE.DoubleSide : THREE.FrontSide,
    // Where the necks of a head and an outfit overlap, the one of the head shows.
    polygonOffset: cut,
    polygonOffsetFactor: 0,
    polygonOffsetUnits: -60,
  };
  const material = rich
    ? new THREE.MeshStandardMaterial({
        ...shared,
        roughness: 1,
        metalness: 0,
        normalMap: maps.normal,
        normalScale: new THREE.Vector2(1, 1),
      })
    : new THREE.MeshLambertMaterial(shared);
  if (direct && cut)
    // Drawn straight to a page, the share of a pixel that hair covers must not make it see-through.
    Object.assign(material, {
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.ZeroFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneFactor,
    });
  material.shadowSide = THREE.FrontSide;
  const uniforms = {
    uMask: { value: maps.mask },
    uSkin: { value: new THREE.Vector3(...paint.skin) },
    uNeck: { value: new THREE.Vector3(...paint.neck) },
    uEyes: { value: new THREE.Vector4(...(paint.eyes ?? [0, 0, 0]), paint.eyes ? 1 : 0) },
    uHat: {
      value: paint.hat
        ? new THREE.Vector4(paint.hat.y, paint.hat.z, paint.hat.rise, 1)
        : new THREE.Vector4(0, 0, 0, 0),
    },
    uDyes: { value: [paint.hair, paint.top, paint.bottom, paint.shoes].map(dyeing) },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float _zone;\nvarying float vZone;\nvarying vec3 vRest;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvZone = _zone;\nvRest = position;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vZone;
varying vec3 vRest;
uniform sampler2D uMask;
uniform vec3 uSkin;
uniform vec3 uNeck;
uniform vec4 uEyes;
uniform vec4 uHat;
uniform vec4 uDyes[4];
${NOISE}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec4 avMask = texture2D(uMask, vMapUv);
int avZone = int(vZone + 0.5);
bool avStrand = avZone == 2;
// Hair under a hat is pressed flat.
if (avStrand && uHat.w > 0.0 && vRest.y > uHat.x + (vRest.z - uHat.y) * uHat.z) diffuseColor.a = 0.0;
float avSkin = avZone == 6 || avZone == 0 ? 0.0 : avMask.b;
float avHair = avStrand ? 1.0 : avZone == 1 ? avMask.g : 0.0;
{
  diffuseColor.rgb *= mix(vec3(1.0), vMapUv.y > ${cut ? '9.0' : '0.75'} ? uNeck : uSkin, avSkin);
  vec4 avDye = vec4(0.0);
  float avTake = avMask.g;
  if (avZone == 1 || avZone == 2) { avDye = uDyes[0]; avTake = avHair; }
  else if (avZone == 3) avDye = uDyes[1];
  else if (avZone == 4) avDye = uDyes[2];
  else if (avZone == 5) avDye = uDyes[3];
  if (avDye.w > 0.0) {
    float light = dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15)) * avDye.w;
    // Folds and seams keep their shade; very dark cloth would otherwise turn to noise.
    float shade = pow(clamp(light, 0.03, 4.0), avZone < 3 ? 0.85 : 0.75);
    vec3 dyed = avDye.rgb * shade;
    dyed = mix(dyed, vec3(dot(dyed, vec3(0.33))), 0.12 * clamp(shade - 1.0, 0.0, 1.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, dyed, clamp(avTake * 1.1, 0.0, 1.0));
  }
  if (avZone == 6 && uEyes.w > 0.0) {
    float light = dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15));
    diffuseColor.rgb = mix(diffuseColor.rgb, uEyes.rgb * (0.35 + light * 5.0), avMask.g);
  }
}`,
      );
    if (!rich) return;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <alphatest_fragment>',
        cut
          ? `if (avStrand || avZone == 0) {
  float crisp = max(fwidth(diffuseColor.a), 0.001);
  #ifdef ALPHA_TO_COVERAGE
  float edged = clamp((diffuseColor.a - 0.35) / crisp + 0.5, 0.0, 1.0);
  float blur = smoothstep(0.35, 1.1, crisp);
  float speck = avGrain(vec3(gl_FragCoord.xy, floor(vRest.x * 90.0) + floor(vRest.z * 90.0) * 7.0)) - 0.5;
  diffuseColor.a = mix(edged, clamp(diffuseColor.a * 1.45 + speck * 0.4, 0.0, 1.0), blur);
  if (diffuseColor.a < 0.06) discard;
  #else
  if (diffuseColor.a < alphaTest) discard;
  #endif
} else diffuseColor.a = 1.0;`
          : 'diffuseColor.a = 1.0;',
      )
      .replace(
        '#include <roughnessmap_fragment>',
        'float roughnessFactor = clamp(avMask.r + avHair * 0.12, 0.05, 1.0);',
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
if (vViewPosition.z < 3.5 && avSkin > 0.3) {
  // Pores.
  float close = (1.0 - smoothstep(1.0, 3.0, vViewPosition.z)) * avSkin;
  float relief = avSoft(vRest * 1100.0) * 0.00005 * close;
  vec3 px = dFdx(-vViewPosition);
  vec3 py = dFdy(-vViewPosition);
  vec3 r1 = cross(py, normal);
  vec3 r2 = cross(normal, px);
  float det = dot(px, r1);
  vec3 slope = sign(det) * (dFdx(relief) * r1 + dFdy(relief) * r2);
  normal = normalize(max(abs(det), 1e-12) * normal - slope);
}`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
{
  vec3 sun = directionalLights[0].direction;
  float around = dot(normal, sun);
  // Light goes a little way into skin: past the shadow line it comes out again, redder.
  float bleed = smoothstep(-0.4, 0.1, around) * (1.0 - smoothstep(0.1, 0.55, around));
  reflectedLight.directDiffuse += avSkin * bleed * directionalLights[0].color
    * diffuseColor.rgb * vec3(0.085, 0.026, 0.014);
  if (avHair > 0.5) {
    reflectedLight.directSpecular *= 0.25;
    reflectedLight.indirectSpecular *= 0.35;
    // A band of shine across the strands, in the colour of the hair.
    vec3 px = dFdx(-vViewPosition);
    vec3 py = dFdy(-vViewPosition);
    vec3 down = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    vec3 along = normalize(down - normal * dot(down, normal));
    float wild = avSoft(vRest * vec3(500.0, 40.0, 500.0)) - 0.5;
    float a = dot(normalize(along - normal * (0.1 + wild * 0.35)), normalize(sun + normalize(vViewPosition)));
    reflectedLight.directSpecular += directionalLights[0].color * clamp(around * 0.75 + 0.25, 0.0, 1.0)
      * pow(sqrt(max(0.0, 1.0 - a * a)), 36.0) * 0.12 * diffuseColor.rgb;
  }
  reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(avSkin > 0.5 ? 0.3 : 1.5));
}
#endif`,
      )
      .replace(
        '#include <opaque_fragment>',
        `if (any(isnan(outgoingLight)) || any(isinf(outgoingLight))) outgoingLight = diffuseColor.rgb * 0.35;
outgoingLight = min(outgoingLight, vec3(12.0));
#include <opaque_fragment>`,
      );
    if (!direct) roomLit(shader);
  };
  material.customProgramCacheKey = () => `avatar-${rich}-${direct}-${cut}`;
  return material;
}
