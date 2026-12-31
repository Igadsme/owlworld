import * as THREE from 'three';

/**
 * Many still shapes of one material as a single draw call. Each keeps its own number, so it can be
 * hidden, and shapes out of view are still left out. Takes the geometries over and disposes them.
 */
export function batch(
  geometries: readonly THREE.BufferGeometry[],
  material: THREE.Material,
): THREE.BatchedMesh {
  let [vertices, indices] = [0, 0];
  for (const geometry of geometries) {
    vertices += geometry.attributes.position.count;
    indices += geometry.index?.count ?? 0;
  }
  const mesh = new THREE.BatchedMesh(geometries.length, vertices, indices, material);
  for (const geometry of geometries) {
    mesh.addInstance(mesh.addGeometry(geometry));
    geometry.dispose();
  }
  mesh.matrixAutoUpdate = false;
  return mesh;
}
