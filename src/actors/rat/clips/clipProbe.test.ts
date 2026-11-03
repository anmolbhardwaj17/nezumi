import { describe, expect, it } from 'vitest';
import { solveGait } from '../gait';
import { RatModel } from '../ratModel';
import { CLIP_NAMES, CLIPS, LAB_LEDGE, LAB_LEDGE_FACE, WHEEL_TURN } from './library';
import { bindClip, groundedAt, sampleClip } from './pose';
import * as THREE from 'three';
import { cordThroughPaws, noseToRump, pawsOnRim, probePose, propClearance, type WheelShape } from './probe';
import { BonePose, gaitToBones } from './rig';
import { cordBelowPaws } from '../../player/swing';
import { rivalParams } from '../../dobu/rival';
import type { ClipDef } from './types';

/** GAME.md "No interpenetration": limbs no deeper than 3 mm into the torso, paws no deeper than 2 mm under the floor. */
const TORSO_MAX = 0.003;
const GROUND_MAX = 0.002;
/** The fur of the body and head stays out of the floor in grounded clip frames too (a roll, a splat, the rump when reared). */
const BODY_MAX = 0.0035;
const SAMPLES = 30;
/** P5-094: the takedown lie of the Dobu-kai grunts (lying on the floor the whole way, checked in every frame). */
const SLUMPS: readonly string[] = ['slump', 'slump_left', 'slump_stir', 'slump_stir_left'];

/** The clip at full weight over the standing gait (masked out groups keep the gait), as the model would show it. */
function poseAt(m: RatModel, name: (typeof CLIP_NAMES)[number], t: number): void {
  const def = CLIPS[name];
  const c = bindClip(def, m.rigInfo);
  const base = gaitToBones(solveGait('idle', 0, 0), new BonePose(m.rigInfo));
  const s = sampleClip(c, t, new BonePose(m.rigInfo));
  if (c.additive) base.add(s, { body: 1, head: 1, tail: 1 });
  else base.blend(s, { body: def.mask?.body ?? 1, head: def.mask?.head ?? 1, tail: def.mask?.tail ?? 1 });
  m.writeBones(base);
}

describe('clip poses keep the body whole (P2-053)', () => {
  for (const variant of ['haru', 'gonzo'] as const) {
    it(`${variant}: in 30 frames of every clip the limbs stay out of the torso and grounded paws stay on the floor`, () => {
      const m = new RatModel(variant);
      const problems: string[] = [];
      for (const name of CLIP_NAMES) {
        // Gonzo never plays the grunts' slump: he lies with his own lifted lie (gonzo_stun, gonzo_fall) for his belly.
        if (variant === 'gonzo' && SLUMPS.includes(name)) continue;
        const c = bindClip(CLIPS[name], m.rigInfo);
        for (let k = 0; k < SAMPLES; k++) {
          const t = (c.duration * k) / (SAMPLES - 1);
          poseAt(m, name, t);
          const p = probePose(m);
          const sc = m.params.scale;
          if (p.torsoDepth > TORSO_MAX * sc) problems.push(`${name} t ${t.toFixed(3)}: ${p.worst} ${(p.torsoDepth * 1000).toFixed(1)} mm into the torso`);
          if (groundedAt(CLIPS[name], t)) {
            if (p.groundMin < -GROUND_MAX * sc) problems.push(`${name} t ${t.toFixed(3)}: ${p.groundPart} ${(-p.groundMin * 1000).toFixed(1)} mm under the floor`);
            if (p.bodyMin < -BODY_MAX * sc) problems.push(`${name} t ${t.toFixed(3)}: body ${(-p.bodyMin * 1000).toFixed(1)} mm under the floor`);
          }
        }
      }
      m.dispose();
      expect(problems).toEqual([]);
    });
  }

  it('land_roll curls into a ball: nose to rump at mid roll is 60% of standing or less, on Haru and Gonzo', () => {
    for (const variant of ['haru', 'gonzo'] as const) {
      const m = new RatModel(variant);
      m.applyPose(solveGait('idle', 0, 0));
      const stand = noseToRump(m);
      const c = bindClip(CLIPS.land_roll, m.rigInfo);
      const mids: string[] = [];
      for (const t of [0.13, 0.16, 0.19]) {
        poseAt(m, 'land_roll', t);
        const d = noseToRump(m);
        mids.push(`${t}: ${(d / stand).toFixed(2)}`);
        expect(d / stand, `${variant} at ${t} s (${mids.join(', ')})`).toBeLessThanOrEqual(0.6);
      }
      expect(c.duration).toBeGreaterThan(0.25);
      m.dispose();
    }
  });

  it('the probe sees a paw pushed into the chest and a paw under the floor', () => {
    const m = new RatModel('haru');
    const p = solveGait('idle', 0, 0);
    // Front legs swung far back and folded up into the chest; body dropped 2 cm so the paws sink.
    p.flUp = 1.6;
    p.flLow = -2.4;
    p.bob = -0.02;
    m.applyPose(p);
    const r = probePose(m);
    expect(r.torsoDepth).toBeGreaterThan(TORSO_MAX);
    expect(r.groundMin).toBeLessThan(-GROUND_MAX);
    m.applyPose(solveGait('idle', 0, 0));
    const ok = probePose(m);
    expect(ok.torsoDepth).toBeLessThanOrEqual(TORSO_MAX);
    expect(ok.groundMin).toBeGreaterThan(-GROUND_MAX);
    m.dispose();
  });
});

