import * as THREE from 'three';
import { createRng, type Rng } from '../../core/rng';
import type { HumanPose, HumanState } from './gait';
import type { HumanVariantId } from './params';
import { PALM, PoseFrames, palmOf, reachArm, type ArmShape } from './poseFk';

/**
 * P2B-031 living world: small idle motions layered on a calm human's arms (the Chapter 1 slice of P7-084). The night cook
 * wipes a counter with the towel at his hip and scratches his neck, the shopkeeper sweeps a little dust, the officer adjusts
 * his cap (standing, or riding along calm on his bicycle).
 *
 * Rules (decisions.md 2026-10-16 P2B-031):
 *  - Only the LEFT arm moves (swing, abduction, elbow), plus the cook's towel bone and the shopkeeper's broom. The pelvis,
 *    spine, chest and head keys are never touched, so the gaze (`Guard.gaze`), the cone and every perception input are bit
 *    for bit the same with idles on or off; the right hand keeps whatever it holds (mop, cup, flashlight, hose nozzle).
 *  - Nothing here draws a random number from a shared generator: each human has its own seeded picker.
 *  - An act plays only while the AI is calm (idle, patrol, return) and the body stands (`idle`, `look`; the cap also on a calm
 *    `ride`). It is skipped in suspicious, investigate, alert and search, and a running act fades out in `IDLE_FADE_OUT` (0.2 s).
 *  - No colliders, no noise events.
 *  - P3-009: a guard on a chore (sweeping up a spill of steel balls) forces the sweep act (`IdleContext.force`) whatever his
 *    variant offers; it loops its middle part (`IDLE_LOOP`) for as long as the chore runs, then plays out its end.
 */

export type IdleAct = 'wipe' | 'scratch' | 'sweep' | 'cap';

/** Global switch (tests and the debug API compare perception with idles on and off). */
export const HUMAN_IDLES = { on: true };

/** A running act fades out this fast when the AI or the body state no longer allows it (s). */
export const IDLE_FADE_OUT = 0.2;
/** Seconds between two acts (uniform in this range, from the human's own seed). */
export const IDLE_GAP: readonly [number, number] = [2.5, 6];
/** Length of each act (s). */
export const IDLE_DURATION: Record<IdleAct, number> = { wipe: 5.2, scratch: 3.0, sweep: 5.0, cap: 2.4 };
/**
 * P3-009: the part of an act that repeats while it is forced and held (s, a whole number of its strokes so the loop is
 * seamless): the sweep's broom strokes run at 0.75 Hz.
 */
export const IDLE_LOOP: Partial<Record<IdleAct, readonly [number, number]>> = { sweep: [1.0, 1.0 + 2 / 0.75] };
/** What each person does when calm. */
export const IDLE_ACTS: Record<HumanVariantId, readonly IdleAct[]> = {
  night_cook: ['wipe', 'scratch'],
  shopkeeper: ['sweep'],
  officer: ['cap'],
  mori: [],
  sweeper: [],
  jogger: [],
  // P3-011: the staff sweep only on a spill (forced); the bagman counts (his own seated pose); the customer is ambient.
  staff: [],
  bagman: [],
  customer: [],
  // P3-012: the exterminator and the maintenance worker work at their route points (`humanWork.ts`), no idle acts.
  exterminator: [],
  maintenance_worker: [],
  // P4-014: the old cook wipes a counter with his hip towel and scratches his head like the night cook; the priest and the attendant
  // work with both hands (the `sweep` state), the dogcatcher holds his pole. P4-015: bathers and Mori at the bath have no acts.
  priest: [],
  old_cook: ['wipe', 'scratch'],
  dogcatcher: [],
  attendant: [],
  bather: [],
  mori_bath: [],
  // P6-013: the hazmat staff and the dock worker stand still (a scratch at the nape would go through the hood).
  kujo_staff: [],
  dock_worker: [],
};

/** AI states in which no idle plays (and a running one fades out). */
export const IDLE_BLOCKING_STATES: readonly string[] = ['suspicious', 'investigate', 'alert', 'search'];
export const idleAllowedInAi = (aiState: string): boolean => !IDLE_BLOCKING_STATES.includes(aiState);
/** Body states an act may play over. */
export function idleAllowedInBody(act: IdleAct, state: HumanState): boolean {
  if (state === 'idle' || state === 'look') return true;
  return act === 'cap' && state === 'ride';
}

