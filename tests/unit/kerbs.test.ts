import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CAMPUS_IDS, onPath, onRoad } from '../../shared/world/campus';
import { createKerbs, kerbPieces } from '../../src/game/world/kerbs';

describe('kerbs', () => {
  it.each(CAMPUS_IDS)('stand beside the asphalt of %s and leave crossings open', (id) => {
    const pieces = kerbPieces(id);
    expect(pieces.length).toBeGreaterThan(2_000);
    for (const [a, b] of pieces) {
      const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
      expect(run).toBeLessThan(3.1);
      const middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const [nx, nz] = [-(b[1] - a[1]) / run, (b[0] - a[0]) / run];
      const at = (out: number): [number, number] => [middle[0] + nx * out, middle[1] + nz * out];
      expect(onRoad(id, ...at(0.45))).toBe(false);
      expect(onPath(id, ...at(0.45))).toBe(false);
    }
    const onAsphalt = pieces.filter(([a, b]) => {
      const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return onRoad(
        id,
        (a[0] + b[0]) / 2 + ((b[1] - a[1]) / run) * 0.3,
        (a[1] + b[1]) / 2 - ((b[0] - a[0]) / run) * 0.3,
      );
    });
    expect(onAsphalt.length / pieces.length).toBeGreaterThan(0.95);
  });

  it('are drawn in squares', () => {
    const mesh = createKerbs('marietta', new THREE.MeshBasicMaterial());
    expect(mesh.name).toBe('kerbs');
    expect(mesh.instanceCount).toBeGreaterThan(20);
    mesh.dispose();
  });
});
