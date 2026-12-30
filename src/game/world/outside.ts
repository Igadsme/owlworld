import * as THREE from 'three';
import type { Building } from '../../../shared/world/types';

/**
 * What the windows of a building look out on. The campus is photographed once in every direction
 * from where the player stands, and each pane shows the part that lies behind it.
 */
export class OutsideView {
  readonly material: THREE.ShaderMaterial;
  private readonly target: THREE.WebGLCubeRenderTarget | null;
  private readonly camera: THREE.CubeCamera | null;

  constructor(size: number) {
    this.target = size
      ? new THREE.WebGLCubeRenderTarget(size, {
          type: THREE.HalfFloatType,
          generateMipmaps: true,
          minFilter: THREE.LinearMipmapLinearFilter,
        })
      : null;
    this.camera = this.target ? new THREE.CubeCamera(0.5, 1800, this.target) : null;
    this.material = new THREE.ShaderMaterial({
      defines: this.target ? { PANORAMA: '' } : {},
      uniforms: {
        uView: { value: this.target?.texture ?? null },
        uTurn: { value: new THREE.Vector2(0, 1) },
        uSky: { value: new THREE.Color('#c9d9e4') },
        uLand: { value: new THREE.Color('#6f7a5c') },
      },
      vertexShader: `
        varying vec3 vWorld;
        void main() {
          vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
        }`,
      fragmentShader: `
        uniform samplerCube uView; uniform vec2 uTurn; uniform vec3 uSky; uniform vec3 uLand;
        varying vec3 vWorld;
        void main() {
          vec3 d = normalize(vWorld - cameraPosition);
          #ifdef PANORAMA
            vec3 w = vec3(d.x * uTurn.y + d.z * uTurn.x, d.y, -d.x * uTurn.x + d.z * uTurn.y);
            vec3 colour = textureCube(uView, w).rgb;
          #else
            vec3 colour = mix(uLand, uSky, smoothstep(-0.08, 0.04, d.y));
          #endif
          gl_FragColor = vec4(colour * 0.94 + 0.012, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
  }

  get panoramic(): boolean {
    return this.target !== null;
  }

  /** Photographs `scene` from `eye`. The caller shows only what should be in the picture. */
  capture(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    eye: THREE.Vector3,
    building: Building,
  ): void {
    if (!this.camera) return;
    (this.material.uniforms.uTurn.value as THREE.Vector2).set(building.door.nx, building.door.nz);
    this.camera.position.copy(eye);
    this.camera.update(renderer, scene);
  }

  /** Without a panorama the panes show plain sky over plain ground. */
  tint(sky: THREE.Color, land: THREE.Color): void {
    (this.material.uniforms.uSky.value as THREE.Color).copy(sky);
    (this.material.uniforms.uLand.value as THREE.Color).copy(land);
  }

  dispose(): void {
    this.target?.dispose();
    this.material.dispose();
  }
}

/** A point inside a building, given in campus coordinates. */
export function fromInterior(
  { door, base }: Building,
  [x, y, z]: readonly [number, number, number],
): THREE.Vector3 {
  return new THREE.Vector3(
    door.x + x * door.nz + z * door.nx,
    base + y,
    door.z - x * door.nx + z * door.nz,
  );
}
