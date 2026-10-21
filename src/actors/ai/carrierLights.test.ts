import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MISSION_DEFS } from '../../missions/defs';
import { CarrierLights, addCarrierLights, findCarrierLights, showCarrierLights } from './carrierLights';
import { isHumanSpawn } from './spawn';

describe('carrier lights hidden until used (P2B-003)', () => {
  it('builds the pool hidden; showCarrierLights shows it before a warm up', () => {
    const root = new THREE.Group();
    const pool = addCarrierLights(root, 2);
    expect(pool.every((l) => !l.visible && l.intensity === 0)).toBe(true);
    expect(addCarrierLights(new THREE.Group(), 1, { shown: true })[0]?.visible).toBe(true);
    expect(showCarrierLights(root)).toBe(2);
    expect(findCarrierLights(root).every((l) => l.visible)).toBe(true);
    expect(showCarrierLights(root)).toBe(0);
  });

  it('a guard taking a light from a hidden pool shows the whole pool at once (one light count change)', () => {
    const root = new THREE.Group();
    const pool = addCarrierLights(root, 2);
    const carriers = new CarrierLights(root, pool, null);
    const l = carriers.take();
    expect(l.visible).toBe(true);
    expect(pool.every((p) => p.visible)).toBe(true);
    carriers.give(l);
    expect(l.intensity).toBe(0);
    expect(l.visible).toBe(true); // given back, it stays in the light count
  });

  it('every mission whose script spawns a guard with a flashlight or a bike declares carriedLights', () => {
    const dir = path.resolve(__dirname, '../../missions');
    for (const id of fs.readdirSync(dir).filter((d) => /^m\d\d$/.test(d))) {
      const files = fs.readdirSync(path.join(dir, id)).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
      const lit = files.some((f) => /^\s*(bike|flashlight):\s*(true|\{)/m.test(fs.readFileSync(path.join(dir, id, f), 'utf8')));
      if (!lit) continue;
      const def = MISSION_DEFS[id.toUpperCase()];
      expect(def, `missions/${id} has a lit guard but no def`).toBeDefined();
      expect((def?.carriedLights ?? []).length > 0 || (def?.actors ?? []).some((a) => isHumanSpawn(a) && (a.flashlight || a.bike)), `${id.toUpperCase()} spawns a guard with a carried light: list its regions in carriedLights`).toBe(true);
    }
  });
});