/**
 * P5-094: the slump (a grunt taken down at the nape) lay its loose down side hind leg 18 to 22 mm into the floor and the
 * flank 8 to 10 mm, and the probe only looked at its first 0.2 s. Now the whole roll and the held lie and the stir loop are
 * checked on every rival look (and Haru): paws no deeper than 2 mm, the body no deeper than 3.5 mm (times the rat's scale).
 */
describe('the slump lie stays out of the floor (P5-094)', () => {
  const looks = [...(['grunt', 'thief', 'sentry'] as const).map((k) => [k, rivalParams(k)] as const), ['haru', 'haru'] as const];
  const probeLie = (m: RatModel, def: ClipDef, frames: number): string[] => {
    const c = bindClip(def, m.rigInfo);
    const problems: string[] = [];
    for (let k = 0; k < frames; k++) {
      const t = (c.duration * k) / (frames - 1);
      const base = gaitToBones(solveGait('idle', 0, 0), new BonePose(m.rigInfo));
      base.blend(sampleClip(c, t, new BonePose(m.rigInfo)), { body: 1, head: 1, tail: 1 });
      m.writeBones(base);
      const p = probePose(m);
      const sc = m.params.scale;
      if (p.groundMin < -GROUND_MAX * sc) problems.push(`${def.name} t ${t.toFixed(3)}: ${p.groundPart} ${(-p.groundMin * 1000).toFixed(1)} mm under the floor`);
      if (p.bodyMin < -BODY_MAX * sc) problems.push(`${def.name} t ${t.toFixed(3)}: body ${(-p.bodyMin * 1000).toFixed(1)} mm under the floor`);
      if (p.torsoDepth > TORSO_MAX * sc) problems.push(`${def.name} t ${t.toFixed(3)}: ${p.worst} ${(p.torsoDepth * 1000).toFixed(1)} mm into the torso`);
    }
    return problems;
  };
  for (const [id, look] of looks) {
    it(`${id}: 60 frames of each slump clip keep the paws and the body out of the floor`, () => {
      const m = new RatModel(look);
      const problems = SLUMPS.flatMap((n) => {
        expect(groundedAt(CLIPS[n as keyof typeof CLIPS], CLIPS[n as keyof typeof CLIPS].keys.at(-1)?.t ?? 0)).toBe(true);
        return probeLie(m, CLIPS[n as keyof typeof CLIPS], 60);
      });
      m.dispose();
      expect(problems).toEqual([]);
    });
  }
  it('the check fails the held lie dropped 1 cm (a grunt sunk into the floor)', () => {
    const m = new RatModel(rivalParams('grunt'));
    const sunk: ClipDef = { ...CLIPS.slump_stir, keys: CLIPS.slump_stir.keys.map((k) => ({ ...k, pose: { ...k.pose, offset: [0, (k.pose.offset?.[1] ?? 0) - 0.01, 0] } })) };
    const problems = probeLie(m, sunk, 8);
    m.dispose();
    expect(problems.some((p) => p.includes('body'))).toBe(true);
  });
});

