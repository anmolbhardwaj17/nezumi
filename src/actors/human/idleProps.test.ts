import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BROOM } from './idleLayer';
import { BroomProp } from './idleProps';

describe('BroomProp (P2B-031)', () => {
  it('has a finite geometry (no NaN vertex) and stands from the floor to the palm', () => {
    const b = new BroomProp();
    const pos = b.object.geometry.getAttribute('position');
    for (let i = 0; i < pos.array.length; i++) expect(Number.isFinite(pos.array[i] as number)).toBe(true);
    b.object.geometry.computeBoundingSphere();
    expect(Number.isFinite(b.object.geometry.boundingSphere?.radius ?? NaN)).toBe(true);
    const palm = new THREE.Vector3(0.26, 0.84, 0.15);
    const tip = new THREE.Vector3(0.35, 0, 0.68);
    b.update(palm, tip, 1);
    expect(b.object.visible).toBe(true);
    // The lowest vertex rests on the floor (within a few mm), the handle reaches the palm.
    let low = Infinity;
    let high = -Infinity;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(b.object.matrix);
      low = Math.min(low, v.y);
      high = Math.max(high, v.y);
    }
    expect(low).toBeGreaterThan(-0.004);
    expect(low).toBeLessThan(0.01);
    expect(high).toBeGreaterThan(palm.y);
    expect(palm.distanceTo(tip)).toBeCloseTo(Math.hypot(0.09, 0.84, 0.53), 5);
    expect(BROOM.length).toBeGreaterThan(0.9);
    b.update(palm, tip, 0);
    expect(b.object.visible).toBe(false);
    b.dispose();
  });
});
