import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CatNav } from '../../world/nav/catNav';
import { shiroLabNav, shiroLabSolids, SHIRO_LAB } from '../../world/regions/shiro_lab';
import { CAT_GAITS, catBodyPose, CatGaitClock, emptyPaws, gaitRig, LEGS, type CatGaitName } from './catGait';
import { CatModel } from './catModel';
import { catBoneIndex, rigBone } from './catRig';
import { CAT_SURF, CAT_TRIANGLE_BUDGET_STAND, catShape } from './catShape';
import { CatWalker } from './catWalker';
import { CAT_SPEED } from './catMover';
import { boxOccluder } from './catReach';
import { emptyCatPose, idleGlance, LOOK_NECK, LOOK_UPPER } from './catPoses';

const DT = 1 / 60;
const nav = new CatNav(shiroLabNav(), boxOccluder(shiroLabSolids()));

/** World toe of a leg from the posed bones. */
function toe(m: CatModel, leg: 'LF' | 'RF' | 'LH' | 'RH'): THREE.Vector3 {
  const bone = m.bone(leg[1] === 'F' ? `wrist${leg[0]}` : `hock${leg[0]}`);
  const bh = rigBone(m.look.rig, bone.name.slice(4)).head;
  const t = m.look.rig.toes[leg];
  return new THREE.Vector3(t[0] - bh[0], t[1] - bh[1], t[2] - bh[2]).applyMatrix4(bone.matrixWorld);
}

describe('Shiro and the kitten (P4-008): looks and budget', () => {
  it('stand under 40k triangles in 3 draw calls; the tabby is unchanged', () => {
    for (const look of ['shiro', 'kit_shiro'] as const) {
      const m = new CatModel({ look, shadow: false });
      const s = m.stats();
      expect(s.drawCalls).toBe(3);
      expect(s.triangles).toBeLessThanOrEqual(CAT_TRIANGLE_BUDGET_STAND);
      m.dispose();
    }
    expect(catShape('tabby').triangles).toBe(28074);
    expect(catShape('tabby').surf.every((v) => v === 0)).toBe(true);
  });

  it('Shiro wears a red collar and a brass bell stuffed with paper, has a bobbed tail and one notched ear; plain white', () => {
    const s = catShape('shiro');
    const has = (k: number): boolean => s.surf.some((v) => v === k);
    expect(has(CAT_SURF.leather) && has(CAT_SURF.brass) && has(CAT_SURF.paper)).toBe(true);
    expect(s.bell).not.toBeNull();
    // No tabby stripes anywhere.
    for (let v = 0; v < s.tabby.length / 5; v++) expect(s.tabby[v * 5 + 4]).toBe(0);
    // The bob: the tail ends within 12 cm of the rump.
    const rig = catShape('shiro');
    // P6-073: a short kinked bobtail with its fur tuft, still well short of the market cat's long tail.
    expect(rig.bounds.min[2]).toBeGreaterThan(-0.38);
    // The notch: his left ear (+x) has fewer vertices than the mirror of his right.
    let left = 0;
    let right = 0;
    const earL = catBoneIndex('earL');
    for (let v = 0; v < s.positions.length / 3; v++) {
      const b = s.skinIndex[v * 4] as number;
      if (s.skinWeight[v * 4] !== 1) continue;
      if (b === earL) left++;
      if (b === earL + 1) right++;
    }
    expect(left).toBeLessThan(right);
    // The kitten: a bell on a string, no paper.
    const k = catShape('kit_shiro');
    expect(k.surf.some((v) => v === CAT_SURF.leather)).toBe(true);
    expect(k.surf.some((v) => v === CAT_SURF.paper)).toBe(false);
  });
});