/** What the body and the place offer this step (root frame of the human, meters). */
export interface IdleContext {
  /** The AI (or whoever drives the human) allows an idle now: calm and standing. */
  ok: boolean;
  /** A work surface point in front of him (root frame): where the towel wipes (`y` is the surface height). */
  counter?: { x: number; y: number; z: number } | null;
  /** P3-009: play this act now and hold it (its `IDLE_LOOP` repeats) while it is set, whatever the variant offers. */
  force?: IdleAct | null;
}

/**
 * The act picker (pure): which act runs, how far into it, and the fade weight. Acts start after a seeded random gap while
 * `ok`; a running act ends at its duration, or fades out over `IDLE_FADE_OUT` once `ok` is false.
 */
export class IdlePicker {
  act: IdleAct | null = null;
  /** Seconds into the act. */
  t = 0;
  /** Fade weight (1 while it plays, down to 0 over `IDLE_FADE_OUT` when aborted). */
  weight = 0;
  /** Seconds left before the next act may start (counts down only while allowed). */
  gap: number;
  /** P3-009: the forced act being held: its `IDLE_LOOP` repeats instead of ending. */
  hold: IdleAct | null = null;
  private last: IdleAct | null = null;
  private readonly rng: Rng;

  constructor(
    readonly acts: readonly IdleAct[],
    seed: number,
  ) {
    this.rng = createRng(seed);
    this.gap = this.nextGap() * 0.6;
  }

  private nextGap(): number {
    return IDLE_GAP[0] + (IDLE_GAP[1] - IDLE_GAP[0]) * this.rng();
  }

  /** Advances one step. `ok(act)` says whether `act` may play now (AI calm, body standing, the place offers what it needs). */
  step(dt: number, ok: (a: IdleAct) => boolean): void {
    const a = this.act;
    if (a) {
      if (!ok(a)) {
        this.weight = Math.max(0, this.weight - dt / IDLE_FADE_OUT);
        if (this.weight <= 0) this.end();
        return;
      }
      this.t += dt;
      const loop = this.hold === a ? IDLE_LOOP[a] : undefined;
      if (loop && this.t >= loop[1]) this.t -= loop[1] - loop[0];
      if (this.t >= IDLE_DURATION[a]) this.end();
      return;
    }
    const can = this.acts.filter((x) => ok(x));
    if (can.length === 0) return;
    this.gap -= dt;
    if (this.gap > 0) return;
    // Prefer a different act from the last one.
    const fresh = can.length > 1 && this.last ? can.filter((x) => x !== this.last) : can;
    const pick = fresh[Math.min(fresh.length - 1, Math.floor(this.rng() * fresh.length))] as IdleAct;
    this.act = pick;
    this.last = pick;
    this.t = 0;
    this.weight = 1;
  }

  /** Debug staging (human lab): starts `act` now. */
  force(act: IdleAct): void {
    this.act = act;
    this.last = act;
    this.t = 0;
    this.weight = 1;
  }

  /** Stops the act at once (a respawn, a staged act). */
  end(): void {
    this.act = null;
    this.t = 0;
    this.weight = 0;
    this.gap = this.nextGap();
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The acts: where the left palm goes over time (rig space), with an envelope that blends from the base arm and back.

const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
/** 0 before `a`, 1 after `b`, smooth in between. */
const ramp = (t: number, a: number, b: number): number => smooth((t - a) / (b - a));

interface Key {
  t: number;
  p: THREE.Vector3;
}
/** Smooth interpolation through keys (each segment eases in and out). */
function path(t: number, keys: readonly Key[], out: THREE.Vector3): THREE.Vector3 {
  const first = keys[0] as Key;
  if (t <= first.t) return out.copy(first.p);
  for (let i = 1; i < keys.length; i++) {
    const k = keys[i] as Key;
    const j = keys[i - 1] as Key;
    if (t <= k.t) return out.copy(j.p).lerp(k.p, smooth((t - j.t) / Math.max(1e-6, k.t - j.t)));
  }
  return out.copy((keys[keys.length - 1] as Key).p);
}

/** Rest arm shapes the IK is pulled toward (a natural elbow for each act). */
const REST_ARM: Record<IdleAct, ArmShape> = {
  cap: { arm: 0.5, ab: 1.4, elbow: 2.3, twist: 0.5 },
  scratch: { arm: 2.6, ab: 0.3, elbow: 2.3, twist: -0.9 },
  wipe: { arm: 0.15, ab: 1.0, elbow: 1.6, twist: -1.2 },
  sweep: { arm: 0.15, ab: 0.2, elbow: 0.35 },
};

/** The cook's grip on his towel (towel bone frame) and where the towel sits under a palm wiping flat (rig space offset). */
const TOWEL_GRIP = new THREE.Vector3(0.045, 0.045, 0.022);
const TOWEL_UNDER_PALM = new THREE.Vector3(0, -0.03, 0.004);
/** The towel lying flat under the palm: its thin axis up, its long axis across the body. */
const TOWEL_FLAT = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)));
/** Palm height over a surface while wiping (the folded towel under it). */
const WIPE_LIFT = 0.04;
/** The wipe is only offered when the surface point is within this reach of the shoulder (m). */
const WIPE_REACH = 0.66;

