import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { VEHICLES, type CarKind } from '../../../shared/traffic/kinds';
import {
  corners,
  shuttleDoors,
  shuttleSigns,
  type Door,
  type VehicleModel,
  type VehiclePart,
} from './vehicles';

export type CarLevel = 0 | 1;
type PartName =
  | 'paint'
  | 'glass'
  | 'trim'
  | 'white'
  | 'red'
  | 'amber'
  | 'line'
  | 'metal'
  | 'plate'
  | 'cloth'
  | 'lining'
  | 'screen'
  | 'floor'
  | 'pole'
  | 'band'
  | 'lamp';
/** Only seen through clear glass, so cars that stand still go without. */
const INSIDE = new Set<PartName>(['cloth', 'lining', 'screen']);

/** Which lamp or surface each modelled part belongs to, and its own colour. */
const BODY: Record<PartName, readonly [VehiclePart, string]> = {
  paint: ['paint', '#ffffff'],
  glass: ['glass', '#0c1114'],
  trim: ['trim', '#1a1c1f'],
  line: ['trim', '#0d0e10'],
  metal: ['trim', '#8d9297'],
  plate: ['trim', '#e4e2d6'],
  white: ['white', '#b9c3ca'],
  red: ['red', '#a3161a'],
  amber: ['amber', '#e08a1a'],
  cloth: ['trim', '#2f3033'],
  lining: ['trim', '#6f7275'],
  screen: ['trim', '#16324a'],
  floor: ['trim', '#4b4f54'],
  pole: ['trim', '#d3a63a'],
  band: ['trim', '#e3a92c'],
  lamp: ['lamp', '#f6f3ea'],
};
/** The shuttle is light inside, and its seats are blue. */
const SHUTTLE: Partial<Record<PartName, string>> = {
  paint: '#eef0ee',
  cloth: '#2f4a6b',
  lining: '#b4b8ba',
  glass: '#182226',
};
const WHEEL: Partial<Record<PartName, string>> = {
  trim: '#17181a',
  line: '#2b2d30',
  metal: '#a9adb2',
  plate: '#6d7074',
};
const RADIUS: Record<CarKind, number> = { sedan: 0.335, suv: 0.37, pickup: 0.4 };
const TRACK: Record<CarKind, number> = { sedan: 0.8, suv: 0.8, pickup: 0.84 };
/** Where the steering wheel sits in front of the driver. */
const STEERING: Record<CarKind, [number, number, number]> = {
  sedan: [-0.4, 0.9, -0.42],
  suv: [-0.4, 1.08, -0.42],
  pickup: [-0.4, 1.14, -0.42],
};

