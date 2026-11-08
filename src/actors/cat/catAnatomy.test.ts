import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bladesOf, bobRatio, bodyLengthOf, CAT_PART, eyeOpening, eyeProud, eyeShows, headHeight, jointAngle, lookSpread, maxEdgeStretch, neckAngle, neckNarrowest, pitchShare, trunkOf, withersOf, type AnatomyMesh, type AV3 } from './catAnatomy';
import { catAnatomyCommand, catAnatomyReport } from './catAnatomyProbe';

/**
 * P6-062: the cat anatomy measures on a hand built cat (boxes, a tube and a ball of points with known sizes), and the
 * probe on the real looks (every row of harness/verify/cat_anatomy_targets.json gets a value).
 */
const CELL = 0.005;

class Cloud {
  pos: number[] = [];
  part: number[] = [];
  add(p: AV3, part: number): void {
    this.pos.push(p[0], p[1], p[2]);
    this.part.push(part);
  }
  /** The surface of a box (points every cell on its six faces). */
  box(min: AV3, max: AV3, part: number): void {
    for (let x = min[0]; x <= max[0] + 1e-9; x += CELL)
      for (let y = min[1]; y <= max[1] + 1e-9; y += CELL)
        for (let z = min[2]; z <= max[2] + 1e-9; z += CELL) {
          const edge = [x - min[0] < 1e-9 || max[0] - x < CELL - 1e-9, y - min[1] < 1e-9 || max[1] - y < CELL - 1e-9, z - min[2] < 1e-9 || max[2] - z < CELL - 1e-9];
          if (edge.some((e) => e)) this.add([x, y, z], part);
        }
  }
  /** A tube of radius r from a to b in the side plane (x 0), rings every half cell. */
  tube(a: AV3, b: AV3, r: number, part: number): void {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const L = Math.hypot(d[0]!, d[1]!, d[2]!);
    const u = [0, d[1]! / L, d[2]! / L];
    const n = [0, u[2]!, -u[1]!];
    for (let s = 0; s <= L; s += CELL * 0.5)
      for (let k = 0; k < 24; k++) {
        const t = (k / 24) * Math.PI * 2;
        this.add([Math.sin(t) * r, a[1] + u[1]! * s + n[1]! * Math.cos(t) * r, a[2] + u[2]! * s + n[2]! * Math.cos(t) * r], part);
      }
  }
  ball(c: AV3, r: number, part: number): void {
    for (let i = 0; i < 400; i++) {
      const z = 1 - (2 * (i + 0.5)) / 400;
      const t = i * 2.399963;
      const s = Math.sqrt(1 - z * z);
      this.add([c[0] + Math.cos(t) * s * r, c[1] + z * r, c[2] + Math.sin(t) * s * r], part);
    }
  }
  mesh(): AnatomyMesh {
    return { pos: Float32Array.from(this.pos), part: Uint8Array.from(this.part), cell: CELL };
  }
}

