import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { torsoFn, type Build } from './body';
import { DEFAULT_STYLE, POSE_KEYS, neutralPose, solveIdle, solveLook, solveRide, type HumanPose, type HumanState } from './gait';
import { BROOM, HUMAN_IDLES, IDLE_ACTS, IDLE_BLOCKING_STATES, IDLE_DURATION, IDLE_FADE_OUT, IdleLayer, IdlePicker, idleAllowedInAi, idleAllowedInBody, type IdleAct, type IdleOutput } from './idleLayer';
import { HUMAN_VARIANTS, type HumanVariantId } from './params';
import { PoseFrames, palmOf } from './poseFk';

const DT = 1 / 60;
const ALL: IdleAct[] = ['wipe', 'scratch', 'sweep', 'cap'];

describe('idle picker (P2B-031)', () => {
  it('is skipped in suspicious, investigate, alert and search; plays in idle, patrol and return', () => {
    expect([...IDLE_BLOCKING_STATES].sort()).toEqual(['alert', 'investigate', 'search', 'suspicious']);
    for (const s of ['suspicious', 'investigate', 'alert', 'search']) expect(idleAllowedInAi(s)).toBe(false);
    for (const s of ['idle', 'patrol', 'return']) expect(idleAllowedInAi(s)).toBe(true);
  });

  it('plays over a standing body only (the cap also on a calm ride)', () => {
    for (const a of ALL) {
      expect(idleAllowedInBody(a, 'idle')).toBe(true);
      expect(idleAllowedInBody(a, 'look')).toBe(true);
      for (const s of ['walk', 'run', 'turn', 'peer', 'reach', 'stomp', 'sit'] as HumanState[]) expect(idleAllowedInBody(a, s)).toBe(false);
      expect(idleAllowedInBody(a, 'ride')).toBe(a === 'cap');
    }
  });

  it('never starts an act while the AI is not calm', () => {
    const p = new IdlePicker(['scratch', 'wipe'], 7);
    for (let i = 0; i < 60 * 30; i++) p.step(DT, () => false);
    expect(p.act).toBeNull();
  });

  it('starts acts after a seeded gap while calm, and a running act fades out within 0.2 s when the state changes', () => {
    const p = new IdlePicker(['scratch', 'wipe'], 7);
    let n = 0;
    while (!p.act && n < 60 * 10) {
      p.step(DT, () => true);
      n++;
    }
    expect(p.act).not.toBeNull();
    expect(p.weight).toBe(1);
    for (let i = 0; i < 30; i++) p.step(DT, () => true);
    // The AI turns suspicious: the act fades and ends within IDLE_FADE_OUT.
    let steps = 0;
    while (p.act && steps < 100) {
      p.step(DT, () => false);
      steps++;
    }
    expect(p.act).toBeNull();
    expect(p.weight).toBe(0);
    expect(steps * DT).toBeLessThanOrEqual(IDLE_FADE_OUT + 1e-9);
    // And no new act starts while it stays blocked.
    for (let i = 0; i < 600; i++) p.step(DT, () => false);
    expect(p.act).toBeNull();
  });

  it('a calm act runs to its own length and the next one waits a gap', () => {
    const p = new IdlePicker(['cap'], 3);
    p.force('cap');
    let steps = 0;
    while (p.act && steps < 1000) {
      p.step(DT, () => true);
      steps++;
    }
    expect(steps * DT).toBeCloseTo(IDLE_DURATION.cap, 1);
    expect(p.gap).toBeGreaterThan(2);
  });

  it('is seeded: the same seed gives the same acts at the same steps, another seed does not', () => {
    const run = (seed: number): string[] => {
      const p = new IdlePicker(['scratch', 'wipe'], seed);
      const out: string[] = [];
      for (let i = 0; i < 60 * 60; i++) {
        const was = p.act;
        p.step(DT, () => true);
        if (p.act && p.act !== was) out.push(`${i}:${p.act}`);
      }
      return out;
    };
    expect(run(11)).toEqual(run(11));
    expect(run(11)).not.toEqual(run(12));
    expect(run(11).length).toBeGreaterThan(4);
  });
});