/** Unpacks a part to plain numbers, all in one colour. */
function unpack(mesh: THREE.Mesh, colour: string): THREE.BufferGeometry {
  const source = mesh.geometry;
  const { count } = source.attributes.position;
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const color = new Float32Array(count * 3);
  const at = new THREE.Vector3();
  const { r, g, b } = new THREE.Color(colour);
  for (let i = 0; i < count; i += 1) {
    at.fromBufferAttribute(source.attributes.position, i)
      .applyMatrix4(mesh.matrixWorld)
      .toArray(position, i * 3);
    at.fromBufferAttribute(source.attributes.normal, i)
      .normalize()
      .toArray(normal, i * 3);
    color.set([r, g, b], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geometry.setIndex([...source.index!.array]);
  return geometry;
}

function joined(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (parts.length === 1) return parts[0];
  const all = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return all;
}

/** The modelled cars: our own designs, see `scripts/assets/cars.py`. */
export class Cars {
  constructor(private readonly parts: ReadonlyMap<string, ReadonlyMap<PartName, THREE.Mesh>>) {}

  private body(
    name: string,
    level: CarLevel,
    inside: boolean,
    colours: Partial<Record<PartName, string>> = {},
  ): VehicleModel['body'] {
    const found = new Map<VehiclePart, THREE.BufferGeometry[]>();
    for (const [part, mesh] of this.parts.get(`car-${name}_LOD${level}`) ?? []) {
      if (!inside && INSIDE.has(part)) continue;
      const [target, colour] = BODY[part];
      const geometry = unpack(mesh, colours[part] ?? colour);
      found.set(target, [...(found.get(target) ?? []), geometry]);
    }
    return new Map([...found].map(([part, list]) => [part, joined(list)]));
  }

  /** Doors on hinges. Only the nearest model has them apart. */
  private doors(
    kind: CarKind,
    inside: boolean,
    colours: Partial<Record<PartName, string>>,
  ): Door[] {
    return ['fl', 'fr', 'rl', 'rr'].flatMap((name): Door[] => {
      const body = this.body(`${kind}-door-${name}`, 0, inside, colours);
      const paint = body.get('paint');
      if (!paint) return [];
      paint.computeBoundingBox();
      const side = name.endsWith('l') ? -1 : 1;
      // The mirror stands further out than the hinge.
      const at: Door['hinge'] = {
        at: [side * (VEHICLES[kind].width / 2 - 0.07), 0, paint.boundingBox!.min.z],
        side,
        back: name.startsWith('r'),
      };
      for (const geometry of body.values()) geometry.translate(-at.at[0], -at.at[1], -at.at[2]);
      return [{ body, hinge: at }];
    });
  }

  /** The campus shuttle, with its rows of seats and the driver's place. */
  shuttle(level: CarLevel = 0): VehicleModel {
    const body = this.body('bus', level, true, SHUTTLE);
    body.set('sign', shuttleSigns());
    return {
      body,
      wheel: this.wheel('bus', level),
      wheels: corners(1.08, 0.48, 2.7),
      radius: 0.48,
      doors: shuttleDoors(),
    };
  }

  private wheel(kind: CarKind | 'bus', level: CarLevel): THREE.BufferGeometry {
    return joined(
      [...(this.parts.get(`car-${kind}-wheel_LOD${level}`) ?? [])].map(([name, mesh]) =>
        unpack(mesh, WHEEL[name] ?? '#17181a'),
      ),
    );
  }

  /** A car to drive. It points to local -Z. */
  model(kind: CarKind, paint: string, level: CarLevel, inside = level === 0): VehicleModel {
    const colours = { paint };
    const body = this.body(kind, level, inside, colours);
    const doors = level === 0 ? this.doors(kind, inside, colours) : [];
    if (!inside) {
      // Nobody gets into a car that is part of the scenery: its doors belong to the body.
      for (const { body: leaf, hinge } of doors.splice(0))
        for (const [part, geometry] of leaf) {
          geometry.translate(...hinge!.at);
          body.set(part, joined([body.get(part)!, geometry]));
        }
    }
    return {
      body,
      wheel: this.wheel(kind, level),
      wheels: corners(TRACK[kind], RADIUS[kind], VEHICLES[kind].wheelbase / 2),
      radius: RADIUS[kind],
      doors,
      ...(inside
        ? {
            steering: {
              geometry: joined(
                [...(this.parts.get('car-steering_LOD0') ?? [])].map(([name, mesh]) =>
                  unpack(mesh, BODY[name][1]),
                ),
              ),
              at: STEERING[kind],
              tilt: 1.05,
            },
          }
        : {}),
    };
  }

  /** A car that stands still, in few pieces, with white paint for others to colour. It points to +Z. */
  parked(
    kind: CarKind,
    level: CarLevel,
  ): Map<'tint' | 'main' | 'glass' | 'shade', THREE.BufferGeometry> {
    const { body, wheel, wheels } = this.model(kind, '#ffffff', level, false);
    const main = [...body].flatMap(([part, geometry]) =>
      part === 'paint' || part === 'glass' ? [] : [geometry],
    );
    for (const { at, mirrored } of wheels) {
      const copy = wheel.clone();
      if (mirrored) copy.rotateY(Math.PI);
      main.push(copy.translate(...at));
    }
    wheel.dispose();
    const parts = new Map([
      ['tint', body.get('paint')!],
      ['main', joined(main)],
      ['glass', body.get('glass')!],
      [
        'shade',
        new THREE.PlaneGeometry(2.5, VEHICLES[kind].length + 0.6)
          .rotateX(-Math.PI / 2)
          .translate(0, 0.03, 0),
      ],
    ] as const);
    for (const geometry of parts.values()) geometry.rotateY(Math.PI);
    return parts;
  }
}

/** Sorts what the file holds by car, detail level, and part. */
export function carsFrom(scene: THREE.Object3D): Cars {
  scene.updateMatrixWorld(true);
  const parts = new Map<string, Map<PartName, THREE.Mesh>>();
  for (const node of scene.children) {
    const found = new Map<PartName, THREE.Mesh>();
    node.traverse((child) => {
      if (child instanceof THREE.Mesh)
        found.set((child.material as THREE.Material).name as PartName, child);
    });
    parts.set(node.name, found);
  }
  return new Cars(parts);
}

export async function loadCars(): Promise<Cars> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  return carsFrom((await loader.loadAsync('/assets/cars.glb')).scene);
}
