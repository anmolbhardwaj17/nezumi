import { FaceBlend } from './blend';
import { BlinkClock } from './blink';
import { blinkSpec, type FaceChannels, type FacePreset } from './presets';

/**
 * The rat face rig driver (P2-073). Layers: the blended preset (`blend`, about 0.2 s), the variant's look (offsets in
 * the data), then life: blinks (`blink`, faster when nervous), small eye saccades, a nose and whisker twitch when sniffing,
 * and the eyes aiming at a look target. It produces two things:
 *   - pose deltas (`applyPose`): ears forward, back and flat, a head tilt and pitch, the whisker fan, added to the bone pose
 *     before it is written (the ear base stays glued to the head, P2-082 `EAR_SEAT.glue`);
 *   - a `FaceFrame` (`frame`) the model draws: lid angles per eye, gaze per eye, pupil size, brow raise and tilt, nose.
 * Pure (no three): the model turns a world look target into eye space (`RatModel.eyeAim`) and draws the frame.
 */

export type V3 = [number, number, number];

/** How channel values map onto the rig (radians and model meters, before the rat's scale). */
export const FACE = {
  /** Lid edges are angles about the eye's forward axis from the eye axis (+ up). Shut, the lids meet at `close` and overlap. */
  lid: { close: -0.12, overlap: 0.07, upMax: 1.28, lowMax: 1.12, tilt: 0.55, lowTilt: 0.22, skew: 0.3 },
  brow: { raise: 0.0016, tilt: 0.38, skew: 0.0011, blinkDip: 0.00035 },
  ear: { back: 0.75, roll: 0.5, fwdPitch: 0.42, fwdYaw: 0.32, flatRoll: 0.42, flatPitch: 0.18, minX: -1.05, maxX: 0.55, maxRoll: 1.0 },
  whisker: { fwd: 0.6, twitchHz: 9, twitch: 0.3 },
  nose: { twitchHz: 7, twitch: 0.00035, side: 0.00015, wrinkleUp: 0.00045, wrinkleBack: 0.0005 },
  /** Gaze: at most `max` rad off the eye axis; at rest the pupils look a little forward (`rest`, eye space f, u, a). */
  /**
   * Gaze: at most `max` rad off the eye axis; at rest the pupils look a little forward (`rest`, eye space forward, up,
   * out). A look target `yaw` rad to the rat's left moves both pupils that way (`yawK`: the left eye's back, the right
   * eye's front; the eyes sit on the sides of the head), `pitch` moves them up (`pitchK`).
   */
  gaze: { max: 0.62, rest: [0.34, 0, 1] as V3, up: 0.36, yawK: 0.8, pitchK: 0.95, ease: 0.035, cloudyEase: 0.14, saccadeMin: 0.7, saccadeMax: 2.2, saccade: 0.075 },
  pupil: { base: 0.4, range: 0.1 },
  iris: 0.62,
  /** Mouth corners lift this far (m) at smile 1. */
  smile: 0.0021,
  head: { tilt: 0.3, pitch: 0.22 },
} as const;

/** Eyes take the first 30 degrees of a glance, the head turns only past that (P2-073 acceptance). */
export const GLANCE = { lead: (30 * Math.PI) / 180 } as const;

export interface FaceFrame {
  /** Upper and lower lid edge angles, and their tilts, per eye (0 left, 1 right). */
  lidU: [number, number];
  lidL: [number, number];
  tiltU: [number, number];
  tiltL: [number, number];
  /** Gaze per eye, unit, eye space (forward, up, out). */
  gaze: [V3, V3];
  /** Pupil radius per eye (rad of the eye ball). */
  pupil: [number, number];
  /** Brow raise (m, along the head up the brow) and tilt (rad, + inner end down) per side. */
  browRaise: [number, number];
  browTilt: [number, number];
  /** Nose offset (m, model) and the wrinkle strength (0..1). */
  nose: V3;
  wrinkle: number;
  /** Whisker fan spread (-1 bunched, 1 fanned). */
  whiskerSpread: number;
  /** Mouth corner lift (m, minus a pout). */
  smile: number;
  /** The blink closure this frame (0..1). */
  blink: number;
}

/** What `applyPose` writes into: the bone pose's euler array and whisker fan (a `BonePose`). */
export interface PoseLike {
  e: Float32Array | Float64Array | number[];
  whisker: number;
}