describe('cat anatomy measures on a hand built cat', () => {
  // A trunk from the hips (z -0.15) to the withers (z 0.06), its top at 0.25; a chest box hanging to 0.12 at the front, the
  // loin's underside at 0.17; a neck tube 0.03 thick rising 45 degrees from the withers to the skull; a head ball.
  const c = new Cloud();
  c.box([-0.05, 0.17, -0.15], [0.05, 0.25, 0.06], CAT_PART.torso);
  c.box([-0.05, 0.12, -0.03], [0.05, 0.17, 0.06], CAT_PART.torso);
  // Shoulder blades: two bumps 1 cm over the back, out at the sides.
  c.box([0.02, 0.25, 0.04], [0.035, 0.26, 0.06], CAT_PART.torso);
  c.box([-0.035, 0.25, 0.04], [-0.02, 0.26, 0.06], CAT_PART.torso);
  const W = { y: 0.25, z: 0.05 };
  const W2 = { y: 0.23, z: 0.07 };
  const H = { y: 0.35, z: 0.15 };
  // The tube starts inside the trunk just ahead of the withers (its open end hidden in the box).
  c.tube([0, W.y - 0.02, W.z + 0.02], [0, H.y, H.z], 0.015, CAT_PART.torso);
  c.ball([0, H.y + 0.01, H.z + 0.02], 0.04, CAT_PART.head);
  const m = c.mesh();

  it('measures the trunk length from the chest front to the rump (P6-077 round 3)', () => {
    expect(bodyLengthOf(m, 0.12, 0.25)).toBeCloseTo(0.21, 2);
  });

  it('finds the withers over the shoulders and the croup over the hips', () => {
    const w = withersOf(m, 0.05);
    expect(w.y).toBeCloseTo(0.25, 3);
    const t = trunkOf(m, 0.05, -0.15);
    expect(t.croup).toBeCloseTo(0.25, 3);
    expect(t.chestLow).toBeCloseTo(0.12, 3);
    expect(t.loinLow).toBeCloseTo(0.17, 3);
    expect(t.tuck).toBeCloseTo(0.05, 3);
  });

  it('measures the neck across its line: the tube is 0.03 thick, the head 0.08 tall, the line 45 degrees', () => {
    const n = neckNarrowest(m, W2, H);
    expect(n.thick).toBeGreaterThan(0.027);
    expect(n.thick).toBeLessThan(0.033);
    expect(headHeight(m)).toBeCloseTo(0.08, 2);
    expect(neckAngle(W, H)).toBeCloseTo(45, 6);
    expect(neckAngle(W2, H)).toBeCloseTo((Math.atan2(0.12, 0.08) * 180) / Math.PI, 6);
  });

  it('reads the shoulder blades 1 cm over the back line between them', () => {
    const b = bladesOf(m, 0.05, 0.04);
    expect(b.rise).toBeCloseTo(0.01, 3);
    expect(b.left).toBeCloseTo(0.26, 3);
    expect(b.right).toBeCloseTo(0.26, 3);
  });

  it('angles, bobs, pitch shares and look spreads', () => {
    expect(jointAngle([0, 1, 0], [0, 0, 0], [0, 0, 1])).toBeCloseTo(90, 6);
    expect(jointAngle([0, 1, 0], [0, 0, 0], [0, 1, 1])).toBeCloseTo(45, 6);
    expect(bobRatio([0, 0.001, 0.002], [0, 0.005, 0.001])).toBeCloseTo(0.4, 6);
    const ps = pitchShare([
      [0, 0.1, 0],
      [0, 0.1, 0],
      [0, 0, 0],
    ]);
    expect(ps.range).toBeCloseTo(0.2 * (180 / Math.PI), 6);
    expect(ps.maxShare).toBeCloseTo(0.5, 6);
    const ls = lookSpread({ hips: 0, spine4: 0.1, neck1: 0.2, neck2: 0.2, head: 0.3 }, ['neck1', 'neck2'], ['spine3', 'spine4']);
    expect(ls.neck).toBeCloseTo(0.5, 6);
    expect(ls.upper).toBeCloseTo(0.125, 6);
  });

  it('the eye opening of a 2:1 almond tilted 10 degrees up at the outer corner, and how proud it stands', () => {
    const a = (10 * Math.PI) / 180;
    const pts: Array<{ p: AV3; ex: number }> = [];
    for (let x = -1; x <= 1; x += 0.02)
      for (let y = -1; y <= 1; y += 0.02) {
        if (!eyeShows(x, y, Math.sqrt(Math.max(0, 1 - x * x - y * y)), { w: 1, top: 2, bot: 2, shear: 0, pow: 0.5, lift: 1 }) || x * x + y * y >= 1) continue;
        // Width 0.02, height 0.01; the outward x rotated up by the tilt, in the plane z 0.
        const px = x * 0.01;
        const py = y * 0.005;
        pts.push({ p: [px * Math.cos(a) - py * Math.sin(a), px * Math.sin(a) + py * Math.cos(a), 0], ex: x });
      }
    const o = eyeOpening(pts, [Math.cos(a), Math.sin(a), 0], [-Math.sin(a), Math.cos(a), 0]);
    expect(o.aspect).toBeGreaterThan(1.9);
    expect(o.aspect).toBeLessThan(2.1);
    expect(o.tilt).toBeCloseTo(10, 0);
    // A top lid at the middle leaves the lower half.
    expect(eyeShows(0, 0.5, 0.8, { w: 1, top: 0, bot: 1, shear: 0, pow: 0.5, lift: 1 })).toBe(false);
    expect(eyeShows(0, -0.5, 0.8, { w: 1, top: 0, bot: 1, shear: 0, pow: 0.5, lift: 1 })).toBe(true);
    expect(eyeProud(0.004, [0.003, 0.0035, 0.003])).toBeCloseTo(0.001, 6);
  });

  it('a triangle stretched to twice its length reads 2x', () => {
    const rest = Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const posed = Float32Array.from([0, 0, 0, 2, 0, 0, 0, 1, 0]);
    expect(maxEdgeStretch(rest, posed, [0, 1, 2])).toBeCloseTo(2, 3);
  });
});

describe('the cat anatomy probe on the real looks', () => {
  const T = JSON.parse(readFileSync('harness/verify/cat_anatomy_targets.json', 'utf8')) as { looks: string[]; rows: Array<{ id: string; measure: string; looks?: string[] }> };

  it('the targets file lists every GAME.md Cat anatomy row with a measure and a range', () => {
    const lines = new Set(T.rows.map((r) => (r as unknown as { line: string }).line));
    for (const l of ['Bones', 'Neck', 'Head carriage', 'Trunk', 'Legs', 'Head and face', 'Eyes', 'Walk', 'Run', 'Stalk', 'Turns and looks', 'Budget']) expect(lines.has(l), l).toBe(true);
    for (const r of T.rows) expect(Array.isArray((r as unknown as { range: number[] }).range), r.id).toBe(true);
  });

  it('measures a value for every row on every look it applies to', () => {
    for (const look of ['shiro', 'kit_shiro', 'market', 'tabby'] as const) {
      const rep = catAnatomyReport(look);
      for (const r of T.rows) {
        if (!(r.looks ?? T.looks).includes(look)) continue;
        const v = rep.values[r.measure];
        expect(typeof v === 'number' && Number.isFinite(v), `${look} ${r.id} = ${v}`).toBe(true);
      }
    }
  }, 60000);

  it('is read only and repeatable: the same numbers twice, a still and a gait frame on request', () => {
    const a = catAnatomyReport('shiro').values;
    const b = catAnatomyReport('shiro').values;
    expect(b).toEqual(a);
    const s = catAnatomyCommand({ look: 'shiro', pose: 'stand' }) as { withers: number };
    expect(s.withers).toBeCloseTo(a['withers_height'] as number, 4);
    const g = catAnatomyCommand({ look: 'market', gait: 'walk', phase: 0.25 }) as { neckAngle: number };
    expect(Number.isFinite(g.neckAngle)).toBe(true);
    expect((catAnatomyCommand({ look: 'dog' }) as { error?: string }).error).toBeTruthy();
  }, 60000);
});
