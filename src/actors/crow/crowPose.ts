import { CROW, KARASU_IDLE } from './tuning';
import type { CrowMode } from './crowBrain';

/**
 * Crow poses (P4-006), pure: what the bones do for a flight state (glide, flap, dive and its flare, the pull up, perched)
 * and Karasu's perched idles (head tilts, a preen, a hop, a look). `CrowModel.apply` puts a pose on the rig.
 *
 * Angles: `flap` lifts the wing (+ up), `sweep` sweeps it back, `elbow`/`wrist` lift the forearm and hand on the arm,
 * `elbowSweep`/`wristSweep` fold them back; `legs` swings the legs back (+, tucked in flight) or forward (-, talons out);
 * the head turns by `head` (yaw left +, pitch nose down +, roll); `bodyPitch` tips the body nose down (+).
 */
export interface CrowPose {
  /** 0 the wings folded on the flanks (perched), 1 spread (flying). */
  spread: number;
  flap: number;
  sweep: number;
  elbow: number;
  elbowSweep: number;
  wrist: number;
  wristSweep: number;
  /** Tail pitch (+ down) and fan (x scale, 1 at rest). */
  tailPitch: number;
  tailFan: number;
  legs: number;
  head: [number, number, number];
  bodyPitch: number;
  bodyRoll: number;
  /** A folded wing lifted off the flank (rad; the preen's and the hop's flick). */
  foldLift: [number, number];
  /** Body lift (m, model scale) for a hop. */
  hop: number;
}

export const restPose = (): CrowPose => ({
  spread: 0,
  flap: 0,
  sweep: 0,
  elbow: 0,
  elbowSweep: 0,
  wrist: 0,
  wristSweep: 0,
  tailPitch: 0.18,
  tailFan: 1,
  legs: 0,
  head: [0, 0, 0],
  bodyPitch: 0,
  bodyRoll: 0,
  foldLift: [0, 0],
  hop: 0,
});

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** Wings beating at phase `ph` (rad) with amplitude `amp`: the forearm and hand lag, the upstroke folds them back. */
function beat(p: CrowPose, ph: number, amp: number): void {
  p.flap = 0.12 + amp * Math.sin(ph);
  p.elbow = 0.35 * amp * Math.sin(ph - 0.7);
  p.wrist = 0.55 * amp * Math.sin(ph - 1.3);
  const up = Math.max(0, Math.cos(ph));
  p.sweep = 0.08 + 0.18 * up * amp;
  p.elbowSweep = -0.25 * up * amp;
  p.wristSweep = 0.35 * up * amp;
}

function glide(p: CrowPose): void {
  p.flap = 0.1;
  p.elbow = -0.05;
  p.wrist = 0.09;
  p.sweep = 0.06;
  p.elbowSweep = 0;
  p.wristSweep = 0.04;
}

/** The pose of a flying (or roosting) crow for its brain state. `lookPitch` tips the head toward the rat while locked. */
export function flightPose(s: { mode: CrowMode; t: number; age: number; diveU: number | null }, lookPitch = 0.4): CrowPose {
  const p = restPose();
  if (s.mode === 'roost') return perchPose(s.age);
  p.spread = 1;
  p.legs = 1.35;
  p.tailPitch = -0.05;
  p.tailFan = 1.15;
  p.head = [0, 0.12, 0];
  const F = CROW.flap;
  switch (s.mode) {
    case 'circle': {
      const cyc = s.age % F.every;
      const burst = F.flaps / F.hz;
      if (cyc < burst) beat(p, 2 * Math.PI * F.hz * cyc, 0.75 * Math.sin((Math.PI * cyc) / burst) ** 0.5);
      else glide(p);
      break;
    }
    case 'lock':
      glide(p);
      p.head = [0, lookPitch, 0];
      p.tailFan = 1.3;
      break;
    case 'dive': {
      const u = s.diveU ?? 0;
      // The stoop: wings half tucked and swept, then a flare in the last 18%: wings high and forward, tail fanned down,
      // talons thrown forward, the body pitched up.
      const k = smooth((u - 0.8) / 0.18);
      p.sweep = mix(0.95, -0.12, k);
      p.flap = mix(0.32, 0.8, k);
      p.elbow = mix(-0.85, 0.15, k);
      p.elbowSweep = mix(-0.55, 0, k);
      p.wrist = mix(0.4, 0.25, k);
      p.wristSweep = mix(0.5, 0.05, k);
      p.legs = mix(1.25, -1.05, k);
      p.tailFan = mix(0.85, 1.55, k);
      p.tailPitch = mix(-0.1, 0.45, k);
      p.head = [0, mix(0.35, -0.1, k), 0];
      break;
    }
    case 'recover': {
      // Hard beats as it climbs away, easing into the glide.
      const k = smooth((s.t - 0.9) / 0.7);
      beat(p, 2 * Math.PI * 4.2 * s.t, 0.95 * (1 - k));
      if (k >= 1) glide(p);
      p.legs = mix(0.2, 1.35, smooth(s.t / 0.5));
      break;
    }
  }
  return p;
}