/** Broom: palm to the bottom of the bristles (m), and the bristle head's length. */
export const BROOM = { length: 1.0, head: 0.2, width: 0.24 } as const;

/** What the layer puts out besides the arm: the towel bone's rig space transform and the broom. */
export interface IdleOutput {
  /** The towel bone's local matrix (under the apron flap bone) while it is off the hip (null: at rest on its bone). */
  towel: THREE.Matrix4 | null;
  /** The broom: palm and bristle bottom (rig space), and how opaque (0 hidden). */
  broom: { palm: THREE.Vector3; tip: THREE.Vector3; opacity: number } | null;
  /** The act playing (or fading out) and its blend weight, for the debug API. */
  act: IdleAct | null;
  weight: number;
}

/**
 * Applies the picked act to a pose (after the state solver): only the left arm keys change. `canTowel` is false for a body
 * without the towel bone (a rigged GLB model).
 */
export class IdleLayer {
  readonly picker: IdlePicker;
  private readonly f = new PoseFrames();
  private readonly sol = { arm: 0, ab: 0, elbow: 0, twist: 0 };
  /** The palm's distance to its target after the IK this step (m), for tests and the debug API. */
  err = 0;
  private readonly basePalm = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly towelM = new THREE.Matrix4();
  private readonly inv = new THREE.Matrix4();
  private readonly towelP = new THREE.Vector3();
  private readonly towelQ = new THREE.Quaternion();
  private readonly towelS = new THREE.Vector3();
  private readonly restQ = new THREE.Quaternion();
  private readonly grabOff = new THREE.Vector3();
  private readonly broomOut = { palm: new THREE.Vector3(), tip: new THREE.Vector3(), opacity: 0 };
  private readonly out: IdleOutput = { towel: null, broom: null, act: null, weight: 0 };
  private counter: { x: number; y: number; z: number } | null = null;

  constructor(
    variant: HumanVariantId,
    seed: number,
    canTowel: boolean,
  ) {
    this.picker = new IdlePicker(IDLE_ACTS[variant].filter((a) => a !== 'wipe' || canTowel), seed);
  }

  /** The place offers this act now (a counter in reach for the wipe, open floor for the broom). */
  private placeOffers(a: IdleAct): boolean {
    if (a === 'wipe') {
      const c = this.counter;
      if (!c) return false;
      return Math.hypot(c.x - 0.2, c.y + WIPE_LIFT - 1.42, c.z) < WIPE_REACH;
    }
    if (a === 'sweep') return !this.counter;
    return true;
  }

  /** One step: picks or advances the act, then moves the left arm of `p` (rig space pose). */
  update(dt: number, p: HumanPose, state: HumanState, ctx: IdleContext | null): IdleOutput {
    const o = this.out;
    o.towel = null;
    o.broom = null;
    this.counter = ctx?.counter ?? null;
    const ok = !!ctx?.ok;
    // P3-009: a forced act starts at once (once the body allows it) and is held while forced.
    const force = ok ? (ctx?.force ?? null) : null;
    if (force && this.picker.act !== force && idleAllowedInBody(force, state) && this.placeOffers(force)) this.picker.force(force);
    this.picker.hold = force;
    this.picker.step(dt, (a) => ok && idleAllowedInBody(a, state) && this.placeOffers(a));
    const act = this.picker.act;
    o.act = act;
    o.weight = act ? this.picker.weight : 0;
    if (!act) return o;
    const t = this.picker.t;
    const f = this.f.update(p);
    palmOf(f, 'L', this.basePalm);
    const base = { arm: p.armL, ab: p.abL, elbow: p.elbowL, twist: p.twistL };
    const env = this.plan(act, t, f, p);
    // IK from the act's rest arm every step (the same target always gives the same arm, so the path never flips between
    // elbow solutions), then blend from the base arm by the envelope and the fade.
    const rest = REST_ARM[act];
    p.armL = rest.arm;
    p.abL = rest.ab;
    p.elbowL = rest.elbow;
    p.twistL = rest.twist ?? 0;
    this.err = reachArm(p, 'L', this.target, f, rest, 16);
    this.sol.arm = p.armL;
    this.sol.ab = p.abL;
    this.sol.elbow = p.elbowL;
    this.sol.twist = p.twistL;
    const w = env * this.picker.weight;
    p.armL = base.arm + (this.sol.arm - base.arm) * w;
    p.abL = base.ab + (this.sol.ab - base.ab) * w;
    p.elbowL = base.elbow + (this.sol.elbow - base.elbow) * w;
    p.twistL = base.twist + (this.sol.twist - base.twist) * w;
    f.arm(p, 'L');
    if (act === 'wipe') this.towel(t, f);
    else if (act === 'sweep') this.broom(t, f);
    return o;
  }