/** The body builds of outfits.ts (cook, officer, shopkeeper), for the clearance checks. */
const BUILDS: Partial<Record<HumanVariantId, Build>> = {
  night_cook: { sh: 1.16, chest: 1.2, belly: 1.3, waist: 1.22, hip: 1.12, neck: 1.25, arm: 1.38 },
  officer: { sh: 1.14, chest: 1.1, belly: 0, waist: 0.95, hip: 1, neck: 1.1, arm: 1.12 },
  shopkeeper: { sh: 0.86, chest: 0.84, belly: 0, waist: 0.88, hip: 0.92, neck: 0.85, arm: 0.84 },
};

function basePose(id: HumanVariantId, state: HumanState, t: number): HumanPose {
  const v = HUMAN_VARIANTS[id];
  const st = { ...DEFAULT_STYLE, holdL: v.holdL?.pose ?? DEFAULT_STYLE.holdL, holdR: v.holdR?.pose ?? DEFAULT_STYLE.holdR, ...(v.idle ? { idle: v.idle } : {}) };
  const p = neutralPose();
  if (state === 'look') solveLook(p, t, st);
  else if (state === 'ride') solveRide(p, t * 1.2, t, st);
  else solveIdle(p, t, st);
  return p;
}

const ARM_KEYS = new Set(['armL', 'abL', 'elbowL', 'twistL']);
/** The part of each act where the hand holds its place (s). */
const HOLD: Record<IdleAct, [number, number]> = { cap: [0.9, 1.55], scratch: [1.1, 1.95], wipe: [1.65, 3.85], sweep: [0.85, 4.05] };

/** Plays one act from start to end on a standing (or looking around) body; calls `each` with the base and layered pose. */
function play(id: HumanVariantId, act: IdleAct, state: HumanState, each: (t: number, base: HumanPose, p: HumanPose, layer: IdleLayer, out: IdleOutput) => void): void {
  const layer = new IdleLayer(id, 5, id === 'night_cook');
  layer.picker.force(act);
  const counter = act === 'wipe' ? { x: 0.06, y: 0.92, z: 0.335 } : null;
  for (let i = 0; i * DT < IDLE_DURATION[act] - 1e-9; i++) {
    const t = 1 + i * DT;
    const base = basePose(id, state, t);
    const p = { ...base };
    const out = layer.update(DT, p, state, { ok: true, counter });
    each(layer.picker.t, base, p, layer, out);
  }
}

const CASES: Array<{ id: HumanVariantId; act: IdleAct; state: HumanState }> = [
  { id: 'night_cook', act: 'wipe', state: 'look' },
  { id: 'night_cook', act: 'wipe', state: 'idle' },
  { id: 'night_cook', act: 'scratch', state: 'look' },
  { id: 'night_cook', act: 'scratch', state: 'idle' },
  { id: 'shopkeeper', act: 'sweep', state: 'look' },
  { id: 'shopkeeper', act: 'sweep', state: 'idle' },
  { id: 'officer', act: 'cap', state: 'look' },
  { id: 'officer', act: 'cap', state: 'idle' },
  { id: 'officer', act: 'cap', state: 'ride' },
];

