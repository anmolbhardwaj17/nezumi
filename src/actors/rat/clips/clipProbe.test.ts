import { describe, expect, it } from 'vitest';
import { solveGait } from '../gait';
import { RatModel } from '../ratModel';
import { CLIP_NAMES, CLIPS } from './library';
import { bindClip, groundedAt, sampleClip } from './pose';
import { noseToRump, probePose } from './probe';
import { BonePose, gaitToBones } from './rig';

/** GAME.md "No interpenetration": limbs no deeper than 3 mm into the torso, paws no deeper than 2 mm under the floor. */
const TORSO_MAX = 0.003;
const GROUND_MAX = 0.002;
/** The fur of the body and head stays out of the floor in grounded clip frames too (a roll, a splat, the rump when reared). */
const BODY_MAX = 0.0035;
const SAMPLES = 30;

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
    }, 60_000);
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