export interface FaceRigBones {
  earL: number;
  earR: number;
  skull: number;
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** Turns `d` (unit, eye space) toward the eye axis (0, 0, 1) so it is at most `max` rad off it. */
export function clampGaze(d: V3, max: number): V3 {
  const n = norm(d);
  const ang = Math.acos(clamp(n[2], -1, 1));
  if (ang <= max) return n;
  const s = Math.hypot(n[0], n[1]);
  if (s < 1e-9) return [0, 0, 1];
  return [(n[0] / s) * Math.sin(max), (n[1] / s) * Math.sin(max), Math.cos(max)];
}

export class RatFace {
  readonly blend: FaceBlend;
  readonly blink: BlinkClock;
  /** Outside nervousness (0..1): the player's stealth state, a guard close by (driven by the next task). */
  nervous = 0;
  /** Sniffing (0..1): the animator sets it from the sniff and rear up clips; the nose and whiskers twitch. */
  sniff = 0;
  /** Where the look target is from the head (yaw + left, pitch + up, rad; `RatModel.eyeAim`), or null. Set before `solve`. */
  aim: [number, number] | null = null;
  /** Freeze the life layer (stills): no blinks, saccades or twitch phase change. */
  frozen = false;
  /** Brow size of this rat (bigger brows move a little further). */
  browScale = 1;
  readonly frame: FaceFrame;
  private ch: FaceChannels;
  private time = 0;
  private saccadeT = 1;
  private saccade: [number, number] = [0, 0];
  private seed: number;
  private readonly seed0: number;
  private snapGaze = true;
  private readonly gazeNow: [V3, V3] = [[0, 0, 1], [0, 0, 1]];

  constructor(
    readonly variant: string,
    seed = 1,
    /** Which eye is clouded over (it follows the other one slowly). */
    readonly cloudy: 'left' | 'right' | null = null,
  ) {
    this.blend = new FaceBlend(variant);
    this.blink = new BlinkClock(blinkSpec(variant), seed);
    this.seed = this.seed0 = (Math.imul(seed + 7, 2246822519) >>> 0) || 3;
    this.ch = this.blend.channels();
    this.frame = {
      lidU: [0, 0],
      lidL: [0, 0],
      tiltU: [0, 0],
      tiltL: [0, 0],
      gaze: [[0, 0, 1], [0, 0, 1]],
      pupil: [FACE.pupil.base, FACE.pupil.base],
      browRaise: [0, 0],
      browTilt: [0, 0],
      nose: [0, 0, 0],
      wrinkle: 0,
      whiskerSpread: 0,
      smile: 0,
      blink: 0,
    };
    this.solve(0);
  }

  private rand(): number {
    let x = this.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x >>> 0;
    return this.seed / 4294967296;
  }

  /** Blend to a preset (about 0.2 s; `snap` at once). */
  setPreset(p: FacePreset, snap = false): void {
    this.blend.set(p, snap);
  }

  get preset(): FacePreset {
    return this.blend.current;
  }

  /** The blended channels this frame. */
  get channels(): Readonly<FaceChannels> {
    return this.ch;
  }

  /** The next frame shows the face as it is now with no easing (a teleport or a still). */
  snap(): void {
    this.blend.snap();
    this.snapGaze = true;
  }

  /**
   * A respawn (P2-151, with `snap`): the face's own clocks start again as when it was made (blinks, saccades, the life
   * clock), so the face after a respawn does not depend on how long the rat lived before.
   */
  restart(): void {
    this.time = 0;
    this.saccadeT = 1;
    this.saccade = [0, 0];
    this.seed = this.seed0;
    this.blink.restart();
  }

  /** Advances blend and life by dt (s). Call once per frame before `applyPose`. */
  update(dt: number): void {
    const dt1 = Math.max(0, Math.min(dt, 0.1));
    const h = this.frozen ? 0 : dt1;
    this.time += h;
    this.blend.update(dt1);
    this.ch = this.blend.channels();
    // Frozen (stills): no blink starts by itself, but a triggered one plays out.
    this.blink.auto = !this.frozen;
    this.blink.update(dt1, Math.max(this.ch.nervous, this.nervous));
    // Small saccades: the eyes flick to a nearby point now and then (more often when nervous).
    this.saccadeT -= h;
    if (this.saccadeT <= 0) {
      const nerv = Math.max(this.ch.nervous, this.nervous);
      this.saccadeT = (FACE.gaze.saccadeMin + this.rand() * (FACE.gaze.saccadeMax - FACE.gaze.saccadeMin)) * (1 - 0.5 * nerv);
      const a = this.rand() * Math.PI * 2;
      const r = FACE.gaze.saccade * (0.4 + 0.6 * this.rand()) * (1 + nerv);
      this.saccade = [Math.cos(a) * r, Math.sin(a) * r * 0.6];
    }
  }

  /** Twitch amount this frame (nose and whiskers): the preset's, or sniffing. */
  private twitch(c: Readonly<FaceChannels>, which: 'nose' | 'whisker'): number {
    return Math.max(which === 'nose' ? c.noseTwitch : c.whiskerTwitch, this.sniff);
  }