/** A crow perched (folded wings, standing), breathing on its clock. */
export function perchPose(age: number): CrowPose {
  const p = restPose();
  p.bodyPitch = -0.08 + 0.015 * Math.sin((2 * Math.PI * age) / 2.4);
  p.head = [0.12 * Math.sin(age * 0.6), -0.05, 0];
  return p;
}

/**
 * P7-181: `ruffle` (a wing shift: the folded wings lift and settle, a shake, the tail fanned) and `lean` (he leans over the rim
 * toward the rat, head low) are acts a cutscene plays (`KarasuIdle.act`); the idle cycle never picks them.
 */
export type KarasuIdleKind = 'still' | 'tilt' | 'preen' | 'hop' | 'look' | 'ruffle' | 'lean';

/** The idle order: quiet spells between the acts. */
const ORDER: readonly KarasuIdleKind[] = ['still', 'tilt', 'still', 'preen', 'still', 'look', 'still', 'hop', 'still', 'tilt', 'still', 'hop'];

const lengthOf = (k: KarasuIdleKind, n: number): number => {
  if (k === 'still') {
    const [a, b] = KARASU_IDLE.still;
    // A fixed spread of quiet spells (no shared random numbers).
    return a + (b - a) * ((n * 0.618034) % 1);
  }
  return KARASU_IDLE[k];
};

/**
 * Karasu's perched idles (P4-006): a fixed cycle of quiet spells and acts (head tilts to either side, a preen under the
 * wing, a hop that turns him a little on the perch, a look toward the rat). Pure: `step` advances it, `pose` reads it.
 * `stage(kind, t)` holds one act at a time for stills.
 */
export class KarasuIdle {
  kind: KarasuIdleKind = 'still';
  t = 0;
  age = 0;
  private n = 0;
  /** Facing turned by the hops so far (rad), and the side of the next tilt, preen or hop. */
  turn = 0;
  side: 1 | -1 = 1;
  private held = false;
  /** Head yaw and pitch toward the rat (set by the system each step) for the look. */
  lookYaw = 0.4;
  lookPitch = 0.2;
  /**
   * P7-181: directed by a cutscene (`direct`): no idle cycle (each act a cutscene plays with `act` ends on a still), and the
   * head keeps its eye on the rat (`gaze`, eased in) under every act, so he listens and speaks to Haru.
   */
  private directed = false;
  private gaze = 0;
  private turnBefore = 0;

  /** P7-181: a cutscene takes him (`on`), his body turned `face` rad on the perch; off gives the idle cycle back as it was. */
  direct(on: boolean, face?: number): void {
    if (on && !this.directed) this.turnBefore = this.turn;
    if (!on && this.directed) this.turn = this.turnBefore;
    this.directed = on;
    this.held = false;
    if (on && face !== undefined) this.turn = face;
    this.kind = 'still';
    this.t = 0;
  }

  get isDirected(): boolean {
    return this.directed;
  }

  /** P7-181: plays one act now (a cutscene beat), to `side`; directed, it ends on a still. */
  act(kind: KarasuIdleKind, side: 1 | -1 = 1): void {
    this.held = false;
    this.kind = kind;
    this.t = 0;
    this.side = side;
  }

  step(dt: number): void {
    this.age += dt;
    this.gaze = this.directed ? Math.min(1, this.gaze + dt / 0.35) : Math.max(0, this.gaze - dt / 0.6);
    if (this.held) return;
    this.t += dt;
    const len = lengthOf(this.kind, this.n);
    if (this.t < len) return;
    if (this.kind === 'hop') this.turn += this.side * KARASU_IDLE.hopTurn;
    if (this.directed) {
      if (this.kind !== 'still') {
        this.kind = 'still';
        this.t = 0;
      }
      return;
    }
    if (this.kind !== 'still') this.side = this.side === 1 ? -1 : 1;
    this.n++;
    this.kind = ORDER[this.n % ORDER.length] as KarasuIdleKind;
    this.t = 0;
  }

