import { describe, expect, it } from 'vitest';
import { RAT_STATES, solveGait } from '../gait';
import { resolveRatParams } from '../params';
import { buildRatSkeleton } from '../skeleton';
import { CLIP_NAMES, CLIPS, poseDefFromGait } from './library';
import { ClipPlayer } from './player';
import { bindClip, bindPose, sampleClip } from './pose';
import { quatAngle, quatFromEuler } from './quat';
import { BonePose, gaitToBones, rigInfo } from './rig';

const FRAME = 1 / 60;
/** GAME.md / P2-053: no bone moves more than this between two 60 Hz frames, in a clip or a crossfade. */
const MAX_STEP = 0.15;
/**
 * Clips with `fixedFade` (P2-057: the flip and the landings) are only played from the states listed here, and their short
 * fixed fade in and out may move a bone up to this much per frame: the paws slam onto the floor at touch down. Outside
 * the fades they keep MAX_STEP like every clip.
 */
const FIXED_FADE_FROM: Record<string, readonly string[]> = { flip: ['air'], land_roll: ['air', 'walk', 'run'], crouch_land: ['air', 'idle', 'walk', 'sneak'], hard_land: ['air', 'idle', 'walk'], dodge_roll: ['idle', 'walk', 'run', 'sneak'], dodge_roll_left: ['idle', 'walk', 'run', 'sneak'], lunge: ['idle', 'walk', 'run', 'sneak'], stagger: ['idle', 'walk', 'run', 'sneak'], gonzo_scrape: ['idle', 'walk'], gonzo_slam: ['idle', 'walk'], gonzo_roar: ['idle', 'walk'], gonzo_throw: ['idle', 'walk'] };
const FIXED_FADE_STEP = 0.6;
/** Held additive clips the animator drives by weight (never played): P2-061 balance; P7-141 Gonzo's face loops. */
const DRIVEN: ReadonlySet<string> = new Set(['balance', 'cower', 'gonzo_breathe', 'gonzo_face_snarl', 'gonzo_face_laugh', 'gonzo_face_pain']);

const RIGS = {
  haru: rigInfo(buildRatSkeleton(resolveRatParams('haru'))),
  gonzo: rigInfo(buildRatSkeleton(resolveRatParams('gonzo'))),
};

/** Largest per bone rotation between two poses (tail bones are the verlet sim's, never posed). */
function maxBoneStep(a: BonePose, b: BonePose): { d: number; bone: string } {
  const s = a.maxStep(b);
  return { d: s.d, bone: a.rig.names[s.bone] ?? '' };
}
const rootAngle = (a: BonePose, b: BonePose): number => {
  const q = new Float64Array(8);
  quatFromEuler(a.root[0], a.root[1], a.root[2], q, 0);
  quatFromEuler(b.root[0], b.root[1], b.root[2], q, 4);
  return quatAngle(q, 0, q, 4);
};
const boneAngle = (a: BonePose, b: BonePose, i: number): number => {
  const q = new Float64Array(8);
  a.quat(i, q, 0);
  b.quat(i, q, 4);
  return quatAngle(q, 0, q, 4);
};

