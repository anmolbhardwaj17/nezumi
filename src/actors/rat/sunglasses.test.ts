import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { RatModel } from './ratModel';
import { ratBodyField } from './ratShape';
import { lensFrame, makeSunglasses, SUNGLASSES, sunglassesPieces } from './sunglasses';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/**
 * P2-154: Haru's sunglasses stand clear of his face. In socket space (the `eyes` socket of the rest pose) every lens
 * point is at least `SUNGLASSES.gap` outside the body field, the frame wire never sinks into the fur (only the arm ends
 * tuck in, in front of the ears), and no fur or eye vertex (brows raised or lowered as far as the face rig moves them) lies
 * in front of a lens inside its rim. One mesh, one draw call.
 */
describe('sunglasses (P2-154)', () => {
  const m = new RatModel('haru');
  const lm = m.landmarks;
  const body = ratBodyField(m.params, m.skeletonDef).body;
  /** Body field in socket space (the eyes socket sits at (0, eye.y, eye.z) on the skull, unrotated at rest). */
  const field = (x: number, y: number, z: number): number => body(x, y + lm.eye[1], z + lm.eye[2]);

  it('is one mesh (one draw call) with the frame and lens flags', () => {
    const c = makeSunglasses();
    const meshes: THREE.Mesh[] = [];
    c.object.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    expect(meshes.length).toBe(1);
    const g = meshes[0]!.geometry;
    expect(g.getAttribute('sgLens')).toBeTruthy();
    expect(g.getAttribute('sgGlint')).toBeTruthy();
    expect(g.getAttribute('position').count).toBeLessThan(4000);
    c.dispose();
    // Each lens front faces out along its normal (a flipped winding lit it from inside: a flat black disc).
    const pieces = sunglassesPieces();
    for (const [i, side] of [[0, 1], [5, -1]] as const) {
      const n = pieces[i]!.geo.getAttribute('normal');
      const N = lensFrame(side).N;
      let dot = 0;
      for (let k = 0; k < n.count; k++) dot += n.getX(k) * N[0] + n.getY(k) * N[1] + n.getZ(k) * N[2];
      expect(dot / n.count).toBeGreaterThan(0.9);
    }
    for (const p of pieces) p.geo.dispose();
  });

  it('lenses, rims and bridge stand off the fur; arms hug it and tuck in only at the ear end', () => {
    const rows: string[] = [];
    const problems: string[] = [];
    const v = new THREE.Vector3();
    const pieces = sunglassesPieces();
    // Piece order per side: lens front, lens back, rim, arm, hinge; then the bridge.
    const names = ['lensFront', 'lensBack', 'rim', 'arm', 'hinge'];
    pieces.forEach((p, i) => {
      const name = i < 10 ? `${names[i % 5]}${i < 5 ? 'L' : 'R'}` : 'bridge';
      const pos = p.geo.getAttribute('position');
      let worst = Infinity;
      for (let k = 0; k < pos.count; k++) {
        v.fromBufferAttribute(pos, k);
        // The arm's last 3 mm tucks under the fur in front of the ear on purpose.
        if (name.startsWith('arm') && v.z < SUNGLASSES.arm[SUNGLASSES.arm.length - 1]![2] + 0.003) continue;
        worst = Math.min(worst, field(v.x, v.y, v.z));
      }
      rows.push(`${name}: ${(worst * 1000).toFixed(2)} mm`);
      const need = name.startsWith('lens') ? SUNGLASSES.gap : name.startsWith('rim') || name === 'bridge' ? 0.0006 : 0.0002;
      if (worst < need) problems.push(`${name} ${(worst * 1000).toFixed(2)} mm off the fur (needs ${(need * 1000).toFixed(1)})`);
      p.geo.dispose();
    });
    expect(problems, rows.join('\n')).toEqual([]);
  });

  it('no fur or eye vertex lies in front of a lens inside its rim, brows raised or lowered', () => {
    for (const b of m.mesh.skeleton.bones) b.quaternion.identity();
    const c = makeSunglasses();
    m.setCosmetic('eyes', c);
    m.object.updateMatrixWorld(true);
    const glasses = c.object.children[0] as THREE.Mesh;
    const toSocket = glasses.matrixWorld.clone().invert().multiply(m.mesh.matrixWorld);
    const face = m.mesh.geometry.getAttribute('ratFace');
    const v = new THREE.Vector3();
    const R = SUNGLASSES.R + SUNGLASSES.rim;
    let worst = -Infinity;
    let checked = 0;
    const t = lm.brow.t;
    for (const side of [1, -1] as const) {
      const f = lensFrame(side);
      for (let i = 0; i < m.mesh.geometry.getAttribute('position').count; i++) {
        const tag = face.getX(i);
        const shifts = tag === 1 || tag === 2 ? [-0.0045, 0, 0.0045] : [0];
        for (const s of shifts) {
          v.fromBufferAttribute(m.mesh.geometry.getAttribute('position') as THREE.BufferAttribute, i);
          if (s !== 0) v.add(new THREE.Vector3((tag === 1 ? 1 : -1) * t[0] * s, t[1] * s, t[2] * s));
          v.applyMatrix4(toSocket);
          const d = [v.x - f.C[0], v.y - f.C[1], v.z - f.C[2]];
          const along = d[0]! * f.N[0] + d[1]! * f.N[1] + d[2]! * f.N[2];
          const inPlane = Math.hypot(d[0]! - f.N[0] * along, d[1]! - f.N[1] * along, d[2]! - f.N[2] * along);
          if (inPlane > R) continue;
          checked++;
          // Behind the lens back face by at least 0.3 mm.
          worst = Math.max(worst, along + SUNGLASSES.thick);
        }
      }
    }
    expect(checked).toBeGreaterThan(50);
    expect(worst, `nearest fur ${(worst * 1000).toFixed(2)} mm behind the lens back`).toBeLessThan(-0.0003);
    m.dispose();
  });
});
