import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { COSMETIC_MAKERS } from './cosmetics';
import { FOIL_TOOTH, haruIncisor, INCISOR } from './cosmeticsCh4';
import { solveGait } from './gait';
import { RatModel } from './ratModel';
import { ratBodyField } from './ratShape';
import { CLIPS } from './clips/library';

/**
 * P5-032: Gonzo's foil tooth on Haru. The cap is one small mesh in the mouth socket; it hides every bit of the incisor it
 * covers that stands out of the fur (the white never shows), sinks no deeper than 2 mm into the gum, and keeps clear of
 * the whisker roots, the nose, the mouth line and the lower jaw: at rest, through the bite (jaw open and shut) and in the
 * run. Points are compared in the fur mesh's frame through the real socket matrix.
 */
describe("Gonzo's foil tooth (P5-032)", () => {
  const m = new RatModel('haru');
  const body = ratBodyField(m.params, m.skeletonDef).body;
  const geo = m.mesh.geometry;
  const bindPos = m.mesh.skeleton.bones.map((b) => b.position.clone());
  const rest = (): void => {
    m.mesh.skeleton.bones.forEach((b, i) => {
      b.quaternion.identity();
      b.position.copy(bindPos[i]!);
    });
    m.object.updateMatrixWorld(true);
    m.mesh.skeleton.update();
  };
  const toothC = haruIncisor(FOIL_TOOTH.side);
  const capC = new THREE.Vector3(toothC[0] + FOIL_TOOTH.side * FOIL_TOOTH.out, toothC[1] - FOIL_TOOTH.down, toothC[2]);
  /** Ellipse value of the cap's round core (< 1 inside); `k` scales the radii. */
  const inCap = (p: THREE.Vector3, k = 1): number => {
    const [rx, ry, rz] = FOIL_TOOTH.r;
    // Cut flat at the crown's top.
    if (p.y > toothC[1] + FOIL_TOOTH.top) return Infinity;
    return ((p.x - capC.x) / (rx * k)) ** 2 + ((p.y - capC.y) / (ry * k)) ** 2 + ((p.z - capC.z) / (rz * k)) ** 2;
  };

  /** Cap vertices in the fur mesh's frame (posed with the skull). */
  const capPoints = (): THREE.Vector3[] => {
    const c = COSMETIC_MAKERS.foilTooth();
    m.setCosmetic('mouth', c);
    m.object.updateMatrixWorld(true);
    const toMesh = m.mesh.matrixWorld.clone().invert();
    const out: THREE.Vector3[] = [];
    c.object.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const pos = mesh.geometry.getAttribute('position');
      const k = toMesh.clone().multiply(mesh.matrixWorld);
      for (let i = 0; i < pos.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(k));
    });
    m.setCosmetic('mouth', null);
    return out;
  };

  /** Rest fur vertices (bind frame) filtered by `keep`; with `posed` they come back skinned by the current pose. */
  const furPoints = (keep: (v: THREE.Vector3, i: number) => boolean, posed = false): THREE.Vector3[] => {
    const p0 = geo.getAttribute('position');
    const out: THREE.Vector3[] = [];
    const v = new THREE.Vector3();
    for (let i = 0; i < p0.count; i++) {
      v.fromBufferAttribute(p0, i);
      if (!keep(v, i)) continue;
      out.push(posed ? m.mesh.getVertexPosition(i, new THREE.Vector3()) : v.clone());
    }
    return out;
  };
  const jawIdx = m.mesh.skeleton.bones.indexOf(m.bone('jaw'));
  const si = geo.getAttribute('skinIndex');
  const sw = geo.getAttribute('skinWeight');
  const jawW = (i: number): number => {
    let w = 0;
    for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === jawIdx) w += sw.getComponent(i, k);
    return w;
  };
  const nearest = (a: THREE.Vector3[], b: THREE.Vector3[]): number => {
    let best = Infinity;
    for (const p of a) for (const q of b) best = Math.min(best, p.distanceToSquared(q));
    return Math.sqrt(best);
  };

  it('is one small mesh with vertex colours on the mouth socket', () => {
    const c = COSMETIC_MAKERS.foilTooth();
    const meshes: THREE.Mesh[] = [];
    c.object.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    expect(meshes.length).toBe(1);
    expect(meshes[0]!.geometry.getAttribute('color')).toBeTruthy();
    expect(meshes[0]!.geometry.getAttribute('position').count).toBeLessThan(2000);
    c.dispose();
  });

  it('covers the incisor the fur mesh draws: every bit of it out of the fur is inside the cap', () => {
    rest();
    const [rx, ry, rz] = INCISOR.r;
    const other = haruIncisor(FOIL_TOOTH.side === 1 ? -1 : 1);
    const inTooth = (v: THREE.Vector3, c: readonly number[], k: number): boolean => ((v.x - c[0]!) / rx) ** 2 + ((v.y - c[1]!) / ry) ** 2 + ((v.z - c[2]!) / rz) ** 2 < k;
    // Its vertices out of the fur, less the few inside the right incisor (the two touch at the midline; those are hidden).
    const yTop = toothC[1] + FOIL_TOOTH.top;
    const all = furPoints((v) => inTooth(v, toothC, 1.02) && !inTooth(v, other, 0.98) && body(v.x, v.y, v.z) > 0.0002);
    // The crown stops just under the mouth line; above it only a sliver of root shows, under that dark line.
    const gum = Math.max(...all.map((p) => p.y));
    expect(gum - yTop, 'root left over the crown').toBeLessThan(0.00075);
    const tooth = all.filter((p) => p.y < yTop - 0.00005);
    expect(tooth.length, 'tooth vertices out of the fur').toBeGreaterThan(20);
    // The cap's round core (the foil only ever crinkles outward of it) must hold every tooth vertex, with 0.1 mm to spare.
    const out = tooth.filter((p) => inCap(p, 0.97) >= 1);
    expect(out.length, out.slice(0, 3).map((p) => p.toArray().map((x) => x.toFixed(4)).join(',')).join(' | ')).toBe(0);
    // The other incisor stays white: its centre is out of the foil (the two teeth touch at the midline).
    expect(inCap(new THREE.Vector3(...other), 1.1)).toBeGreaterThan(1);
  });

  it('sinks at most 2 mm into the gum and hangs below the tooth (a stub that reads from the front)', () => {
    rest();
    const cap = capPoints();
    let deepest = Infinity;
    let lowest = Infinity;
    let front = -Infinity;
    for (const p of cap) {
      deepest = Math.min(deepest, body(p.x, p.y, p.z));
      lowest = Math.min(lowest, p.y);
      front = Math.max(front, p.z);
    }
    expect(-deepest, `deepest ${(deepest * 1000).toFixed(2)} mm`).toBeLessThan(0.002);
    expect(lowest).toBeLessThan(toothC[1] - INCISOR.r[1] - 0.0005);
    expect(front).toBeGreaterThan(toothC[2] + INCISOR.r[2]);
  });

  it('clears the whisker roots, the nose and the mouth line', () => {
    rest();
    const cap = capPoints();
    const lm = m.landmarks;
    const pads = [new THREE.Vector3(...lm.whiskerPad), new THREE.Vector3(-lm.whiskerPad[0], lm.whiskerPad[1], lm.whiskerPad[2])];
    const toPad = nearest(cap, pads);
    expect(toPad, `whisker pad ${(toPad * 1000).toFixed(2)} mm`).toBeGreaterThan(0.003);
    // Only what can be seen can clip: the cap and the face parts where they stand out of the fur (the cap's top runs up
    // into the gum like the tooth's root, and the mouth line is a tube half sunk in the fur).
    const seen = (p: THREE.Vector3): boolean => body(p.x, p.y, p.z) > -0.0001;
    const capOut = cap.filter(seen);
    expect(capOut.length).toBeGreaterThan(cap.length / 2);
    const face = geo.getAttribute('ratFace');
    const part = (code: number): THREE.Vector3[] => furPoints((v, i) => Math.round(face.getX(i)) === code && seen(v));
    for (const [name, code] of [['nose', 3], ['mouth line', 4]] as const) {
      const pts = part(code);
      expect(pts.length, name).toBeGreaterThan(10);
      const near = nearest(capOut, pts);
      expect(near, `${name} ${(near * 1000).toFixed(2)} mm`).toBeGreaterThan(0.00015);
      // And none of its vertices lies inside the cap's outer bound (the squared corners and the crinkle).
      const bad = pts.filter((p) => inCap(p, 1.2) < 1);
      expect(bad.length, bad.map((p) => `${p.toArray().map((x) => (x * 1000).toFixed(2)).join(',')} v${inCap(p).toFixed(2)} b${(body(p.x, p.y, p.z) * 1000).toFixed(2)}`).join(' | ') + ` cap ${capC.toArray().map((x) => (x * 1000).toFixed(2))}`).toBe(0);
    }
  });

  it('the lower jaw never closes into the cap: at rest, through the bite, and in the run', () => {
    const lips = (): THREE.Vector3[] => furPoints((v, i) => jawW(i) > 0.3 && body(v.x, v.y, v.z) > -0.0003, true);
    const rows: string[] = [];
    const problems: string[] = [];
    const check = (label: string): void => {
      m.object.updateMatrixWorld(true);
      m.mesh.skeleton.update();
      const cap = capPoints();
      const jaw = lips();
      const near = nearest(cap, jaw);
      const inside = jaw.filter((p) => {
        // The jaw point in the cap's frame: the cap rides the skull, so compare in the skull's current frame.
        return cap.length > 0 && inCapPosed(p, cap) < 1;
      }).length;
      rows.push(`${label}: ${(near * 1000).toFixed(2)} mm, ${inside} inside`);
      if (near < 0.0003 || inside > 0) problems.push(rows[rows.length - 1]!);
    };
    /** Inside test against the posed cap: its centre and radii from its own vertices (the cap is rigid). */
    const inCapPosed = (p: THREE.Vector3, cap: THREE.Vector3[]): number => {
      const c = cap.reduce((a, q) => a.add(q), new THREE.Vector3()).multiplyScalar(1 / cap.length);
      const r = Math.min(...FOIL_TOOTH.r);
      return p.distanceTo(c) / (r * 1.1);
    };
    rest();
    check('rest');
    // The bite clip's jaw keys (open 0.34, shut 0.03) and a hard shut past rest.
    const biteJaw = CLIPS.bite.keys.map((k) => (k.pose.bones as Record<string, number[] | undefined> | undefined)?.jaw?.[0]).filter((x): x is number => typeof x === 'number');
    expect(biteJaw.length).toBeGreaterThan(1);
    for (const j of [...biteJaw, -0.06]) {
      rest();
      m.bone('jaw').rotation.set(j, 0, 0);
      check(`bite jaw ${j}`);
    }
    for (const phase of [0, 1.6, 3.1, 4.7]) {
      rest();
      m.applyPose(solveGait('run', phase, 0));
      check(`run ${phase}`);
    }
    rest();
    expect(problems, rows.join('\n')).toEqual([]);
  });
});