describe('the moving cat body (P4-008): gaits on leg IK', () => {
  it('in every gait a planted paw stays exactly where it was put, on the floor, and the IK always reaches it', () => {
    const m = new CatModel({ look: 'shiro', shadow: false });
    const G = gaitRig(m.look.rig);
    const pose = emptyCatPose();
    for (const [gait, v] of [['walk', 1.0], ['stalk', 0.45], ['run', 3.2]] as Array<[CatGaitName, number]>) {
      const clock = new CatGaitClock();
      const last: Record<string, THREE.Vector3 | null> = { LF: null, RF: null, LH: null, RH: null };
      let slip = 0;
      let lift = 0;
      let miss = 0;
      for (let k = 0; k < 150; k++) {
        clock.advance(v * DT, v, 1);
        const paws = emptyPaws();
        const w = { walk: gait === 'walk' ? 1 : 0, stalk: gait === 'stalk' ? 1 : 0, run: gait === 'run' ? 1 : 0 };
        catBodyPose(G, { mode: 'move', t: 0, speed: v, weights: w, phases: clock.phase, vy: 0, jump: null, narrow: 0, turn: 0, life: k * DT, seed: 1, scale: 1, pupil: 1, look: null }, pose, paws);
        m.object.position.set(0, 0, v * DT * (k + 1));
        m.apply(pose);
        m.object.updateMatrixWorld(true);
        for (const id of LEGS) {
          if (!paws[id].stance) {
            last[id] = null;
            continue;
          }
          miss = Math.max(miss, paws[id].miss);
          const p = toe(m, id);
          lift = Math.max(lift, Math.abs(p.y - (m.look.rig.toes[id][1] as number)));
          const l = last[id];
          if (l) slip = Math.max(slip, Math.hypot(p.x - l.x, p.z - l.z));
          last[id] = p;
        }
      }
      expect(slip, `${gait} slip`).toBeLessThan(0.0005);
      expect(lift, `${gait} planted paw off the floor`).toBeLessThan(0.0005);
      expect(miss, `${gait} IK miss`).toBeLessThan(0.0005);
    }
    m.dispose();
  });

  it('no vertex of the posed mesh goes under the floor while it walks, stalks or runs (CPU skinned)', () => {
    const w = new CatWalker({ id: 's', look: 'shiro', at: [SHIRO_LAB.lane.x0, 0, SHIRO_LAB.lane.z], yaw: Math.PI / 2 }, () => nav, null);
    const v = new THREE.Vector3();
    for (const gait of ['walk', 'stalk', 'run'] as const) {
      for (const t of [1.0, 1.13, 1.27, 1.41]) {
        w.stage([SHIRO_LAB.lane.x0, 0, SHIRO_LAB.lane.z], Math.PI / 2, [SHIRO_LAB.lane.x1, 0, SHIRO_LAB.lane.z], gait, t);
        w.sync(1);
        w.object.updateMatrixWorld(true);
        const mesh = w.model.mesh;
        mesh.skeleton.update();
        let low = Infinity;
        const n = mesh.geometry.getAttribute('position').count;
        for (let i = 0; i < n; i += 3) {
          mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
          low = Math.min(low, v.y);
        }
        expect(low, `${gait} at ${t}`).toBeGreaterThan(-0.004);
      }
    }
    w.dispose();
  });
});