/**
 * P2-084: the swing clip hugs a cord that runs from the pendulum pivot down through the front paws (the lab's cord). The
 * snout and skull stay 5 mm off it in every frame and the trunk sinks no more than 1 mm into it (the cord does not scale
 * with the rat, so neither do the limits); a head pitched into the cord fails.
 */
describe('props stay clear of the head and body (P2-084)', () => {
  /** Same limits as rat_clip_seq.js (the props do not scale with the rat): head 5 mm off, trunk 1 mm into it at most. */
  const CORD_HEAD = 0.005;
  const CORD_BODY = -0.001;
  const swingCord = (m: RatModel): ReturnType<typeof cordThroughPaws> => {
    const piv = CLIPS.swing.lab?.pendulum?.pivot ?? [0.42, 0.03];
    // The lab swings the whole rat about the pivot, so in the rat's own frame the pivot sits still above the feet.
    return cordThroughPaws(m, new THREE.Vector3(0, piv[0], piv[1]).multiplyScalar(1));
  };
  for (const variant of ['haru', 'gonzo', 'kobu'] as const) {
    it(`${variant}: in 60 frames of the swing the cord stays 5 mm off the head and out of the trunk`, () => {
      const m = new RatModel(variant);
      const c = bindClip(CLIPS.swing, m.rigInfo);
      const rows: string[] = [];
      const problems: string[] = [];
      let minHead = Infinity;
      for (let k = 0; k < 60; k++) {
        const t = (c.duration * k) / 59;
        poseAt(m, 'swing', t);
        const r = propClearance(m, swingCord(m));
        minHead = Math.min(minHead, r.head);
        rows.push(`t ${t.toFixed(2)}: head ${(r.head * 1000).toFixed(1)} mm body ${(r.body * 1000).toFixed(1)} mm`);
        if (r.head < CORD_HEAD) problems.push(`t ${t.toFixed(2)}: cord ${(r.head * 1000).toFixed(1)} mm from the head (rest ${r.headRest.map((x) => x.toFixed(3))})`);
        if (r.body < CORD_BODY) problems.push(`t ${t.toFixed(2)}: cord ${(-r.body * 1000).toFixed(1)} mm into the trunk (rest ${r.bodyRest.map((x) => x.toFixed(3))})`);
      }
      m.dispose();
      expect(problems, rows.join('\n')).toEqual([]);
      expect(minHead).toBeGreaterThanOrEqual(CORD_HEAD);
    });
  }

  // P2-063: the game draws the held cord on down from the paws to the hind feet (`cordBelowPaws`): that part stays out of
  // the trunk (with room: 2 mm) and off the head in every frame too.
  for (const variant of ['haru', 'gonzo', 'kobu'] as const) {
    it(`${variant}: the cord below the paws (to the hind feet) stays out of the trunk in 60 frames of the swing`, () => {
      const m = new RatModel(variant);
      const c = bindClip(CLIPS.swing, m.rigInfo);
      const problems: string[] = [];
      for (let k = 0; k < 60; k++) {
        const t = (c.duration * k) / 59;
        poseAt(m, 'swing', t);
        m.object.updateMatrixWorld(true);
        const at = (n: string): THREE.Vector3 => m.object.worldToLocal(m.bone(n).getWorldPosition(new THREE.Vector3()));
        const paws = at('pawL').add(at('pawR')).multiplyScalar(0.5);
        const toes = at('toesL').add(at('toesR')).multiplyScalar(0.5);
        const lo = cordBelowPaws([paws.x, paws.y, paws.z], [toes.x, toes.y, toes.z], m.params.scale);
        const a = m.object.localToWorld(new THREE.Vector3(...lo));
        const r = propClearance(m, { kind: 'cord', a, b: m.object.localToWorld(paws.clone()), radius: 0.003 });
        if (r.body < 0.002) problems.push(`t ${t.toFixed(2)}: lower cord ${(r.body * 1000).toFixed(1)} mm from the trunk`);
        if (r.head < CORD_HEAD) problems.push(`t ${t.toFixed(2)}: lower cord ${(r.head * 1000).toFixed(1)} mm from the head`);
      }
      m.dispose();
      expect(problems).toEqual([]);
    });
  }

  it('the check fails a deliberately bad pose: the old forward peak (head on the cord line, back curled 0.55)', () => {
    const m = new RatModel('haru');
    const bad = {
      ...CLIPS.swing,
      keys: CLIPS.swing.keys.map((k, i) => ({ ...k, pose: { ...k.pose, bones: { ...k.pose.bones, head: [-0.25, 0, 0] as [number, number, number], ...(i === 1 ? { spine: [0.55, 0, 0] as [number, number, number] } : {}) } } })),
    };
    const c = bindClip(bad, m.rigInfo);
    const base = gaitToBones(solveGait('idle', 0, 0), new BonePose(m.rigInfo));
    base.blend(sampleClip(c, 0.3, new BonePose(m.rigInfo)), { body: 1, head: 1, tail: 1 });
    m.writeBones(base);
    const r = propClearance(m, swingCord(m));
    m.dispose();
    expect(r.head).toBeLessThan(CORD_HEAD);
  });

  for (const variant of ['haru', 'gonzo'] as const) {
    it(`${variant}: ledge_hang and pull_up keep the head 5 mm off the ledge and the chest out of its front edge`, () => {
      const m = new RatModel(variant);
      const problems: string[] = [];
      const rows: string[] = [];
      const face = LAB_LEDGE_FACE * m.params.scale;
      for (const name of ['ledge_hang', 'pull_up'] as const) {
        const def = CLIPS[name];
        const c = bindClip(def, m.rigInfo);
        for (let k = 0; k < 35; k++) {
          const t = (c.duration * k) / 34;
          poseAt(m, name, t);
          // The lab's ledge in the rat's feet frame: top LAB_LEDGE above the lab floor, front face `face` ahead of the feet.
          const f = def.lab?.feet?.(t) ?? [0, 0, 0];
          const box = new THREE.Box3(new THREE.Vector3(-0.25, -f[1], face - f[2]), new THREE.Vector3(0.25, LAB_LEDGE - f[1], face + 0.36 - f[2]));
          const r = propClearance(m, { kind: 'ledge', box });
          rows.push(`${name} t ${t.toFixed(3)}: head ${(r.head * 1000).toFixed(1)} body ${(r.body * 1000).toFixed(1)}`);
          if (r.head < CORD_HEAD) problems.push(`${name} t ${t.toFixed(3)}: ledge ${(r.head * 1000).toFixed(1)} mm from the head`);
          if (r.body < CORD_BODY) problems.push(`${name} t ${t.toFixed(3)}: ledge ${(-r.body * 1000).toFixed(1)} mm into the trunk`);
        }
      }
      m.dispose();
      expect(problems, rows.join('\n')).toEqual([]);
    });
  }

  it('a ledge box through the chest reads as negative body clearance', () => {
    const m = new RatModel('haru');
    m.applyPose(solveGait('idle', 0, 0));
    const box = new THREE.Box3(new THREE.Vector3(-0.1, 0, 0.0), new THREE.Vector3(0.1, 0.04, 0.3));
    const r = propClearance(m, { kind: 'ledge', box });
    m.dispose();
    expect(r.body).toBeLessThan(0);
    expect(r.head).toBeLessThan(0);
  });
});

