import * as THREE from 'three';

/** Small things people hold. Shapes and materials are shared by everybody who holds one. */
export type Prop = 'phone' | 'cup' | 'book' | 'pen';

const DOWN = new THREE.Vector3(0, -1, 0);
const matte = (color: string, roughness = 0.8): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color, roughness });

const BODY = matte('#15171c', 0.35);
const SCREEN = new THREE.MeshStandardMaterial({
  color: '#20242c',
  emissive: '#a9c4e8',
  emissiveIntensity: 0.75,
  roughness: 0.2,
});
const PAPER = matte('#efe9dc', 0.9);
const CARD = matte('#8a5a3a', 0.85);
const LID = matte('#26282c', 0.45);
const COVER = matte('#2f4a63', 0.7);

const PHONE = new THREE.BoxGeometry(0.074, 0.152, 0.009);
const CUP = new THREE.CylinderGeometry(0.041, 0.031, 0.112, 20);
const SLEEVE = new THREE.CylinderGeometry(0.0395, 0.035, 0.05, 20, 1, true);
const CAP = new THREE.CylinderGeometry(0.039, 0.043, 0.012, 20);
const PEN = new THREE.CylinderGeometry(0.0038, 0.0032, 0.142, 8);
const PAGES = pageBlock();
const BOARD = new THREE.BoxGeometry(0.152, 0.222, 0.004);

/** Half of an open book: pages rise from the spine and fall towards the edge. */
function pageBlock(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(0.145, 0);
  shape.lineTo(0.146, 0.009);
  shape.bezierCurveTo(0.1, 0.014, 0.05, 0.021, 0.012, 0.018);
  shape.quadraticCurveTo(0.002, 0.016, 0, 0.007);
  const block = new THREE.ExtrudeGeometry(shape, {
    depth: 0.21,
    bevelEnabled: false,
    curveSegments: 10,
  });
  return block.translate(0, 0, -0.105).rotateX(Math.PI / 2);
}

/** `reach` runs from the wrist to the knuckles, in metres, for a hand hanging at rest. */
export function makeProp(kind: Prop, reach: THREE.Vector3): THREE.Object3D {
  const group = new THREE.Group();
  group.name = kind;
  group.quaternion.setFromUnitVectors(DOWN, reach.clone().normalize());
  group.rotateY(Math.PI / 2);
  group.position.copy(reach).multiplyScalar(0.95);
  const add = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material | THREE.Material[],
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  };
  switch (kind) {
    case 'phone':
      group.position.x += 0.024;
      add(PHONE, [BODY, BODY, BODY, BODY, SCREEN, BODY]);
      break;
    case 'cup': {
      group.position.x += 0.05;
      const cup = new THREE.Group();
      cup.position.y = 0.01;
      for (const [geometry, material, y] of [
        [CUP, PAPER, 0],
        [SLEEVE, CARD, -0.006],
        [CAP, LID, 0.06],
      ] as const) {
        const mesh = add(geometry, material);
        mesh.position.y = y;
        cup.add(mesh);
      }
      group.add(cup);
      break;
    }
    case 'pen':
      group.position.multiplyScalar(1.1);
      group.position.x += 0.02;
      add(PEN, BODY).rotation.set(0.5, 0, 0.35);
      break;
    case 'book': {
      const book = new THREE.Group();
      book.position.set(-0.02, -0.06, 0.03);
      for (const side of [1, -1]) {
        const half = new THREE.Group();
        const pages = add(PAGES, PAPER);
        const board = add(BOARD, COVER);
        board.position.set(0.075, 0, 0.001);
        half.add(pages, board);
        half.rotation.y = side > 0 ? -0.2 : Math.PI + 0.2;
        if (side < 0) {
          half.rotation.set(0, 0.2, 0);
          half.scale.x = -1;
        }
        book.add(half);
      }
      group.add(book);
      break;
    }
  }
  return group;
}
