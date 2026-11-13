import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { RatModel } from './ratModel';

// P7-216: Ginko's red string bracelet (`RatParams.bracelet`) and the oyabun's silver coat.
describe('wrist bracelet and silver coat (P7-216)', () => {
  it('Ginko wears a thin ring round her left wrist that hugs the fur; Haru wears none', () => {
    for (const look of ['ginko', 'ginko_oyabun'] as const) {
      const m = new RatModel(look);
      const band = m.object.getObjectByName('rat:bracelet') as THREE.Mesh | undefined;
      expect(band, look).toBeTruthy();
      expect(band?.parent?.name).toBe('forearmL');
      band?.geometry.computeBoundingBox();
      const size = band?.geometry.boundingBox?.getSize(new THREE.Vector3()) ?? new THREE.Vector3();
      // A ring a few mm across (the wrist), never a hoop round the chest.
      expect(Math.max(size.x, size.y)).toBeGreaterThan(0.003);
      expect(Math.max(size.x, size.y)).toBeLessThan(0.016);
      m.dispose();
    }
    const haru = new RatModel('haru');
    expect(haru.object.getObjectByName('rat:bracelet')).toBeUndefined();
    haru.dispose();
  });

  it('the oyabun look has cool fur tips; every other rat keeps the warm agouti gold', () => {
    const g = new RatModel('ginko_oyabun');
    const h = new RatModel('haru');
    const tg = g.tipU.ratTipTint.value;
    const th = h.tipU.ratTipTint.value;
    expect(th.toArray()).toEqual([1.4, 1.28, 1.1]);
    expect(tg.z).toBeGreaterThan(tg.x);
    g.dispose();
    h.dispose();
  });
});
