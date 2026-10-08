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
