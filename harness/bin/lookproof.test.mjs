// P2B-002 look proof: poses.json validation (unknown region, variant or pose anchor fails), the set diff and the perf budget notes.
import { describe, it, expect } from 'vitest';
import { loadPoses, validatePoses, anchorNames, knownRegions } from './lookposes.mjs';
import { diffSets, overBudget, gradeTable, gradeKeys } from './lookproof.mjs';

const clone = (o) => JSON.parse(JSON.stringify(o));

describe('look proof poses.json', () => {
  const poses = loadPoses();

  it('the committed poses are valid: 19 views of 3 poses (P2B-019 added den_east, P3-025 pachinko, P3-027 gadoshita and gadoshita_rain, P4-020 rooftops and rooftops_dusk, P4-021 rooftops_fog and rooftops_rain, P4-023 inari_shrine, P4-025 sento), 11 perf views', () => {
    expect(validatePoses(poses)).toEqual([]);
    expect(poses.views.length).toBe(19);
    expect(poses.views.flatMap((v) => v.poses).length).toBe(57);
    expect(poses.perf.views.map((v) => v.id)).toEqual(['den', 'den_hub', 'ramen_kitchen', 'shotengai_west', 'back_alley', 'pachinko', 'gadoshita', 'rooftops', 'rooftops_rain', 'inari_shrine', 'sento']);
  });

  it('knows the connector region and its anchors from the source', () => {
    expect(knownRegions().has('conn_den_kitchen')).toBe(true);
    expect(anchorNames('conn_den_kitchen').has('a_shelf_east')).toBe(true);
    expect(anchorNames('den').has('hub_at_tetsu')).toBe(true);
  });

  it('fails on an unknown region', () => {
    const p = clone(poses);
    p.views[2].region = 'ramen_kitchn';
    expect(validatePoses(p).join('\n')).toMatch(/unknown region "ramen_kitchn"/);
    const q = clone(poses);
    q.perf.views[0].region = 'nowhere';
    expect(validatePoses(q).join('\n')).toMatch(/perf view den: unknown region "nowhere"/);
  });

  it('fails on an unknown pose anchor, a duplicate pose or a missing pose', () => {
    const p = clone(poses);
    p.views[0].poses[0].from = 'spawn_nets';
    expect(validatePoses(p).join('\n')).toMatch(/unknown from anchor "spawn_nets" in region den/);
    const q = clone(poses);
    q.views[1].poses[0].anchor = 'hub_at_tetsuu';
    expect(validatePoses(q).join('\n')).toMatch(/unknown anchor anchor "hub_at_tetsuu"/);
    const r = clone(poses);
    r.views[3].poses[1].id = r.views[3].poses[0].id;
    expect(validatePoses(r).join('\n')).toMatch(/duplicate pose id/);
    const s = clone(poses);
    s.views[4].poses.pop();
    expect(validatePoses(s).join('\n')).toMatch(/2 poses, needs 3/);
  });

  it('fails on a variant the region does not have and on a broken pose', () => {
    const p = clone(poses);
    p.views[2].variant.weather = 'heavy_rain';
    expect(validatePoses(p).join('\n')).toMatch(/region ramen_kitchen has no weather "heavy_rain"/);
    const q = clone(poses);
    delete q.views[0].poses[1].pitch;
    expect(validatePoses(q).join('\n')).toMatch(/pitch must be a number/);
    const r = clone(poses);
    r.views[1].poses[0].talk = 'kuro';
    expect(validatePoses(r).join('\n')).toMatch(/unknown talker "kuro"/);
  });
});

describe('look proof set diff', () => {
  const a = { shots: { x: { cam: [1, 0.2, 3], dir: [0, 0, 1], rgb: [40, 30, 20] } } };
  it('passes within 1.0 mean per channel and 1 mm of camera', () => {
    const b = { shots: { x: { cam: [1.001, 0.2, 3], dir: [0, 0, 1], rgb: [40.9, 29.5, 20] } } };
    expect(diffSets(a, b).problems).toEqual([]);
  });
  it('fails a moved camera, a changed shot and a missing shot', () => {
    expect(diffSets(a, { shots: { x: { cam: [1.01, 0.2, 3], dir: [0, 0, 1], rgb: [40, 30, 20] } } }).problems.join()).toMatch(/camera moved/);
    expect(diffSets(a, { shots: { x: { cam: [1, 0.2, 3], dir: [0, 0, 1], rgb: [41.2, 30, 20] } } }).problems.join()).toMatch(/mean channel differs/);
    expect(diffSets(a, { shots: {} }).problems.join()).toMatch(/missing in the second set/);
  });
});

