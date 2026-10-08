import { describe, expect, it } from 'vitest';
import { earGap } from './clips/probe';
import { RAT_VARIANT_IDS } from './params';
import { RatModel } from './ratModel';
import { ratBodyField } from './ratShape';

/** P2-082: every ear grows out of the head: its base rim lies inside the head (or within 1 mm of the skin), at rest and with the ear bones turned 30 degrees back or forward. */
describe('ears are seated in the head (P2-082)', () => {
  it('every variant: the ear base rim is inside the head field, at rest and with the ears turned 30 degrees', () => {
    const problems: string[] = [];
    const rows: string[] = [];
    for (const id of RAT_VARIANT_IDS) {
      const m = new RatModel(id);
      const field = ratBodyField(m.params, m.skeletonDef).body;
      const v = new (m.rig.position.constructor as new () => import('three').Vector3)();
      for (const tilt of [0, 0.52, -0.52]) {
        for (const b of m.mesh.skeleton.bones) b.quaternion.identity();
        m.bone('earL').rotation.set(-tilt, 0, 0);
        m.bone('earR').rotation.set(-tilt, 0, 0);
        m.object.updateMatrixWorld(true);
        for (const tag of ['earBaseL', 'earBaseR']) {
          const marks = m.marks[tag] ?? [];
          if (marks.length < 5) problems.push(`${id} ${tag}: ${marks.length} base points`);
          let worst = -Infinity;
          for (const i of marks) {
            m.mesh.getVertexPosition(i, v);
            worst = Math.max(worst, field(v.x, v.y, v.z));
          }
          rows.push(`${id} ${tag} tilt ${tilt}: ${(worst * 1000).toFixed(2)} mm`);
          if (worst > 0.001) problems.push(`${id} ${tag} tilt ${tilt}: base ${(worst * 1000).toFixed(2)} mm outside the head`);
        }
        const g = earGap(m);
        if (Math.max(g.L, g.R) > 0.0015 * m.params.scale) problems.push(`${id} tilt ${tilt}: ear gap ${(Math.max(g.L, g.R) * 1000).toFixed(2)} mm`);
      }
      m.dispose();
    }
    expect(problems, rows.join('\n')).toEqual([]);
  }, 60_000);
});

/**
 * P2-082 attempt 3: the ear mound is a low rounded swell, not a shelf. Scanning the head's outline from the side of the
 * skull in vertical slices through the ear base, nothing above may stick out past the surface below it (no undercut that
 * renders as a dark slot under the ear) by more than 1 mm, and the surface never faces down more than 20 degrees there.
 */
describe('the ear mound never overhangs the head (P2-082)', () => {
  it('every variant: no shelf or undercut under the ear base', () => {
    const problems: string[] = [];
    const rows: string[] = [];
    for (const id of RAT_VARIANT_IDS) {
      const m = new RatModel(id);
      const L = m.skeletonDef.lift;
      const body = ratBodyField(m.params, m.skeletonDef).body;
      let overhang = 0;
      let down = 0;
      for (let z = 0.06; z <= 0.0851; z += 0.0025) {
        // Outline half width w(y) of this slice, from the head's widest height (0.0485) up past the ear base.
        const ws: Array<[number, number]> = [];
        for (let y = 0.0485 + L; y <= 0.068 + L; y += 0.00025) {
          let w = -1;
          for (let x = 0.035; x >= 0; x -= 0.0001) if (body(x, y, z) <= 0) { w = x; break; }
          ws.push([y, w]);
        }
        for (let i = 0; i < ws.length; i++) {
          const [y, w] = ws[i] as [number, number];
          if (w < 0) continue;
          let above = -1;
          for (let j = i + 1; j < ws.length; j++) above = Math.max(above, (ws[j] as [number, number])[1]);
          overhang = Math.max(overhang, above - w);
          if (i < 4 || w < 0.005) continue;
          const e = 0.0002;
          const gx = body(w + e, y, z) - body(w - e, y, z);
          const gy = body(w, y + e, z) - body(w, y - e, z);
          const gz = body(w, y, z + e) - body(w, y, z - e);
          down = Math.max(down, Math.asin(Math.max(0, -gy / Math.hypot(gx, gy, gz))) * (180 / Math.PI));
        }
      }
      rows.push(`${id}: overhang ${(overhang * 1000).toFixed(2)} mm, steepest down ${down.toFixed(0)} deg`);
      if (overhang > 0.001) problems.push(`${id}: the ear mound overhangs the head by ${(overhang * 1000).toFixed(2)} mm`);
      if (down > 20) problems.push(`${id}: the head under the ear faces ${down.toFixed(0)} deg down (an undercut)`);
      m.dispose();
    }
    expect(problems, rows.join('\n')).toEqual([]);
  }, 60_000);
});
