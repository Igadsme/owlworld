import * as THREE from 'three';

/**
 * Light inside a building. One small map for each floor holds how much of the lamps and the windows
 * reaches every spot, and how deep in a corner it lies. All indoor materials look themselves up in
 * it, so walls, furniture, and people share the same pools of light.
 */
export const roomUniforms = {
  /** Red: lamps. Green: daylight. Blue: open space. Alpha: ceiling height over eight metres. */
  uRoomMap: { value: null as THREE.Texture | null },
  /** Smallest x and z of the map, then one over its size. */
  uRoomRect: { value: new THREE.Vector4(0, 0, 1, 1) },
  /** Height of the floor, height of a storey, and 1 when indoors. */
  uRoom: { value: new THREE.Vector3(0, 4, 0) },
  /** Colour of the seats in this building. */
  uSeats: { value: new THREE.Color('#2b4468') },
  /** Colour and strength of what comes through the windows. */
  uDaylight: { value: new THREE.Color(0, 0, 0) },
};

const LOOKUP = `
  if (uRoom.z > 0.5) {
    mat3 toWorld = transpose(mat3(viewMatrix));
    vec3 roomAt = cameraPosition - toWorld * vViewPosition;
    vec3 roomFacing = toWorld * normal;
    float over = roomAt.y - uRoom.x;
    if (over > -0.3 && over < uRoom.y) {
      vec4 lit = texture2D(uRoomMap, (roomAt.xz + roomFacing.xz * 0.42 - uRoomRect.xy) * uRoomRect.zw);
      float top = lit.a * 8.0;
      float upright = 1.0 - smoothstep(0.35, 0.75, abs(roomFacing.y));
      // Pools of light are plainest close to the lamps and blur towards the floor.
      float pool = lit.r * 2.0;
      pool = mix(mix(1.0, pool, 0.75), pool * pool, upright * smoothstep(top * 0.3, top * 0.95, over) * 0.8);
      float corner = mix(0.6, 1.0, lit.b);
      float edge = 1.0 - upright * (0.34 * exp(-max(over, 0.0) * 5.0) + 0.3 * exp(-max(top - over, 0.0) * 4.5));
      float shade = corner * edge;
      reflectedLight.directDiffuse *= pool * mix(1.0, shade, 0.7);
      reflectedLight.indirectDiffuse *= mix(1.0, pool, 0.7) * shade;
      // One light stands for all the lamps, and one picture for all the rooms. Their glint on a
      // polished floor would be a white sun that no lamp explains.
      reflectedLight.directSpecular *= 0.12;
      // Daylight falls in low and slants down, so the ceiling only gets what the floor throws back.
      float seen = lit.g * 2.0 * mix(1.0, 0.45, smoothstep(0.3, 0.9, -roomFacing.y));
      reflectedLight.indirectDiffuse += material.diffuseColor * uDaylight * seen * shade;
      reflectedLight.indirectSpecular = min(reflectedLight.indirectSpecular * mix(0.55, 1.0, lit.b), vec3(0.16));
    }
  }`;

/** Furniture reads the room too, and its blue plastic takes the colour of the building. */
export function furnish(material: THREE.MeshStandardMaterial): void {
  material.onBeforeCompile = (shader) => {
    roomLit(shader);
    shader.uniforms.uSeats = roomUniforms.uSeats;
    shader.fragmentShader = `uniform vec3 uSeats;\n${shader.fragmentShader}`.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      float blue = smoothstep(1.5, 2.6, diffuseColor.b / max(diffuseColor.r, 0.004));
      diffuseColor.rgb = mix(diffuseColor.rgb, uSeats * (diffuseColor.b / 0.16), blue);`,
    );
  };
  material.customProgramCacheKey = () => 'furniture';
}

/** Lets a standard material read the light of the room it stands in. */
export function roomLit(shader: THREE.WebGLProgramParametersWithUniforms): void {
  Object.assign(shader.uniforms, roomUniforms);
  shader.fragmentShader =
    `uniform sampler2D uRoomMap;\nuniform vec4 uRoomRect;\nuniform vec3 uRoom;\nuniform vec3 uDaylight;\n${shader.fragmentShader}`.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>\n${LOOKUP}`,
    );
}