describe('idle layer (P2B-031)', () => {
  it('the acts per person', () => {
    expect(IDLE_ACTS.night_cook).toEqual(['wipe', 'scratch']);
    expect(IDLE_ACTS.shopkeeper).toEqual(['sweep']);
    expect(IDLE_ACTS.officer).toEqual(['cap']);
    expect(HUMAN_IDLES.on).toBe(true);
  });

  for (const c of CASES) {
    it(`${c.id} ${c.act} (${c.state}): only the left arm moves, the head, torso, legs and right arm are bit for bit the base pose`, () => {
      let moved = 0;
      play(c.id, c.act, c.state, (_t, base, p) => {
        for (const k of POSE_KEYS) {
          if (ARM_KEYS.has(k)) continue;
          if (p[k] !== base[k]) throw new Error(`${k} changed: ${base[k]} -> ${p[k]}`);
        }
        if (Math.abs(p.armL - base.armL) > 0.05 || Math.abs(p.elbowL - base.elbowL) > 0.05) moved++;
      });
      expect(moved).toBeGreaterThan(30);
    });

    it(`${c.id} ${c.act} (${c.state}): the palm reaches its targets, the arm keeps out of the torso and the hand out of the head`, () => {
      const f = new PoseFrames();
      const b = BUILDS[c.id] as Build;
      const T = torsoFn(b);
      const inv = new THREE.Matrix4();
      const v = new THREE.Vector3();
      let worstErr = 0;
      play(c.id, c.act, c.state, (t, _base, p, layer) => {
        f.update(p);
        // While the act holds (on the cap, the nape, the counter, the broom), the IK puts the palm where the act wants it.
        const [h0, h1] = HOLD[c.act];
        if (t > h0 && t < h1) worstErr = Math.max(worstErr, layer.err);
        // Elbow, mid forearm, wrist and palm against the torso ellipse at their height (in the spine's frame): the bone line of the
        // arm stays out of the torso (a hanging arm's sleeve touches the flank, so the margin is small).
        const pts: Array<[THREE.Matrix4, number, number]> = [
          [f.foreL, 0, 0.012],
          [f.foreL, -0.13, 0.012],
          [f.handL, 0, 0.012],
          [f.handL, -0.065, 0.012],
        ];
        inv.copy(f.spine).invert();
        for (const [k, [m, dy, r]] of pts.entries()) {
          PoseFrames.point(m, 0, dy, 0, v);
          const local = v.clone().applyMatrix4(inv);
          const y = local.y + 1.0;
          if (y < 0.92 || y > 1.45) continue;
          const [rx, rz] = T(y);
          const e = (local.x / (rx + r)) ** 2 + (local.z / (rz + r)) ** 2;
          if (e < 1) throw new Error(`t ${t.toFixed(2)}: arm point ${['elbow', 'forearm', 'wrist', 'palm'][k]} is inside the torso at y ${y.toFixed(3)} (${local.x.toFixed(3)}, ${local.z.toFixed(3)}) e ${e.toFixed(2)}`);
        }
        // The palm keeps out of the skull (the cap and the nape are touched from outside).
        const palm = palmOf(f, 'L', new THREE.Vector3());
        const head = PoseFrames.point(f.head, 0, 0.13, 0.015, new THREE.Vector3());
        const hr = c.id === 'night_cook' ? 0.105 : 0.092;
        if (palm.distanceTo(head) < hr) throw new Error(`t ${t.toFixed(2)}: the palm is inside the head (${palm.distanceTo(head).toFixed(3)} m from its centre)`);
      });
      // In the look around the head turns 1 rad and the shoulders 0.5: the hand follows the cap or the counter within 3 cm.
      expect(worstErr).toBeLessThan(c.state === 'look' ? 0.03 : 0.012);
    });
  }

  it('the towel leaves the hip at the grab, lies flat on the counter while wiping, and is back on the hip at the release', () => {
    const f = new PoseFrames();
    const seen: string[] = [];
    play('night_cook', 'wipe', 'idle', (t, _b, p, _layer, out) => {
      if (t < 0.6 || t >= 4.7) {
        expect(out.towel).toBeNull();
        return;
      }
      expect(out.towel).not.toBeNull();
      f.update(p);
      const world = new THREE.Matrix4().multiplyMatrices(f.coatFL, out.towel as THREE.Matrix4);
      const pos = new THREE.Vector3().setFromMatrixPosition(world);
      if (t > 1.7 && t < 3.8) {
        // Flat on the 0.92 m top: its 1 cm half thickness above it, never under it.
        expect(pos.y).toBeGreaterThan(0.92 + 0.005);
        expect(pos.y).toBeLessThan(0.92 + 0.03);
        expect(pos.z).toBeGreaterThan(0.3);
        seen.push('flat');
      }
    });
    expect(seen.length).toBeGreaterThan(100);
  });

  it('the broom stands from the palm to the floor in front of him, its handle clear of his legs', () => {
    let shown = 0;
    play('shopkeeper', 'sweep', 'look', (_t, _b, _p, _layer, out) => {
      const br = out.broom;
      if (!br) return;
      shown++;
      expect(br.tip.y).toBe(0);
      expect(br.palm.distanceTo(br.tip)).toBeCloseTo(BROOM.length, 3);
      // Every point of the handle under the knees is ahead of the shins and the geta (z > 0.18).
      for (let k = 0; k <= 10; k++) {
        const q = br.palm.clone().lerp(br.tip, k / 10);
        if (q.y < 0.55) expect(q.z).toBeGreaterThan(0.18);
      }
    });
    expect(shown).toBeGreaterThan(200);
  });
});