describe('P6-066/P6-076 pinned speeds and the landing', () => {
  it('pins CAT_SPEED and the CAT_GAITS stride lengths to their old values: the rework only changes the look', () => {
    expect(CAT_SPEED.walk).toBe(1.0);
    expect(CAT_SPEED.run).toBe(3.2);
    expect(CAT_SPEED.stalk).toBe(0.45);
    const stride = (g: CatGaitName, v: number): number => +CAT_GAITS[g].stride(v).toFixed(4);
    expect(stride('walk', 0.2)).toBe(0.22);
    expect(stride('walk', 1.0)).toBe(0.38);
    expect(stride('walk', 2.0)).toBe(0.46);
    expect(stride('stalk', 0.45)).toBe(0.241);
    expect(stride('stalk', 1.0)).toBe(0.34);
    expect(stride('run', 1.0)).toBe(0.59);
    expect(stride('run', 3.2)).toBe(0.898);
    expect(stride('run', 5.0)).toBe(0.9);
    expect(CAT_GAITS.walk.duty).toBe(0.64);
    expect(CAT_GAITS.stalk.duty).toBe(0.74);
    expect(CAT_GAITS.run.duty).toBe(0.27);
  });

  it('the standing idle breathes, shifts its weight and looks round on the neck every few seconds; the look spreads over neck and upper spine', () => {
    let glance = 0;
    for (let t = 0; t < 30; t += 0.1) glance = Math.max(glance, Math.abs(idleGlance(t, 1).yaw));
    expect(glance).toBeGreaterThan(0.3);
    // Off the windows the head is still (t 0 is never inside one); repeatable.
    expect(idleGlance(0, 0).yaw).toBe(0);
    expect(idleGlance(7.3, 2)).toEqual(idleGlance(7.3, 2));
    expect(LOOK_NECK).toBeGreaterThanOrEqual(0.5);
    expect(LOOK_UPPER).toBeGreaterThanOrEqual(0.1);
    // The weight shift moves the body over the planted paws, and the paws stay where they were: the IK reaches.
    const G = gaitRig(new CatModel({ look: 'shiro', shadow: false }).look.rig);
    const base = { mode: 'stand' as const, t: 1, speed: 0, weights: { walk: 0, stalk: 0, run: 0 }, phases: { walk: 0, stalk: 0, run: 0 }, vy: 0, jump: null, narrow: 0, turn: 0, seed: 1, scale: 1, pupil: 1, look: null };
    const paws = emptyPaws();
    const a = catBodyPose(G, { ...base, life: 2 }, emptyCatPose(), paws);
    for (const id of LEGS) expect(paws[id].miss).toBeLessThan(0.0005);
    const b = catBodyPose(G, { ...base, life: 9 }, emptyCatPose(), paws);
    expect(Math.abs(a.rootPos[0] - b.rootPos[0]) + Math.abs(a.rootPos[2] - b.rootPos[2])).toBeGreaterThan(0.002);
  });

  it('landing: the planted paws do not slip and no vertex goes under the floor (CPU skinned)', () => {
    const m = new CatModel({ look: 'shiro', shadow: false });
    const G = gaitRig(m.look.rig);
    const pose = emptyCatPose();
    const paws = emptyPaws();
    const v = new THREE.Vector3();
    const last: Record<string, THREE.Vector3 | null> = { LF: null, RF: null, LH: null, RH: null };
    let slip = 0;
    let low = Infinity;
    const N = 12;
    for (let k = 0; k <= N; k++) {
      catBodyPose(G, { mode: 'land', t: k / N, speed: 0.2, weights: { walk: 0, stalk: 0, run: 0 }, phases: { walk: 0, stalk: 0, run: 0 }, vy: 0, jump: { kind: 'leap', rise: 0, dist: 1.2 }, narrow: 0, turn: 0, life: 0, seed: 1, scale: 1, pupil: 1, look: null }, pose, paws);
      m.apply(pose);
      m.object.updateMatrixWorld(true);
      const mesh = m.mesh;
      mesh.skeleton.update();
      const n = mesh.geometry.getAttribute('position').count;
      for (let i = 0; i < n; i += 5) {
        mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
        low = Math.min(low, v.y);
      }
      for (const id of LEGS) {
        if (!paws[id].stance) {
          last[id] = null;
          continue;
        }
        const p = toe(m, id);
        const l = last[id];
        if (l) slip = Math.max(slip, Math.hypot(p.x - l.x, p.z - l.z));
        last[id] = p;
      }
    }
    expect(slip, 'landing slip').toBeLessThan(0.0005);
    expect(low, 'landing vertex under floor').toBeGreaterThan(-0.004);
    m.dispose();
  });
});