describe('look proof perf budget notes', () => {
  it('lists frame time, calls, triangles and memory over the TECH budget per preset', () => {
    const row = { preset: 'medium', gate: 'warn', gateReason: 'budget', frameP95: 18.2, bound: 'gpu', drawCalls: 260, triangles: 500_000, gpuMB: 240 };
    expect(overBudget(row)).toEqual(['p95 frame 18.2 ms over 16.6 (gpu)', '260 draw calls (limit 250)']);
    expect(overBudget({ ...row, preset: 'high', frameP95: 12, gate: 'ok' })).toEqual([]);
    expect(overBudget({ ...row, preset: 'high', frameP95: 12, gate: 'ok', triangles: 1_100_000, gpuMB: 400 })).toEqual(['1100k triangles (limit 1000k)', '400 MB GPU memory (limit 384)']);
    // P2B-034: the High per region stable GPU cost budget (10.5 ms at DPR 2); Medium has no such row.
    expect(overBudget({ ...row, preset: 'high', frameP95: 12, gate: 'ok', gpuCost: { ms: 9.98 } })).toEqual([]);
    expect(overBudget({ ...row, preset: 'high', frameP95: 12, gate: 'ok', gpuCost: { ms: 10.8 } })).toEqual(['gpuCost 10.80 ms (limit 10.5)']);
    expect(overBudget({ ...row, frameP95: 12, gate: 'ok', drawCalls: 200, gpuCost: { ms: 10.8 } })).toEqual([]);
  });
});

describe('gradeTable (P2B-010)', () => {
  const doc = { times: { night: {}, day: {} }, overrides: { _note: 'x', 'den/night/*': {} } };
  const base = { shots: { a: { mean: 0.12, dark: 0.4 }, b: { mean: 0.1, dark: 0.5 }, c: { mean: 0.2, dark: 0.3 } } };
  it('groups shots by the grade on screen and checks them against the base', () => {
    expect(gradeKeys(doc)).toEqual(['time:night', 'time:day', 'den/night/*']);
    const graded = { shots: { a: { mean: 0.13, dark: 0.42, grade: 'den/night/*' }, b: { mean: 0.11, dark: 0.52, grade: 'den/night/*' }, c: { mean: 0.2, dark: 0.3, grade: 'time:night' } } };
    const t = gradeTable(doc, base, graded);
    expect(t.problems).toEqual([]);
    expect(t.rows.map((r) => [r.key, r.shots.length])).toEqual([['time:night', 1], ['time:day', 0], ['den/night/*', 2]]);
  });
  it('fails a shot over the limits and a grade not in the book', () => {
    const graded = { shots: { a: { mean: 0.16, dark: 0.4, grade: 'den/night/*' }, b: { mean: 0.1, dark: 0.56, grade: 'den/night/*' }, c: { mean: 0.2, dark: 0.3, grade: 'x/y/z' } } };
    const t = gradeTable(doc, base, graded);
    expect(t.problems.length).toBe(3);
    expect(t.problems.join()).toMatch(/x\/y\/z/);
  });
});

describe('look proof folder size (P2B-033, VERIFY "Look proof workflow" size rule)', () => {
  it('harness/look_proof stays under 40 MB on disk (rule: 30 MB; only before and after keep PNG sets)', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { LOOK_DIR } = await import('./lookproof.mjs');
    const sizes = {};
    let total = 0;
    const walk = (d, top) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const f = path.join(d, e.name);
        if (e.isDirectory()) walk(f, top ?? e.name);
        else {
          const n = fs.statSync(f).size;
          total += n;
          sizes[top ?? '.'] = (sizes[top ?? '.'] ?? 0) + n;
        }
      }
    };
    walk(LOOK_DIR, null);
    const mb = total / 1048576;
    const top = Object.entries(sizes).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${(v / 1048576).toFixed(1)} MB`).join(', ');
    expect(mb, `harness/look_proof is ${mb.toFixed(1)} MB (biggest: ${top}); replace finished sets' PNGs with a JPG sheet`).toBeLessThan(40);
  });
});
