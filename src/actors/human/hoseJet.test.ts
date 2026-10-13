import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HUMAN_VARIANTS } from './params';
import { HOSE, HoseJet, hoseNozzleLocal, hoseStream } from './hoseJet';

describe('sweeper hose (P2-025)', () => {
  it('the stream lands about 1 m ahead of his feet and runs on along his facing, swaying a little', () => {
    const s = hoseStream([10, 0, 2], Math.PI / 2, 0, true);
    // Yaw +PI/2 faces +x; at t 0 the sway is 0.
    expect(s.from[0]).toBeCloseTo(10 + HOSE.land, 6);
    expect(s.from[1]).toBeCloseTo(2, 6);
    expect(s.to[0]).toBeCloseTo(10 + HOSE.reach, 6);
    expect(s.on).toBe(true);
    // Over time it sweeps side to side by at most the sway.
    let maxSide = 0;
    for (let t = 0; t < 10; t += 0.1) maxSide = Math.max(maxSide, Math.abs(hoseStream([10, 0, 2], Math.PI / 2, t, true).to[1] - 2));
    expect(maxSide).toBeGreaterThan(0.3);
    expect(maxSide).toBeLessThanOrEqual(HOSE.reach * Math.sin(HOSE.sway) + 1e-9);
  });

  it('the nozzle sits in front of and under the right hand socket, pointing forward and down', () => {
    const hold = HUMAN_VARIANTS.sweeper.holdR?.pose;
    expect(hold).toBeDefined();
    const n = hoseNozzleLocal(hold!);
    const d = Math.hypot(...n.pos);
    expect(d).toBeGreaterThan(0.05);
    expect(d).toBeLessThan(0.35);
    expect(Math.hypot(...n.dir)).toBeCloseTo(1, 6);
  });

  it('the drawn jet: one mesh, hidden while the hose is off, finite vertices from the nozzle to the landing', () => {
    const jet = new HoseJet();
    const s = hoseStream([0, 0, 0], 0, 0, true);
    jet.update(new THREE.Vector3(0.2, 0.9, 0.5), new THREE.Vector3(0, -0.35, 0.94).normalize(), s, 1);
    expect(jet.object.visible).toBe(true);
    const p = jet.object.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) expect(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i))).toBe(true);
    // The first ring sits at the nozzle, the sheet on the floor.
    expect(p.getY(0)).toBeGreaterThan(0.85);
    expect(p.getY(p.count - 1)).toBeLessThan(0.02);
    jet.update(new THREE.Vector3(), new THREE.Vector3(0, 0, 1), { ...s, on: false }, 2);
    expect(jet.object.visible).toBe(false);
    jet.dispose();
  });
});
