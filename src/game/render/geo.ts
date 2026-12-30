import * as THREE from 'three';

export interface PartOptions {
  x?: number;
  y?: number;
  z?: number;
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
  /** Multiplies colour at the lowest vertices of the part: cheap contact shading. */
  shade?: number;
  /** Seeded per-part colour variation, 0..1. */
  jitter?: number;
}

export interface SkinnedPart {
  /** Bone index, or a function blending two bones for a vertex given in part space. */
  bone: number | ((x: number, y: number, z: number) => [number, number, number]);
}

const color = new THREE.Color();
const matrix = new THREE.Matrix4();
const euler = new THREE.Euler();
const quaternion = new THREE.Quaternion();
const vector = new THREE.Vector3();
const normalMatrix = new THREE.Matrix3();

/** Shared unit primitives, so building hundreds of parts does not allocate hundreds of geometries. */
const primitives = new Map<string, THREE.BufferGeometry>();
function primitive(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let geometry = primitives.get(key);
  if (!geometry) {
    geometry = make();
    primitives.set(key, geometry);
  }
  return geometry;
}

/**
 * Collects simple shapes into a single vertex-coloured geometry. One mesh per building, prop, room,
 * or character keeps draw calls low without any texture downloads.
 */
export class GeoBuilder {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];
  private readonly uv: number[] = [];
  private readonly index: number[] = [];
  private readonly skinIndex: number[] = [];
  private readonly skinWeight: number[] = [];
  private readonly stack: THREE.Matrix4[] = [new THREE.Matrix4()];
  private skin: SkinnedPart['bone'] | null = null;
  private hidden: THREE.Vector3 | null = null;

  get empty(): boolean {
    return this.index.length === 0;
  }

  get vertices(): number {
    return this.position.length / 3;
  }

  get triangles(): number {
    return this.index.length / 3;
  }

  /** Runs `draw` with everything inside moved and turned. */
  at(x: number, y: number, z: number, ry: number, draw: () => void): this {
    const parent = this.stack[this.stack.length - 1];
    this.stack.push(
      parent.clone().multiply(new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z)),
    );
    draw();
    this.stack.pop();
    return this;
  }

  /** Like `at`, but leaves out every face pointing to local -Z, so a wall can be seen through from behind. */
  oneSided(x: number, y: number, z: number, ry: number, draw: () => void): this {
    this.hidden = new THREE.Vector3(-Math.sin(ry), 0, -Math.cos(ry));
    this.at(x, y, z, ry, draw);
    this.hidden = null;
    return this;
  }

  /** Following parts are bound to a bone. */
  bind(bone: SkinnedPart['bone']): this {
    this.skin = bone;
    return this;
  }

  add(
    geometry: THREE.BufferGeometry,
    tint: string | THREE.Color,
    options: PartOptions = {},
    scale: [number, number, number] = [1, 1, 1],
    boxUv = false,
  ): this {
    const { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = options;
    matrix.compose(
      vector.set(x, y, z),
      quaternion.setFromEuler(euler.set(rx, ry, rz, 'YXZ')),
      new THREE.Vector3(scale[0] * sx, scale[1] * sy, scale[2] * sz),
    );
    matrix.premultiply(this.stack[this.stack.length - 1]);
    normalMatrix.getNormalMatrix(matrix);
    color.set(tint);
    if (options.jitter) {
      const n = Math.sin((x * 12.9898 + y * 78.233 + z * 37.719) * 43.758) * 0.5;
      color.multiplyScalar(1 + n * options.jitter);
    }
    const source = geometry.attributes.position as THREE.BufferAttribute;
    const normals = geometry.attributes.normal as THREE.BufferAttribute;
    const uvs = geometry.attributes.uv as THREE.BufferAttribute | undefined;
    const base = this.position.length / 3;
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    const low = box?.min.y ?? 0;
    const span = Math.max(1e-6, (box?.max.y ?? 1) - low);
    const shade = options.shade ?? 1;
    for (let i = 0; i < source.count; i += 1) {
      const px = source.getX(i);
      const py = source.getY(i);
      const pz = source.getZ(i);
      if (this.skin !== null) {
        const [a, b, w] =
          typeof this.skin === 'number'
            ? [this.skin, 0, 0]
            : this.skin(px * scale[0] * sx + x, py * scale[1] * sy + y, pz * scale[2] * sz + z);
        this.skinIndex.push(a, b, 0, 0);
        this.skinWeight.push(1 - w, w, 0, 0);
      }
      vector.set(px, py, pz).applyMatrix4(matrix);
      this.position.push(vector.x, vector.y, vector.z);
      const nx = normals.getX(i);
      const ny = normals.getY(i);
      const nz = normals.getZ(i);
      vector.set(nx, ny, nz).applyMatrix3(normalMatrix).normalize();
      this.normal.push(vector.x, vector.y, vector.z);
      const k = shade + (1 - shade) * ((py - low) / span);
      this.color.push(color.r * k, color.g * k, color.b * k);
      if (boxUv) {
        // Texture space in metres, so bricks are the same size on every wall.
        const ux = Math.abs(nx) > 0.5 ? pz * scale[2] * sz : px * scale[0] * sx;
        const uy = Math.abs(ny) > 0.5 ? pz * scale[2] * sz : py * scale[1] * sy;
        this.uv.push(ux, uy);
      } else this.uv.push(uvs ? uvs.getX(i) : 0, uvs ? uvs.getY(i) : 0);
    }
    const indices = geometry.index;
    const mirrored = matrix.determinant() < 0;
    const count = indices ? indices.count : source.count;
    for (let i = 0; i < count; i += 3) {
      const a = base + (indices ? indices.getX(i) : i);
      const b = base + (indices ? indices.getX(i + 1) : i + 1);
      const c = base + (indices ? indices.getX(i + 2) : i + 2);
      if (this.hidden && vector.fromArray(this.normal, a * 3).dot(this.hidden) > 0.5) continue;
      if (mirrored) this.index.push(a, c, b);
      else this.index.push(a, b, c);
    }
    return this;
  }

  /** Box whose origin is the centre of its bottom face. */
  box(
    w: number,
    h: number,
    d: number,
    tint: string | THREE.Color,
    options: PartOptions = {},
  ): this {
    const geometry = primitive('box', () => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
    return this.add(geometry, tint, options, [w, h, d], true);
  }

  /** Box with bevelled vertical and horizontal edges, for things seen up close. */
  soft(
    w: number,
    h: number,
    d: number,
    tint: string | THREE.Color,
    options: PartOptions = {},
    radius = 0.04,
  ): this {
    const r = Math.min(radius, w / 2.01, h / 2.01, d / 2.01);
    const key = `soft:${w.toFixed(3)}:${h.toFixed(3)}:${d.toFixed(3)}:${r.toFixed(3)}`;
    return this.add(
      primitive(key, () => bevelBox(w, h, d, r)),
      tint,
      options,
    );
  }

  cylinder(
    top: number,
    bottom: number,
    h: number,
    tint: string | THREE.Color,
    options: PartOptions = {},
    segments = 12,
  ): this {
    const key = `cyl:${(top / Math.max(bottom, 1e-4)).toFixed(3)}:${segments}:${bottom === 0}`;
    const geometry = primitive(key, () =>
      bottom === 0
        ? new THREE.CylinderGeometry(1, 0, 1, segments).translate(0, 0.5, 0)
        : new THREE.CylinderGeometry(top / bottom, 1, 1, segments).translate(0, 0.5, 0),
    );
    const radius = bottom === 0 ? top : bottom;
    return this.add(geometry, tint, options, [radius, h, radius]);
  }

  sphere(
    radius: number,
    tint: string | THREE.Color,
    options: PartOptions = {},
    segments = 12,
  ): this {
    const rows = Math.max(4, Math.round(segments * 0.7));
    const geometry = primitive(
      `sphere:${segments}`,
      () => new THREE.SphereGeometry(1, segments, rows),
    );
    return this.add(geometry, tint, options, [radius, radius, radius]);
  }

  /** Top half of a sphere with a closed base. */
  dome(radius: number, tint: string | THREE.Color, options: PartOptions = {}, segments = 14): this {
    const geometry = primitive(
      `dome:${segments}`,
      () =>
        new THREE.SphereGeometry(
          1,
          segments,
          Math.max(4, Math.round(segments / 2)),
          0,
          Math.PI * 2,
          0,
          Math.PI / 2,
        ),
    );
    return this.add(geometry, tint, options, [radius, radius, radius]);
  }

  capsule(
    radius: number,
    length: number,
    tint: string | THREE.Color,
    options: PartOptions = {},
    segments = 10,
  ): this {
    const key = `cap:${radius.toFixed(3)}:${length.toFixed(3)}:${segments}`;
    return this.add(
      primitive(key, () => new THREE.CapsuleGeometry(radius, length, 4, segments)),
      tint,
      options,
    );
  }

  torus(
    radius: number,
    tube: number,
    tint: string | THREE.Color,
    options: PartOptions = {},
    arc = Math.PI * 2,
    segments = 16,
  ): this {
    const key = `torus:${radius.toFixed(3)}:${tube.toFixed(3)}:${arc.toFixed(2)}:${segments}`;
    return this.add(
      primitive(key, () => new THREE.TorusGeometry(radius, tube, 6, segments, arc)),
      tint,
      options,
    );
  }

  /**
   * Smooth tube through elliptical rings, bottom to top or top to bottom: limbs, torsos, skirts,
   * and hair. Each ring is [y, radiusX, radiusZ, offsetZ?, offsetX?].
   */
  loft(
    rings: readonly (readonly number[])[],
    tint: string | THREE.Color,
    options: PartOptions = {},
    segments = 12,
    capped = true,
  ): this {
    return this.add(loftGeometry(rings, segments, capped), tint, options);
  }

  /** Gabled prism running along X, base centred at the origin. */
  gable(
    w: number,
    h: number,
    d: number,
    tint: string | THREE.Color,
    options: PartOptions = {},
  ): this {
    const geometry = primitive('gable', () => {
      const shape = new THREE.Shape([
        new THREE.Vector2(-0.5, 0),
        new THREE.Vector2(0.5, 0),
        new THREE.Vector2(0, 1),
      ]);
      return new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false })
        .translate(0, 0, -0.5)
        .rotateY(Math.PI / 2);
    });
    return this.add(geometry, tint, options, [w, h, d], true);
  }

  /** Four-sided hip roof. */
  hip(
    w: number,
    h: number,
    d: number,
    tint: string | THREE.Color,
    options: PartOptions = {},
  ): this {
    const inset = Math.min(w, d) / 2;
    const rw = Math.max(0.01, w / 2 - inset);
    const rd = Math.max(0.01, d / 2 - inset);
    const key = `hip:${w}:${h}:${d}`;
    const geometry = primitive(key, () => {
      const a = [-w / 2, 0, -d / 2];
      const b = [w / 2, 0, -d / 2];
      const c = [w / 2, 0, d / 2];
      const e = [-w / 2, 0, d / 2];
      const ridge =
        w >= d
          ? [
              [-rw, h, 0],
              [rw, h, 0],
            ]
          : [
              [0, h, -rd],
              [0, h, rd],
            ];
      const [p, q] = ridge;
      const faces =
        w >= d
          ? [
              [e, c, q],
              [e, q, p],
              [b, a, p],
              [b, p, q],
              [c, b, q],
              [a, e, p],
            ]
          : [
              [c, b, p],
              [c, p, q],
              [a, e, q],
              [a, q, p],
              [e, c, q],
              [b, a, p],
            ];
      const tris = faces.flat();
      const result = new THREE.BufferGeometry();
      result.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
      result.setAttribute(
        'uv',
        new THREE.Float32BufferAttribute(
          tris.flatMap(([x, y, z]) => [x + z, y * 1.4]),
          2,
        ),
      );
      result.computeVertexNormals();
      return result;
    });
    return this.add(geometry, tint, options);
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.skinIndex.length > 0) {
      geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.skinIndex, 4));
      geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.skinWeight, 4));
    }
    geometry.setIndex(this.index);
    geometry.computeBoundingSphere();
    return geometry;
  }
}

