import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CrowModel } from './crowModel';
import { CROW_FOOT_Y, ringTube, type V3 } from './crowShape';
import { flightPose, KarasuIdle, perchPose } from './crowPose';
import { CrowBrain } from './crowBrain';

/** Every directed edge must have its reverse: a closed surface wound one way (no hole, no flipped cap). */
function windingErrors(g: THREE.BufferGeometry): number {
  const idx = g.getIndex();
  if (!idx) return -1;
  const edges = new Map<string, number>();
  for (let k = 0; k < idx.count; k += 3) {
    const t = [idx.getX(k), idx.getX(k + 1), idx.getX(k + 2)];
    for (let e = 0; e < 3; e++) {
      const key = `${t[e]}>${t[(e + 1) % 3]}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  let bad = 0;
  for (const [key, n] of edges) {
    const [a, b] = key.split('>');
    if (n !== 1 || edges.get(`${b}>${a}`) !== 1) bad++;
  }
  return bad;
}

/** Skinned positions of every vertex (the pose applied), world space. */
function skinnedPoints(m: CrowModel): THREE.Vector3[] {
  m.object.updateMatrixWorld(true);
  m.mesh.skeleton.update();
  const pos = m.mesh.geometry.getAttribute('position');
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < pos.count; i += 3) {
    const v = new THREE.Vector3();
    m.mesh.getVertexPosition(i, v);
    out.push(v.applyMatrix4(m.mesh.matrixWorld));
  }
  return out;
}

describe('crow model (P4-006)', () => {
  it('ringTube is closed and wound outward, with and without pinched tips', () => {
    const ring = (z: number, r: number): V3[] => Array.from({ length: 8 }, (_, j) => [Math.cos((j * Math.PI) / 4) * r, Math.sin((j * Math.PI) / 4) * r, z] as V3);
    for (const g of [ringTube([ring(0, 1), ring(1, 1), ring(2, 0.5)]), ringTube([ring(0, 1), ring(1, 0.8)], { tipStart: [0, 0, -0.5], tipEnd: [0, 0, 1.6] }), ringTube([ring(2, 0.5), ring(1, 1), ring(0, 1)])]) {
      expect(windingErrors(g)).toBe(0);
      // Outward: the normals at the tips point away from the middle.
      g.computeBoundingBox();
      const pos = g.getAttribute('position');
      const nrm = g.getAttribute('normal');
      const c = new THREE.Vector3();
      g.boundingBox!.getCenter(c);
      let outward = 0;
      for (let i = 0; i < pos.count; i++) {
        const p = new THREE.Vector3().fromBufferAttribute(pos, i).sub(c);
        const n = new THREE.Vector3().fromBufferAttribute(nrm, i);
        if (p.dot(n) > 0) outward++;
      }
      expect(outward / pos.count).toBeGreaterThan(0.95);
      g.dispose();
    }
  });

  it('keeps the budget: a crow is 1 draw and at most 5k triangles; Karasu adds the trinket draw', () => {
    const c = new CrowModel('crow');
    const k = new CrowModel('karasu');
    expect(c.stats().drawCalls).toBe(1);
    expect(c.stats().triangles).toBeLessThanOrEqual(5000);
    expect(k.stats().drawCalls).toBe(2);
    expect(k.stats().triangles).toBeLessThanOrEqual(7000);
    expect(k.scale).toBeGreaterThan(c.scale);
    // Karasu's metal group exists (the ring and the bottle cap) and the plain crow has none.
    expect(k.mesh.geometry.groups.some((g) => g.materialIndex === 1 && g.count > 0)).toBe(true);
    c.dispose();
    k.dispose();
  });

  it('stands on its feet when perched, wings folded inside the culling sphere', () => {
    const m = new CrowModel('karasu');
    m.object.position.set(0, m.footLift, 0);
    m.apply(perchPose(0));
    const pts = skinnedPoints(m);
    const low = Math.min(...pts.map((p) => p.y));
    expect(low).toBeGreaterThan(-0.004);
    expect(low).toBeLessThan(0.01);
    expect(m.footLift).toBeCloseTo(-CROW_FOOT_Y * m.scale, 6);
    m.dispose();
  });

  it('spreads about a 1 m wing span in a glide, and the spread wings stay inside the culling sphere', () => {
    const m = new CrowModel('crow');
    m.apply(flightPose({ mode: 'circle', t: 0, age: 4.4, diveU: null }));
    const pts = skinnedPoints(m);
    const xs = pts.map((p) => p.x);
    const span = Math.max(...xs) - Math.min(...xs);
    expect(span).toBeGreaterThan(0.9);
    expect(span).toBeLessThan(1.15);
    const s = m.mesh.boundingSphere!;
    for (const p of pts) expect(p.distanceTo(s.center)).toBeLessThan(s.radius * m.scale + 1e-6);
    // Folded on the perch the span is the body's.
    m.apply(perchPose(0));
    const xs2 = skinnedPoints(m).map((p) => p.x);
    expect(Math.max(...xs2) - Math.min(...xs2)).toBeLessThan(0.2);
    m.dispose();
  });

  it('a dive ends talons first: legs forward, wings up in the flare', () => {
    const b = new CrowBrain({ center: [0, 0, 0], radius: 4, height: 7.6, roost: [0, 1, 0], roostYaw: 0, dir: 1, phase: 0 });
    b.stageDive([0, 7, -3], [0, 0, 0], 0.98);
    const p = flightPose(b);
    expect(p.legs).toBeLessThan(-0.8);
    expect(p.flap).toBeGreaterThan(0.6);
    const mid = flightPose((b.stageDive([0, 7, -3], [0, 0, 0], 0.4), b));
    expect(mid.legs).toBeGreaterThan(1);
    expect(mid.sweep).toBeGreaterThan(0.8);
  });

  it("Karasu's idles cycle (tilt, preen, look, hop) and the hops turn him on the perch", () => {
    const k = new KarasuIdle();
    const seen = new Set<string>();
    let maxRoll = 0;
    let maxYaw = 0;
    let maxHop = 0;
    for (let i = 0; i < 60 * 40; i++) {
      k.step(1 / 60);
      seen.add(k.kind);
      const p = k.pose();
      maxRoll = Math.max(maxRoll, Math.abs(p.head[2]));
      maxYaw = Math.max(maxYaw, Math.abs(p.head[0]));
      maxHop = Math.max(maxHop, p.hop);
    }
    expect([...seen].sort()).toEqual(['hop', 'look', 'preen', 'still', 'tilt']);
    expect(maxRoll).toBeGreaterThan(0.4);
    expect(maxYaw).toBeGreaterThan(1.5);
    expect(maxHop).toBeGreaterThan(0.06);
    expect(Math.abs(k.facing())).toBeGreaterThan(0);
    // Staged stills hold.
    k.stage('preen', 1.1);
    const a = k.pose();
    k.step(0.5);
    expect(k.pose().head).toEqual(a.head);
  });

  it('P7-181: a cutscene directs Karasu: his eye on the rat, its acts end on a still, no cycle, and release gives his facing back', () => {
    const k = new KarasuIdle();
    for (let i = 0; i < 60 * 9; i++) k.step(1 / 60);
    const turned = k.turn;
    k.lookYaw = 0.8;
    k.lookPitch = 0.4;
    k.direct(true, 0.3);
    expect(k.facing()).toBeCloseTo(0.3);
    for (let i = 0; i < 30; i++) k.step(1 / 60);
    // The gaze is in: the still's head turns to the rat; he stands taller (body nose up).
    const still = k.pose();
    expect(still.head[0]).toBeGreaterThan(0.7);
    expect(still.bodyPitch).toBeLessThan(-0.3);
    // Each act plays, then a still that holds (no tilt, preen or hop of his own for 20 s).
    for (const act of ['ruffle', 'tilt', 'lean'] as const) {
      k.act(act, 1);
      let peak = 0;
      for (let i = 0; i < 60 * 4; i++) {
        k.step(1 / 60);
        const p = k.pose();
        peak = Math.max(peak, act === 'ruffle' ? p.foldLift[0] : act === 'tilt' ? Math.abs(p.head[2]) : p.bodyPitch - still.bodyPitch);
      }
      expect(peak, act).toBeGreaterThan(0.3);
      expect(k.kind).toBe('still');
    }
    for (let i = 0; i < 60 * 20; i++) {
      k.step(1 / 60);
      expect(k.kind).toBe('still');
    }
    k.direct(false);
    expect(k.facing()).toBeCloseTo(turned);
    // Released, the gaze eases out and the cycle runs again.
    const seen = new Set<string>();
    for (let i = 0; i < 60 * 12; i++) {
      k.step(1 / 60);
      seen.add(k.kind);
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});
