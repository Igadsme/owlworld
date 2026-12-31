import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { weatherAt } from '../../shared/env/clock';
import { LeafFall, leavesInAir } from '../../src/game/world/leaffall';

describe('falling leaves', () => {
  it('come down in autumn, more in the wind, and hardly at all in winter or snow', () => {
    const clear = weatherAt(0, 'clear');
    const windy = weatherAt(0, 'cloudy');
    expect(leavesInAir('autumn', windy)).toBeGreaterThan(leavesInAir('autumn', clear));
    expect(leavesInAir('autumn', clear)).toBeGreaterThan(leavesInAir('winter', clear) * 10);
    expect(leavesInAir('autumn', weatherAt(0, 'snow'))).toBe(0);
  });

  it('are only drawn when there are any', () => {
    const leaves = new LeafFall();
    const sun = new THREE.DirectionalLight();
    const fill = new THREE.HemisphereLight();
    const up = new THREE.Vector3(0, 1, 0);
    const show = (season: 'autumn' | 'winter'): number => {
      leaves.update(season, weatherAt(0, 'cloudy'), up, 0, sun, fill, up);
      return leaves.mesh.visible ? leaves.mesh.geometry.instanceCount : 0;
    };
    expect(show('autumn')).toBeGreaterThan(500);
    expect(show('winter')).toBeLessThan(60);
    leaves.dispose();
  });
});
