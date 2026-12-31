import * as THREE from 'three';

/** Tileable surfaces in public/assets/textures, and how many metres one repeat covers. */
const SURFACES = {
  brick: 1.4,
  'brick-tan': 2.01,
  stone: 2.4,
  panel: 3,
  asphalt: 2,
  concrete: 3.2,
  grass: 1.5,
  mulch: 2.2,
  precast: 3.6,
  siding: 1.8,
  metal: 2.7,
  shingle: 2.3,
  /** Pierced white blocks, and brick laid with gaps. */
  screen: 2.6,
  lattice: 1.5,
  ceiling: 1.22,
  vinyl: 1.22,
  oak: 1.6,
  walnut: 1.2,
  carpet: 1.1,
  terrazzo: 2,
  fabric: 0.5,
  leather: 0.8,
  plaster: 3,
  'floor-concrete': 3,
  'bark-oak': 1,
  'bark-pine': 1,
} as const;
export type SurfaceName = keyof typeof SURFACES;
export const SURFACE_NAMES = Object.keys(SURFACES) as SurfaceName[];
export type LeafName = 'leaf-oak' | 'leaf-ash' | 'leaf-pine';
const FLAT: ReadonlySet<string> = new Set(['vinyl']);

/** Loads each picture once. Until it arrives a surface shows its flat average colour. */
export class TextureLibrary {
  private readonly loader = new THREE.TextureLoader();
  private readonly cache = new Map<string, THREE.Texture>();
  private readonly pending: Promise<void>[] = [];

  /** `detail` also loads the relief maps, which only the lit-per-pixel materials use. */
  constructor(
    readonly detail: boolean,
    private readonly anisotropy = 8,
  ) {}

  private load(name: string, colour: boolean, repeat: number): THREE.Texture {
    const found = this.cache.get(name);
    if (found) return found;
    let settled: () => void = () => undefined;
    this.pending.push(new Promise((resolve) => (settled = resolve)));
    const texture = this.loader.load(`/assets/textures/${name}.webp`, settled, undefined, settled);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeat, repeat);
    texture.anisotropy = this.detail ? this.anisotropy : 2;
    if (colour) texture.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(name, texture);
    return texture;
  }

  /** Colour map for geometry whose texture coordinates are in metres. */
  colour(name: SurfaceName): THREE.Texture {
    return this.load(name, true, 1 / SURFACES[name]);
  }

  relief(name: SurfaceName): THREE.Texture | null {
    return this.detail && !FLAT.has(name)
      ? this.load(`${name}_n`, false, 1 / SURFACES[name])
      : null;
  }

  leaf(name: LeafName): THREE.Texture {
    return this.load(name, true, 1);
  }

  /** Photographed clouds: red is cover, green is how brightly they are lit. */
  clouds(): THREE.Texture {
    const texture = this.load('../clouds', false, 1);
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    return texture;
  }

  waves(): THREE.Texture {
    return this.load('water', false, 1);
  }

  metres(name: SurfaceName): number {
    return SURFACES[name];
  }

  /** Resolves once everything asked for so far has loaded or failed. */
  async ready(): Promise<void> {
    await Promise.all(this.pending);
  }

  dispose(): void {
    for (const texture of this.cache.values()) texture.dispose();
    this.cache.clear();
  }
}