  /** Sets `this.target` (the palm, rig space) for the act at time t; returns the arm blend envelope. */
  private plan(act: IdleAct, t: number, f: PoseFrames, p: HumanPose): number {
    const base = this.basePalm;
    const tg = this.target;
    const D = IDLE_DURATION[act];
    if (act === 'cap') {
      // The elbow out to the side, the fingers on the left of the cap's band by the peak, two small tugs to set it straight.
      const via = PoseFrames.point(f.chest, 0.34, 0.2, 0.14, new THREE.Vector3());
      const brim = PoseFrames.point(f.head, 0.205, 0.145, 0.045, new THREE.Vector3());
      const tug = t > 0.85 && t < 1.6 ? Math.sin(((t - 0.85) / 0.75) * Math.PI * 2) : 0;
      brim.y -= 0.008 * Math.abs(tug);
      brim.z += 0.008 * tug;
      path(t, [{ t: 0, p: base }, { t: 0.55, p: via }, { t: 0.85, p: brim }, { t: 1.6, p: brim }, { t: 1.9, p: via }, { t: D, p: base }], tg);
      return ramp(t, 0, 0.3) * (1 - ramp(t, D - 0.3, D));
    }
    if (act === 'scratch') {
      // Up in front of the shoulder, round the side of the head (never through it), fingers on the nape, and back.
      const v1 = PoseFrames.point(f.chest, 0.26, 0.3, 0.3, new THREE.Vector3());
      const v2 = PoseFrames.point(f.head, 0.17, 0.11, -0.02, new THREE.Vector3());
      const neck = PoseFrames.point(f.head, 0.04, 0.06, -0.128, new THREE.Vector3());
      if (t > 1.05 && t < 2.0) neck.y += 0.012 * Math.sin((t - 1.05) * Math.PI * 2 * 4.5);
      path(t, [{ t: 0, p: base }, { t: 0.5, p: v1 }, { t: 0.78, p: v2 }, { t: 1.05, p: neck }, { t: 2.0, p: neck }, { t: 2.2, p: v2 }, { t: 2.45, p: v1 }, { t: D, p: base }], tg);
      return ramp(t, 0, 0.3) * (1 - ramp(t, D - 0.3, D));
    }
    if (act === 'wipe') {
      const grip = PoseFrames.point(f.towelRest, TOWEL_GRIP.x, TOWEL_GRIP.y, TOWEL_GRIP.z, new THREE.Vector3());
      const c = this.counter ?? { x: 0.06, y: 0.9, z: 0.36 };
      const surf = new THREE.Vector3(c.x, c.y + WIPE_LIFT, c.z);
      // While he looks around, the wiping hand drifts a little with his shoulders (never off the edge toward him), so it stays
      // within reach and on the surface.
      const sway = 0.5 * (p.pelvisYaw + p.spineYaw + p.chestYaw);
      if (sway !== 0) {
        const cs = Math.cos(sway);
        const sn = Math.sin(sway);
        const x = surf.x * cs + surf.z * sn;
        surf.z = Math.max(c.z - 0.01, -surf.x * sn + surf.z * cs);
        surf.x = x;
      }
      // Out to the side of the belly first, then forward over the counter edge.
      const via = new THREE.Vector3(0.31, Math.max(1.08, c.y + 0.14), 0.26);
      const w0 = 1.6;
      const w1 = 3.9;
      const circle = surf.clone();
      if (t > w0 && t < w1) {
        const a = (t - w0) * Math.PI * 2 * 0.85;
        const k = ramp(t, w0, w0 + 0.3) * (1 - ramp(t, w1 - 0.3, w1));
        circle.x += 0.045 * Math.sin(a) * k;
        circle.z += 0.022 * (1 - Math.cos(a)) * k;
      }
      path(t, [{ t: 0, p: base }, { t: 0.6, p: grip }, { t: 1.25, p: via }, { t: w0, p: circle }, { t: w1, p: circle }, { t: 4.2, p: via }, { t: 4.7, p: grip }, { t: D, p: base }], tg);
      return ramp(t, 0, 0.3) * (1 - ramp(t, D - 0.3, D));
    }
    // sweep: the hand drops to the left side, flicks the broom left and right, and comes back to the cup.
    const side = new THREE.Vector3(0.27, 0.86, 0.13);
    const w = Math.PI * 2 * 0.75;
    const sw = t > 0.5 && t < 4.4 ? Math.sin((t - 0.5) * w) * ramp(t, 0.5, 0.8) * (1 - ramp(t, 4.1, 4.4)) : 0;
    const hand = new THREE.Vector3(0.265 + 0.035 * sw, 0.84, 0.15 + 0.012 * Math.cos((t - 0.5) * w));
    path(t, [{ t: 0, p: base }, { t: 0.5, p: side }, { t: 0.8, p: hand }, { t: 4.1, p: hand }, { t: 4.4, p: side }, { t: D, p: base }], tg);
    if (t > 0.8 && t < 4.1) tg.copy(hand);
    return ramp(t, 0, 0.3) * (1 - ramp(t, D - 0.3, D));
  }

