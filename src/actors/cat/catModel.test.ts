import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CAT_BONE_NAMES } from './catRig';
import { CAT_TRIANGLE_BUDGET, catShape } from './catShape';
import { CatModel } from './catModel';
import { catPose, namedPose, pulse, type CatPoseName } from './catPoses';

describe('alley cat model (P2-023)', () => {
  it('stays inside the budget: at most 3 draw calls and under 30k triangles', () => {
    const m = new CatModel({ shadow: false });
    const s = m.stats();
    expect(s.drawCalls).toBeLessThanOrEqual(3);
    expect(s.triangles).toBeLessThan(CAT_TRIANGLE_BUDGET);
    // What three draws: one skinned mesh with its two groups (fur, eyes) and the whisker lines.
    let draws = 0;
    m.object.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh || (o as THREE.LineSegments).isLineSegments) draws += Array.isArray(mesh.material) ? mesh.geometry.groups.length : 1;
    });
    expect(draws).toBe(s.drawCalls);
    m.dispose();
  });

  it('is a 45 cm cat: nose to rump about 0.45 m, the loaf about 0.25 m tall with its ears', () => {
    const s = catShape();
    // The body without the tail (vertices skinned mostly to tail bones).
    let zMax = -Infinity;
    let zRump = Infinity;
    for (let v = 0; v < s.positions.length / 3; v++) {
      let tail = 0;
      for (let k = 0; k < 4; k++) if ((CAT_BONE_NAMES[s.skinIndex[v * 4 + k] as number] ?? '').startsWith('tail')) tail += s.skinWeight[v * 4 + k] as number;
      const z = s.positions[v * 3 + 2] as number;
      zMax = Math.max(zMax, z);
      if (tail < 0.5) zRump = Math.min(zRump, z);
    }
    expect(zMax - zRump).toBeGreaterThan(0.42);
    expect(zMax - zRump).toBeLessThan(0.5);
    expect(s.bounds.max[1]).toBeGreaterThan(0.23);
    expect(s.bounds.max[1]).toBeLessThan(0.28);
  });

  it('skins every vertex with at most 4 valid bones whose weights sum to 1, and nothing is NaN', () => {
    const s = catShape();
    const n = s.positions.length / 3;
    for (let v = 0; v < n; v++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        const b = s.skinIndex[v * 4 + k] as number;
        expect(b).toBeLessThan(CAT_BONE_NAMES.length);
        sum += s.skinWeight[v * 4 + k] as number;
      }
      expect(Math.abs(sum - 1)).toBeLessThan(1e-4);
    }
    for (const a of [s.positions, s.normals, s.colors]) expect(a.every((x) => Number.isFinite(x))).toBe(true);
  });

  it('winds every triangle outward (fur, ears and eyes agree with their normals)', () => {
    const s = catShape();
    const P = s.positions;
    const N = s.normals;
    const I = s.indices;
    let bad = 0;
    for (let t = 0; t < I.length; t += 3) {
      const a = (I[t] as number) * 3;
      const b = (I[t + 1] as number) * 3;
      const c = (I[t + 2] as number) * 3;
      const u = [(P[b] as number) - (P[a] as number), (P[b + 1] as number) - (P[a + 1] as number), (P[b + 2] as number) - (P[a + 2] as number)];
      const w = [(P[c] as number) - (P[a] as number), (P[c + 1] as number) - (P[a + 1] as number), (P[c + 2] as number) - (P[a + 2] as number)];
      const nx = (u[1] as number) * (w[2] as number) - (u[2] as number) * (w[1] as number);
      const ny = (u[2] as number) * (w[0] as number) - (u[0] as number) * (w[2] as number);
      const nz = (u[0] as number) * (w[1] as number) - (u[1] as number) * (w[0] as number);
      const d = nx * ((N[a] as number) + (N[b] as number) + (N[c] as number)) + ny * ((N[a + 1] as number) + (N[b + 1] as number) + (N[c + 1] as number)) + nz * ((N[a + 2] as number) + (N[b + 2] as number) + (N[c + 2] as number));
      if (d < 0) bad++;
    }
    expect(bad).toBe(0);
  });

  it('the eyes stand a few mm out of the face, one each side', () => {
    const { L, R } = catShape().eyes;
    expect(L.center[0]).toBeGreaterThan(0.015);
    expect(R.center[0]).toBeCloseTo(-L.center[0], 5);
    expect(L.center[2]).toBeGreaterThan(0.22);
  });

  it('poses are pure functions of the clock (the same t poses the same cat)', () => {
    for (const name of ['asleep', 'stirred', 'awake', 'crouch', 'pounce'] as CatPoseName[]) {
      const a = catPose(name, { t: 3.21, seed: 1.5, look: { yaw: 0.3, pitch: 0.1 }, ears: 0.2, windup: name === 'crouch' ? 0.25 : null });
      const b = catPose(name, { t: 3.21, seed: 1.5, look: { yaw: 0.3, pitch: 0.1 }, ears: 0.2, windup: name === 'crouch' ? 0.25 : null });
      expect([...a.rot]).toEqual([...b.rot]);
      expect(a.breath).toBe(b.breath);
    }
    // Asleep the eyes are shut and the body curls (the head turned well round toward its flank).
    const s = namedPose('asleep');
    expect(s.eyeOpen).toBe(0);
    expect(namedPose('awake').eyeOpen).toBe(1);
  });

  it('ear twitches and tail flicks are short pulses at random moments, never always on', () => {
    let on = 0;
    let peaks = 0;
    let prev = 0;
    for (let t = 0; t < 60; t += 1 / 60) {
      const p = pulse(t, 4.2, 0.22, 3);
      if (p > 0) on++;
      if (prev === 0 && p > 0) peaks++;
      prev = p;
    }
    expect(peaks).toBeGreaterThanOrEqual(13);
    expect(peaks).toBeLessThanOrEqual(15);
    expect(on / 3600).toBeLessThan(0.08);
  });

  it('the curled pose bends the body into a C: the nose ends up beside the flank, not ahead of the body', () => {
    const m = new CatModel({ shadow: false });
    const tip = (name: CatPoseName): THREE.Vector3 => {
      m.apply(namedPose(name));
      m.object.updateMatrixWorld(true);
      m.mesh.skeleton.update();
      const pos = m.mesh.geometry.getAttribute('position');
      let best = 0;
      for (let i = 0; i < pos.count; i++) if (pos.getZ(i) > pos.getZ(best)) best = i;
      return m.mesh.getVertexPosition(best, new THREE.Vector3()).applyMatrix4(m.mesh.matrixWorld);
    };
    const loaf = tip('loaf');
    const curl = tip('asleep');
    expect(loaf.z).toBeGreaterThan(0.25);
    // Curled, the nose has come round: well back from where it was and low by the paws.
    expect(loaf.z - curl.z).toBeGreaterThan(0.15);
    expect(curl.y).toBeLessThan(0.1);
    m.dispose();
  });
});