describe('the mover on the cat nav (P4-008)', () => {
  const walker = (at: [number, number, number], yaw: number): CatWalker => new CatWalker({ id: 's', look: 'shiro', at, yaw }, () => nav, null);
  const run = (w: CatWalker, max = 15): void => {
    for (let k = 0; k < max / DT && (w.mover.busy || k < 2); k++) w.step(DT);
  };

  it('runs at 3.2 m/s on a straight and stops at the goal', () => {
    const w = walker([SHIRO_LAB.lane.x0, 0, SHIRO_LAB.lane.z], Math.PI / 2);
    w.go([SHIRO_LAB.lane.x1, 0, SHIRO_LAB.lane.z], 'run');
    let t = 0;
    let t0 = -1;
    let x0 = 0;
    let speed = 0;
    for (let k = 0; k < 600 && w.mover.busy; k++) {
      w.step(DT);
      t += DT;
      const x = w.pos[0];
      if (t0 < 0 && x >= -2) {
        t0 = t;
        x0 = x;
      }
      if (t0 >= 0 && x >= 2 && speed === 0) speed = (x - x0) / (t - t0);
    }
    expect(speed).toBeGreaterThan(3.15);
    expect(speed).toBeLessThan(3.25);
    expect(w.pos[0]).toBeCloseTo(SHIRO_LAB.lane.x1, 3);
  });

  it('walks at 1.0 m/s and stalks at 0.45 m/s', () => {
    for (const [gait, want] of [['walk', 1.0], ['stalk', 0.45]] as const) {
      const w = walker([SHIRO_LAB.lane.x0, 0, SHIRO_LAB.lane.z], Math.PI / 2);
      w.go([SHIRO_LAB.lane.x1, 0, SHIRO_LAB.lane.z], gait);
      for (let k = 0; k < 4 / DT; k++) w.step(DT);
      expect(w.info().speed).toBeCloseTo(want, 2);
    }
  });

  it('leaps the 1.6 m gap on an arc that never dips under the tops and lands on gap_2', () => {
    const g1 = SHIRO_LAB.gaps[0] as { min: readonly number[]; max: readonly number[] };
    const g2 = SHIRO_LAB.gaps[1] as { min: readonly number[]; max: readonly number[] };
    const w = walker([((g1.min[0] as number) + (g1.max[0] as number)) / 2, 1, 1.7], Math.PI / 2);
    w.go([((g2.min[0] as number) + (g2.max[0] as number)) / 2, 1, 1.7], 'walk');
    let low = Infinity;
    for (let k = 0; k < 8 / DT && w.mover.busy; k++) {
      w.step(DT);
      if (w.info().mode === 'air') low = Math.min(low, w.pos[1]);
    }
    const i = w.info();
    expect(i.flown.map((f) => f.kind)).toEqual(['leap']);
    expect(i.surface).toBe('gap_2');
    expect(low).toBeGreaterThanOrEqual(0.999);
  });

  it('a jump up crouches first, a landing settles, then it walks on; an order with no route leaves it standing', () => {
    const w = walker([-2.3, 0, -1.7], 0);
    const p = w.go([-2.3, 1, -0.6], 'walk');
    expect(p.found).toBe(true);
    const modes: string[] = [];
    for (let k = 0; k < 8 / DT && w.mover.busy; k++) {
      w.step(DT);
      const m = w.info().mode;
      if (modes.at(-1) !== m) modes.push(m);
    }
    expect(modes).toEqual(expect.arrayContaining(['prep', 'air', 'land']));
    expect(modes.indexOf('prep')).toBeLessThan(modes.indexOf('air'));
    expect(w.pos[1]).toBeCloseTo(1, 3);
    const none = w.go([2.5, SHIRO_LAB.perch.h, -0.6], 'run');
    expect(none.found).toBe(false);
    const at = [...w.pos];
    run(w, 1);
    expect(w.pos).toEqual(at);
  });

  it('staging is repeatable: the same stage poses the same cat', () => {
    const a = walker([0, 0, 0], 0);
    const b = walker([0, 0, 0], 0);
    a.stage([SHIRO_LAB.lane.x0, 0, SHIRO_LAB.lane.z], Math.PI / 2, [SHIRO_LAB.lane.x1, 0, SHIRO_LAB.lane.z], 'run', 1.234);
    b.stage([SHIRO_LAB.lane.x0, 0, SHIRO_LAB.lane.z], Math.PI / 2, [SHIRO_LAB.lane.x1, 0, SHIRO_LAB.lane.z], 'run', 1.234);
    expect(a.info().pos).toEqual(b.info().pos);
    a.sync(1);
    b.sync(1);
    const ra = a.model.bone('thighL').rotation;
    const rb = b.model.bone('thighL').rotation;
    expect([ra.x, ra.y, ra.z]).toEqual([rb.x, rb.y, rb.z]);
  });
});

describe('the pin (P4-035, CH3_end)', () => {
  it('puts a fore paw on a point ahead of the chest, eased in and out, the other paws staying on the floor', () => {
    const at: [number, number, number] = [SHIRO_LAB.lane.x0, 0, SHIRO_LAB.lane.z];
    const w = new CatWalker({ id: 'p', look: 'shiro', at, yaw: Math.PI / 2 }, () => nav, null);
    // Haru's back 27 cm ahead of the cat's feet, 4 cm to its right (+z when facing +x), 11.5 cm up.
    const pin: [number, number, number] = [at[0] + 0.275, 0.115, at[2] + 0.04];
    w.pin = { leg: 'RF', at: pin };
    for (let i = 0; i < 6; i++) w.step(DT);
    expect(w.pinWeight).toBeGreaterThan(0.1);
    expect(w.pinWeight).toBeLessThan(1);
    for (let i = 0; i < 60; i++) w.step(DT);
    expect(w.pinWeight).toBe(1);
    expect(w.info().pin).toBe(1);
    w.sync(1);
    w.object.updateMatrixWorld(true);
    const rf = toe(w.model, 'RF');
    expect(rf.distanceTo(new THREE.Vector3(...pin))).toBeLessThan(0.025);
    for (const leg of ['LF', 'LH', 'RH'] as const) expect(Math.abs(toe(w.model, leg).y), leg).toBeLessThan(0.02);
    // Lifted: the paw comes back down to the floor.
    w.pin = null;
    for (let i = 0; i < 40; i++) w.step(DT);
    expect(w.pinWeight).toBe(0);
    w.sync(1);
    w.object.updateMatrixWorld(true);
    expect(Math.abs(toe(w.model, 'RF').y)).toBeLessThan(0.02);
    w.dispose();
  });
});