describe('rat pose clips (P2-053)', () => {
  it('has the first clips', () => {
    for (const n of ['flip', 'land_squash', 'land_roll', 'crouch_land', 'hard_land', 'pull_up', 'ledge_hang', 'wall_kick', 'swing', 'rear_up', 'crawl']) expect(CLIP_NAMES).toContain(n);
    expect(CLIPS.flip.keys.at(-1)?.t).toBeCloseTo(0.35, 6);
    expect(CLIPS.flip.keys.at(-1)?.pose.root?.[0]).toBeCloseTo(Math.PI * 2, 6);
    expect(CLIPS.land_squash.mode).toBe('additive');
  });

  it('every clip samples to finite rotations and offsets at the start, the middle and the end, on 6 and 5 bone spines', () => {
    for (const rig of Object.values(RIGS)) {
      const out = new BonePose(rig);
      for (const name of CLIP_NAMES) {
        const c = bindClip(CLIPS[name], rig);
        for (const t of [0, c.duration / 2, c.duration]) {
          sampleClip(c, t, out);
          for (const v of out.e) expect(Number.isFinite(v), `${name} t ${t}`).toBe(true);
          for (const v of [...out.offset, ...out.root, out.tail.lift, out.tail.yaw, out.tail.curlYaw, out.whisker]) expect(Number.isFinite(v), `${name} t ${t}`).toBe(true);
          // Rotations stay in a sane range (no runaway angles), the root may make one full turn.
          for (const v of out.e) expect(Math.abs(v)).toBeLessThan(Math.PI);
        }
      }
    }
  });

  it('keys are in time order and override fades are 0.06 to 0.2 s; additive clips start and end at no change', () => {
    for (const name of CLIP_NAMES) {
      const d = CLIPS[name];
      for (let i = 1; i < d.keys.length; i++) expect((d.keys[i] as { t: number }).t).toBeGreaterThan((d.keys[i - 1] as { t: number }).t);
      expect(d.keys[0]?.t).toBe(0);
      if (d.mode === 'override') {
        for (const f of [d.fadeIn, d.fadeOut]) {
          expect(f).toBeGreaterThanOrEqual(0.06);
          expect(f).toBeLessThanOrEqual(0.2);
        }
      } else if (DRIVEN.has(name)) {
        // A held, driven additive (P2-061 balance): a loop that ends where it starts; the animator fades it by weight.
        expect(d.end, name).toBe('loop');
        const c = bindClip(d, RIGS.haru);
        const a = new BonePose(RIGS.haru);
        const b = new BonePose(RIGS.haru);
        sampleClip(c, 0, a);
        sampleClip(c, c.duration, b);
        expect(maxBoneStep(a, b).d, `${name} loops`).toBeLessThan(1e-6);
      } else {
        const c = bindClip(d, RIGS.haru);
        const id = new BonePose(RIGS.haru);
        const s = new BonePose(RIGS.haru);
        for (const t of [0, c.duration]) {
          sampleClip(c, t, s);
          expect(maxBoneStep(s, id).d, `${name} at ${t}`).toBeLessThan(1e-9);
          expect(Math.hypot(...s.offset)).toBeLessThan(1e-9);
        }
      }
    }
  });

  it('a gait pose converted to a clip pose binds to exactly the gait adapter pose', () => {
    for (const rig of Object.values(RIGS)) {
      for (const st of RAT_STATES) {
        const p = solveGait(st, 1.3, 0.4);
        const a = gaitToBones(p, new BonePose(rig));
        const def = { name: 'x', mode: 'override' as const, end: 'once' as const, fadeIn: 0.1, fadeOut: 0.1, grounded: true, note: '', keys: [{ t: 0, pose: poseDefFromGait(p) }, { t: 1, pose: poseDefFromGait(p) }] };
        const b = sampleClip(bindClip(def, rig), 0, new BonePose(rig));
        expect(maxBoneStep(a, b).d, st).toBeLessThan(1e-6);
        for (let j = 0; j < 3; j++) expect(b.offset[j]).toBeCloseTo(a.offset[j] as number, 9);
        expect(bindPose(poseDefFromGait(p), rig, false).e.length).toBe(rig.names.length * 3);
      }
    }
  });

  it('no clip moves a bone more than 0.15 rad between two 60 Hz frames on its own (the flip and roll spin is the root)', () => {
    for (const rig of Object.values(RIGS)) {
      for (const name of CLIP_NAMES) {
        const c = bindClip(CLIPS[name], rig);
        const a = new BonePose(rig);
        const b = new BonePose(rig);
        sampleClip(c, 0, a);
        const n = Math.ceil(c.duration / FRAME);
        let worst = { d: 0, bone: '', t: 0 };
        for (let i = 1; i <= n; i++) {
          sampleClip(c, Math.min(c.duration, i * FRAME), b);
          const s = maxBoneStep(a, b);
          if (s.d > worst.d) worst = { ...s, t: i * FRAME };
          a.copy(b);
        }
        expect(worst.d, `${name}: ${worst.bone} at ${worst.t.toFixed(3)} s`).toBeLessThanOrEqual(MAX_STEP);
      }
    }
  });

  it('crossfades from every gait state into every clip and back move no bone more than 0.15 rad between 60 Hz frames', () => {
    const rig = RIGS.haru;
    const problems: string[] = [];
    let worstAll = 0;
    for (const st of RAT_STATES) {
      for (const phase of [0, Math.PI / 2]) {
        const base = gaitToBones(solveGait(st, phase, 0.3), new BonePose(rig));
        for (const name of CLIP_NAMES) {
          const fixed = CLIPS[name].fixedFade === true;
          if (fixed && !(FIXED_FADE_FROM[name] ?? []).includes(st)) continue;
          const player = new ClipPlayer(rig, CLIPS);
          const prev = new BonePose(rig);
          const out = new BonePose(rig);
          const clip = bindClip(CLIPS[name], rig);
          const ownRoot = (t: number): BonePose => sampleClip(clip, t, new BonePose(rig));
          player.apply(base, prev);
          let t = 0;
          let playT = 0;
          let worst = 0;
          let where = '';
          const frame = (): void => {
            player.update(FRAME);
            t += FRAME;
            playT += FRAME;
            player.apply(base, out);
            const s = maxBoneStep(prev, out);
            // The root may turn as fast as the clip turns it itself (a flip), plus the crossfade budget.
            const rootStep = rootAngle(prev, out) - rootAngle(ownRoot(Math.max(0, playT - FRAME)), ownRoot(playT));
            // A fixed fade's own frames are judged against FIXED_FADE_STEP, scaled down to MAX_STEP's budget.
            const inFade = fixed && (playT <= CLIPS[name].fadeIn + FRAME * 1.5 || playT >= clip.duration - CLIPS[name].fadeOut - FRAME * 0.5);
            const d = Math.max(s.d, rootStep) * (inFade ? MAX_STEP / FIXED_FADE_STEP : 1);
            if (d > worst) {
              worst = d;
              where = `${s.d >= rootStep ? s.bone : 'root'} at ${t.toFixed(3)} s`;
            }
            prev.copy(out);
          };
          if (name === 'crawl' || DRIVEN.has(name)) {
            // Driven layer: the animator moves the crawl weight with driveToward (limited by its fade and the distance).
            for (let i = 0; i < 90; i++) {
              player.driveToward(name, 1, 0, FRAME, base);
              frame();
            }
            for (let i = 0; i < 90; i++) {
              player.driveToward(name, 0, 0, FRAME, base);
              frame();
            }
            expect(player.info().length, `${name} gone`).toBe(0);
          } else {
            player.play(name);
            const d = CLIPS[name];
            const hold = d.end === 'once' ? clip.duration + 0.25 : Math.max(0.6, clip.duration);
            while (t < hold) frame();
            if (d.end !== 'once') {
              player.stop(name);
              for (let i = 0; i < 40; i++) frame();
            }
                expect(player.info().length, `${name} ended`).toBe(0);
          }
          worstAll = Math.max(worstAll, worst);
          if (worst > MAX_STEP) problems.push(`${st}@${phase.toFixed(2)} -> ${name}: ${worst.toFixed(3)} rad (${where})`);
        }
      }
    }
    expect(problems, `worst ${worstAll.toFixed(3)}`).toEqual([]);
  });

  it('plays once, hold and loop clips and stops them', () => {
    const rig = RIGS.haru;
    const p = new ClipPlayer(rig, CLIPS);
    p.play('flip');
    expect(p.current()).toBe('flip');
    for (let i = 0; i < 30; i++) p.update(FRAME);
    expect(p.isPlaying('flip')).toBe(false);
    expect(p.info()).toEqual([]);
    p.play('rear_up');
    for (let i = 0; i < 90; i++) p.update(FRAME);
    expect(p.current()).toBe('rear_up');
    expect(p.info()[0]?.w).toBe(1);
    p.play('ledge_hang');
    for (let i = 0; i < 30; i++) p.update(FRAME);
    // Fully faded in: the clip below is dropped.
    expect(p.info().map((l) => l.name)).toEqual(['ledge_hang']);
    p.stop();
    for (let i = 0; i < 20; i++) p.update(FRAME);
    expect(p.info()).toEqual([]);
    p.play('land_squash');
    expect(p.info()[0]?.kind).toBe('additive');
    for (let i = 0; i < 20; i++) p.update(FRAME);
    expect(p.info()).toEqual([]);
  });

  it('short once clips played over a live pose still fade fully in (P2-057: the flip and the roll showed nothing in game)', () => {
    const rig = RIGS.haru;
    for (const [name, state] of [['flip', 'air'], ['land_roll', 'run'], ['crouch_land', 'idle'], ['hard_land', 'idle']] as const) {
      const base = gaitToBones(solveGait(state, 0.3, 1.1), new BonePose(rig));
      const p = new ClipPlayer(rig, CLIPS);
      const out = new BonePose(rig);
      p.apply(base, out);
      p.play(name);
      let peak = 0;
      for (let i = 0; i < 60; i++) {
        p.update(FRAME);
        p.apply(base, out);
        peak = Math.max(peak, p.weightOf(name));
      }
      expect(peak, name).toBeGreaterThan(0.95);
      expect(p.isPlaying(name), `${name} ended`).toBe(false);
    }
  });

  it('masks keep the gait where a clip does not own the bones (ledge_hang leaves the head to the gait)', () => {
    const rig = RIGS.haru;
    for (const name of ['ledge_hang'] as const) {
      const base = gaitToBones(solveGait('climb', 0.7, 1.7), new BonePose(rig));
      const p = new ClipPlayer(rig, CLIPS);
      p.apply(base, new BonePose(rig));
      p.play(name);
      for (let i = 0; i < 40; i++) p.update(FRAME);
      const out = p.apply(base, new BonePose(rig));
      for (const i of rig.head) expect(boneAngle(out, base, i), name).toBeLessThan(1e-6);
      // The body is the clip's: the whole body turns up the wall or the cord.
      expect(Math.abs(out.root[0]), name).toBeGreaterThan(1.2);
    }
  });

  it('a partial head mask mixes the gait head with the clip (rear_up levels the nose, the gait still moves the head)', () => {
    const rig = RIGS.haru;
    // P7-254: the idle gait's head is still (its life is layered by the animator): two heads as the idle life turns them.
    const pa = solveGait('idle', 0, 0.2);
    const pb = solveGait('idle', 0, 2.9);
    pa.headPitch -= 0.15;
    pb.headYaw += 0.3;
    const a = gaitToBones(pa, new BonePose(rig));
    const b = gaitToBones(pb, new BonePose(rig));
    const outs = [a, b].map((base) => {
      const p = new ClipPlayer(rig, CLIPS);
      p.apply(base, new BonePose(rig));
      p.play('rear_up');
      for (let i = 0; i < 60; i++) p.update(FRAME);
      return p.apply(base, new BonePose(rig));
    });
    const skull = rig.index.skull as number;
    // Two moments of the idle gait give two different heads under the same rear_up pose, and the same hips.
    expect(boneAngle(outs[0] as BonePose, outs[1] as BonePose, skull)).toBeGreaterThan(0.02);
    expect(boneAngle(outs[0] as BonePose, outs[1] as BonePose, rig.hips)).toBeLessThan(1e-6);
  });
});