/**
 * P5-096: Haru turning a valve wheel (`wheel_turn`, the arena's valves). The lab's wheel in the feet frame (`WHEEL_TURN`): in
 * 60 frames of the loop the head stays 3 mm off the wheel (rim, spokes and hub), the trunk 2 mm, no hand goes into the
 * spokes' disc or the hub, a gripping paw lies on the rim (its closest hand vertex between 3.5 mm into the enamel and 2.5 mm
 * off it) and at least one paw grips in every frame (one lets go at a time to re-grip). Both grip at the loop's ends.
 */
describe('the wheel turn keeps the paws on the rim and the head off the wheel (P5-096)', () => {
  const W = WHEEL_TURN;
  const wheelAt = (dz = 0): WheelShape => ({ kind: 'wheel', centre: new THREE.Vector3(0, W.hubY, W.z + dz), axis: new THREE.Vector3(0, 0, 1), radius: W.radius, tube: W.tube, spoke: W.spoke, hub: W.hub });
  const RIM_IN = -0.0035;
  const RIM_OFF = 0.0025;
  const on = (d: number): boolean => d >= RIM_IN && d <= RIM_OFF;
  const probeTurn = (m: RatModel, wheel: WheelShape, frames: number): { problems: string[]; rows: string[] } => {
    const c = bindClip(CLIPS.wheel_turn, m.rigInfo);
    const problems: string[] = [];
    const rows: string[] = [];
    for (let k = 0; k < frames; k++) {
      const t = (c.duration * k) / (frames - 1);
      poseAt(m, 'wheel_turn', t);
      const cl = propClearance(m, wheel);
      const r = pawsOnRim(m, wheel);
      const mm = (x: number): string => (x * 1000).toFixed(1);
      rows.push(`t ${t.toFixed(2)}: head ${mm(cl.head)} body ${mm(cl.body)} paws ${mm(r.L)} ${mm(r.R)} through ${mm(r.through)}`);
      if (cl.head < 0.003) problems.push(`t ${t.toFixed(2)}: the wheel ${mm(cl.head)} mm from the head`);
      if (cl.body < 0.002) problems.push(`t ${t.toFixed(2)}: the wheel ${mm(cl.body)} mm from the trunk`);
      if (r.through < -0.001) problems.push(`t ${t.toFixed(2)}: a hand ${mm(-r.through)} mm into the spokes or hub`);
      if (Math.min(r.L, r.R) < RIM_IN) problems.push(`t ${t.toFixed(2)}: a paw ${mm(-Math.min(r.L, r.R))} mm into the rim`);
      if (!on(r.L) && !on(r.R)) problems.push(`t ${t.toFixed(2)}: no paw on the rim (${mm(r.L)}, ${mm(r.R)} mm)`);
      const ends = k === 0 || k === frames - 1;
      if (ends && !(on(r.L) && on(r.R))) problems.push(`t ${t.toFixed(2)}: both paws should grip (${mm(r.L)}, ${mm(r.R)} mm)`);
    }
    return { problems, rows };
  };
  it('haru: 60 frames of the loop, paws on the rim, head and trunk clear of the wheel', () => {
    const m = new RatModel('haru');
    const { problems, rows } = probeTurn(m, wheelAt(), 60);
    m.dispose();
    expect(problems, rows.join('\n')).toEqual([]);
  });
  it('the check fails a wheel 1.5 cm closer (the nose in the spokes) and one 2 cm farther (paws off the rim)', () => {
    const m = new RatModel('haru');
    const near = probeTurn(m, wheelAt(-0.015), 8).problems;
    const far = probeTurn(m, wheelAt(0.02), 8).problems;
    m.dispose();
    expect(near.some((p) => p.includes('head') || p.includes('spokes') || p.includes('into the rim'))).toBe(true);
    expect(far.some((p) => p.includes('no paw on the rim'))).toBe(true);
  });
});