  /** The towel: off the hip at the grab (0.6 s), flat under the palm while wiping, back on the hip at the release (4.7 s). */
  private towel(t: number, f: PoseFrames): void {
    const tg = 0.6;
    const tr = 4.7;
    if (t < tg || t >= tr) return;
    // A fade out (the AI turned) puts it back with the hand.
    const w = this.picker.weight;
    const palm = palmOf(f, 'L', new THREE.Vector3());
    f.towelRest.decompose(this.towelP, this.restQ, this.towelS);
    // The offset from the palm to the towel at the grab: the grip point in the towel's frame, seen from rig space.
    this.grabOff.copy(TOWEL_GRIP).applyQuaternion(this.restQ).negate();
    const flat = ramp(t, tg + 0.1, 1.3) * (1 - ramp(t, 4.15, tr - 0.05));
    const off = this.v.copy(this.grabOff).lerp(TOWEL_UNDER_PALM, flat);
    const inHand = palm.add(off);
    const held = this.towelP.lerp(inHand, ramp(t, tg, tg + 0.08) * (1 - ramp(t, tr - 0.08, tr)) * w);
    this.towelQ.copy(this.restQ).slerp(TOWEL_FLAT, flat * w);
    this.towelM.compose(held, this.towelQ, this.towelS);
    // Local to the apron flap bone, its parent.
    this.towelM.premultiply(this.inv.copy(f.coatFL).invert());
    this.out.towel = this.towelM;
  }

  /** The broom: from the palm down to the floor, swinging across in front of his left foot. */
  private broom(t: number, f: PoseFrames): void {
    const b = this.broomOut;
    // It appears and goes while the hand is low at his side, where a broom would lean (0.15 s each way).
    const opacity = ramp(t, 0.38, 0.53) * (1 - ramp(t, 4.4, 4.55)) * this.picker.weight;
    if (opacity <= 0.001) return;
    palmOf(f, 'L', b.palm);
    const w = Math.PI * 2 * 0.75;
    const phi = t > 0.5 && t < 4.4 ? 0.38 * Math.sin((t - 0.5) * w - 0.5) * ramp(t, 0.5, 0.8) * (1 - ramp(t, 4.1, 4.4)) : 0;
    const theta = 0.12 + phi;
    const h = Math.max(0.05, b.palm.y);
    const r = Math.sqrt(Math.max(0.01, BROOM.length * BROOM.length - h * h));
    b.tip.set(b.palm.x + r * Math.sin(theta), 0, b.palm.z + r * Math.cos(theta));
    b.opacity = opacity;
    this.out.broom = b;
  }
}

/** Palm offset from the wrist (re-exported for the props). */
export { PALM };