  /**
   * Adds the face's ears, head tilt and whisker fan to a bone pose (before it is written). The ears stay inside the range
   * the ear seat holds (`FACE.ear` limits): the base is glued to the head's own skin weights, only the ear above turns.
   */
  applyPose(bp: PoseLike, bones: FaceRigBones): void {
    const c = this.ch;
    const e = bp.e;
    const back = Math.max(0, c.earBack);
    const fwd = Math.max(0, -c.earBack);
    const fl = c.earFlat;
    for (const [i, side] of [[bones.earL, 1], [bones.earR, -1]] as const) {
      const x = (e[i * 3] as number) - FACE.ear.back * back + FACE.ear.fwdPitch * fwd - FACE.ear.flatPitch * fl;
      e[i * 3] = clamp(x, FACE.ear.minX, FACE.ear.maxX);
      e[i * 3 + 1] = (e[i * 3 + 1] as number) - side * FACE.ear.fwdYaw * fwd;
      const roll = side * (e[i * 3 + 2] as number) + FACE.ear.roll * back + FACE.ear.flatRoll * fl;
      e[i * 3 + 2] = side * clamp(roll, -0.4, FACE.ear.maxRoll);
    }
    const s = bones.skull;
    e[s * 3] = (e[s * 3] as number) + c.headPitch * FACE.head.pitch;
    e[s * 3 + 2] = (e[s * 3 + 2] as number) + c.headTilt * FACE.head.tilt;
    const tw = this.twitch(c, 'whisker');
    bp.whisker = bp.whisker + c.whiskerFwd * FACE.whisker.fwd + tw * FACE.whisker.twitch * Math.sin(this.time * Math.PI * 2 * FACE.whisker.twitchHz);
  }

  /** Lids, gaze, brows and nose for this frame (call after `aim` is set). */
  solve(dt: number): FaceFrame {
    const c = this.ch;
    const f = this.frame;
    const L = FACE.lid;
    const b = this.blink.amount;
    f.blink = b;
    for (let k = 0; k < 2; k++) {
      const side = k === 0 ? 1 : -1;
      const u = clamp(c.lidUpper - side * c.lidSkew * L.skew, 0, 1) * (1 - b);
      const l = clamp(c.lidLower - side * c.lidSkew * L.skew * 0.4, 0, 1) * (1 - b);
      f.lidU[k] = L.close - L.overlap + u * (L.upMax - L.close + L.overlap);
      f.lidL[k] = L.close + L.overlap - l * (L.lowMax + L.close + L.overlap);
      // Tilts fade out as a lid shuts, so a shut eye has no sliver open at a corner.
      f.tiltU[k] = c.lidTilt * L.tilt * Math.min(1, u / 0.3);
      f.tiltL[k] = Math.max(0, c.lidTilt) * L.lowTilt * Math.min(1, l / 0.3);
      f.pupil[k] = clamp(FACE.pupil.base + c.pupil * FACE.pupil.range, 0.2, FACE.iris - 0.08);
      const raise = (c.browRaise * FACE.brow.raise + side * c.browSkew * FACE.brow.skew) * Math.sqrt(this.browScale) - b * FACE.brow.blinkDip;
      f.browRaise[k] = raise;
      f.browTilt[k] = c.browTilt * FACE.brow.tilt;
      // Gaze: the aim (a look target), else ahead with the preset's up or down, plus the saccade.
      const G = FACE.gaze;
      const r = G.rest;
      const aim = this.aim;
      const sac = aim ? [this.saccade[0] * 0.35, this.saccade[1] * 0.35] : this.saccade;
      const fwd = r[0] - (aim ? side * aim[0] * G.yawK : 0);
      const up = r[1] + c.gazeUp * G.up + (aim ? Math.max(-1.2, Math.min(1.2, aim[1])) * G.pitchK : 0);
      const want = clampGaze([fwd + (sac[0] as number), up + (sac[1] as number), r[2]], G.max);
      const cloudyEye = this.cloudy === (k === 0 ? 'left' : 'right');
      const tau = cloudyEye ? FACE.gaze.cloudyEase : FACE.gaze.ease;
      const kk = this.snapGaze ? 1 : 1 - Math.exp(-Math.max(0, dt) / tau);
      const g = this.gazeNow[k] as V3;
      const ng = norm([g[0] + (want[0] - g[0]) * kk, g[1] + (want[1] - g[1]) * kk, g[2] + (want[2] - g[2]) * kk]);
      g[0] = ng[0];
      g[1] = ng[1];
      g[2] = ng[2];
      f.gaze[k] = g;
    }
    this.snapGaze = false;
    const nt = this.twitch(c, 'nose');
    const w = Math.PI * 2 * FACE.nose.twitchHz * this.time;
    f.nose[0] = nt * FACE.nose.side * Math.sin(w * 0.5 + 1.1);
    f.nose[1] = nt * FACE.nose.twitch * Math.sin(w) + c.noseWrinkle * FACE.nose.wrinkleUp;
    f.nose[2] = -c.noseWrinkle * FACE.nose.wrinkleBack;
    f.wrinkle = c.noseWrinkle;
    f.whiskerSpread = c.whiskerSpread;
    f.smile = c.smile * FACE.smile;
    return f;
  }
}