/** Rounded box built from a subdivided cube pushed onto a rounded shell; origin at base centre. */
function bevelBox(w: number, h: number, d: number, r: number): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(1, 1, 1, 3, 3, 3);
  const position = geometry.attributes.position as THREE.BufferAttribute;
  const normal = geometry.attributes.normal as THREE.BufferAttribute;
  const half = [w / 2, h / 2, d / 2];
  const p = [0, 0, 0];
  for (let i = 0; i < position.count; i += 1) {
    p[0] = position.getX(i);
    p[1] = position.getY(i);
    p[2] = position.getZ(i);
    // The outer thirds of the grid become the bevel; the middle stays flat.
    const inner = p.map((value, axis) => {
      return Math.sign(value) * (half[axis] - r);
    });
    const outward = p.map((value) => (Math.abs(value) > 0.4 ? Math.sign(value) : 0));
    const length = Math.hypot(outward[0], outward[1], outward[2]) || 1;
    for (let axis = 0; axis < 3; axis += 1) outward[axis] /= length;
    position.setXYZ(
      i,
      inner[0] + outward[0] * r,
      inner[1] + outward[1] * r + h / 2,
      inner[2] + outward[2] * r,
    );
    normal.setXYZ(i, outward[0], outward[1], outward[2]);
  }
  return geometry;
}