  /** Holds `kind` at `t` s (stills), or lets the cycle run again (null). */
  stage(kind: KarasuIdleKind | null, t = 0, side: 1 | -1 = 1): void {
    if (kind === null) {
      this.held = false;
      return;
    }
    this.held = true;
    this.kind = kind;
    this.t = t;
    this.side = side;
  }

  get length(): number {
    return lengthOf(this.kind, this.n);
  }

  pose(): CrowPose {
    const p = perchPose(this.age);
    const u = Math.min(1, this.t / Math.max(1e-6, this.length));
    const s = this.side;
    const env = Math.sin(Math.PI * u);
    // P7-181: directed, the head's rest is on the rat (eased in), with the perch's slow breathing sway on top.
    const g = smooth(this.gaze);
    const gy = this.lookYaw * g;
    const gp = this.lookPitch * g;
    if (g > 0) {
      // Directed he stands up tall on the rim, chest out and tail down: a big bird holding court (the head pitch keeps his
      // eye level with the rat through the body's lift).
      p.head = [p.head[0] * (1 - g) + gy + 0.05 * g * Math.sin(this.age * 0.7), p.head[1] * (1 - g) + gp + 0.3 * g, 0];
      p.bodyPitch -= 0.3 * g;
      p.tailPitch += 0.15 * g;
    }
    switch (this.kind) {
      case 'still':
        break;
      case 'tilt': {
        // The corvid head tilt: a slow roll to one side with the eye toward the camera, held, back.
        const k = smooth(Math.min(u * 2.5, (1 - u) * 3));
        p.head = [gy + 0.35 * s * smooth(u * 3) * (1 - 0.6 * g), gp + 0.3 * g - 0.12, 0.55 * s * k];
        break;
      }
      case 'ruffle': {
        // A wing shift: both folded wings lift off the flanks and settle, a quick shake through the body, the tail fanned.
        const k = smooth(Math.min(u * 4, (1 - u) * 2.5));
        p.foldLift = [0.4 * k, 0.4 * k];
        p.bodyRoll = 0.07 * k * Math.sin(2 * Math.PI * 7 * this.t);
        p.bodyPitch -= 0.08 * k;
        p.tailFan = 1 + 0.4 * k;
        p.tailPitch = 0.18 - 0.12 * k;
        break;
      }
      case 'lean': {
        // He leans out over the rim toward the rat, the head low and on him, held, then sits back up.
        const k = smooth(Math.min(u * 4, (1 - u) * 3));
        p.bodyPitch += 0.6 * k;
        p.head = [gy, gp + 0.3 * g + 0.15 * k, 0.12 * s * k];
        p.tailPitch = 0.18 - 0.2 * k;
        p.foldLift = [0.08 * k, 0.08 * k];
        break;
      }
      case 'preen': {
        const k = smooth(Math.min(u * 3, (1 - u) * 3));
        const nib = u > 0.3 && u < 0.75 ? 0.07 * Math.sin(2 * Math.PI * 5 * this.t) : 0;
        p.head = [1.85 * s * k, 0.6 * k + nib, 0.35 * s * k];
        p.foldLift = s === 1 ? [0.3 * k, 0] : [0, 0.3 * k];
        p.bodyRoll = -0.06 * s * k;
        break;
      }
      case 'hop': {
        // Crouch, a little hop (wings flicked), land turned.
        const crouch = u < 0.25 ? smooth(u / 0.25) : u > 0.75 ? smooth((1 - u) / 0.25) * 0.6 : 0;
        const air = u > 0.25 && u < 0.75 ? Math.sin((Math.PI * (u - 0.25)) / 0.5) : 0;
        p.hop = KARASU_IDLE.hopHeight * air - 0.012 * crouch;
        p.bodyPitch += 0.18 * crouch - 0.1 * air;
        p.legs = 0.5 * air;
        p.foldLift = [0.35 * air, 0.35 * air];
        p.tailPitch = 0.18 - 0.25 * air;
        break;
      }
      case 'look':
        if (g > 0) p.head = [gy, gp + 0.3 * g + 0.05 * env, 0.1 * env];
        else p.head = [this.lookYaw * smooth(u * 3) * smooth((1 - u) * 3 + 0.5), this.lookPitch * env, 0.1 * env];
        break;
    }
    return p;
  }

  /** Extra facing from the hops, the current hop's turn eased in. */
  facing(): number {
    if (this.kind !== 'hop') return this.turn;
    const u = Math.min(1, this.t / KARASU_IDLE.hop);
    return this.turn + this.side * KARASU_IDLE.hopTurn * smooth((u - 0.25) / 0.5);
  }
}