function loftGeometry(
  source: readonly (readonly number[])[],
  segments: number,
  capped: boolean,
): THREE.BufferGeometry {
  const rings = source[0][0] <= source[source.length - 1][0] ? source : [...source].reverse();
  const position: number[] = [];
  const index: number[] = [];
  for (const [y, rx, rz, oz = 0, ox = 0] of rings)
    for (let i = 0; i <= segments; i += 1) {
      const a = (i / segments) * Math.PI * 2;
      position.push(ox + Math.sin(a) * rx, y, oz + Math.cos(a) * rz);
    }
  const stride = segments + 1;
  for (let r = 0; r < rings.length - 1; r += 1)
    for (let i = 0; i < segments; i += 1) {
      const a = r * stride + i;
      index.push(a, a + 1, a + stride, a + 1, a + stride + 1, a + stride);
    }
  if (capped)
    for (const r of [0, rings.length - 1]) {
      const [y, , , oz = 0, ox = 0] = rings[r];
      const centre = position.length / 3;
      position.push(ox, y, oz);
      for (let i = 0; i < segments; i += 1) {
        const a = r * stride + i;
        if (r === 0) index.push(centre, a + 1, a);
        else index.push(centre, a, a + 1);
      }
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // The first and last column share a position; average them so no seam shows.
  const normal = geometry.attributes.normal as THREE.BufferAttribute;
  for (let r = 0; r < rings.length; r += 1) {
    const a = r * stride;
    const b = a + segments;
    const n = [
      normal.getX(a) + normal.getX(b),
      normal.getY(a) + normal.getY(b),
      normal.getZ(a) + normal.getZ(b),
    ];
    const length = Math.hypot(n[0], n[1], n[2]) || 1;
    for (const i of [a, b]) normal.setXYZ(i, n[0] / length, n[1] / length, n[2] / length);
  }
  return geometry;
}
