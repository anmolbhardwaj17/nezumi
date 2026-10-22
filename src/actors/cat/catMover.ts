import type { Vec3Tuple } from '../../core/events';
import { arcY, catArc, type CatLinkKind, type CatPath, type CatPathStep } from '../../world/nav/catNav';
import type { CatGaitName } from './catGait';

/**
 * P4-008: the moving cat's feet on a cat nav path, pure. Walks the path's straight runs at its gait's speed (walk 1.0,
 * run 3.2, stalk 0.45 m/s, GAME.md "Chapter 3 systems"), easing in and out, slowing for corners and for what comes next
 * (a stop, a jump up, a drop), turning the body toward where it goes (on the spot when it has to turn round). A link is
 * prep (the crouch), air (a gravity arc from take off to landing, the same arc `catNav` tested clear) and land. Each
 * step reports what the body pose needs (`CatMoverState`): mode, progress, speed, the gait weights, the vertical speed
 * in the air. The gait clock advances by the distance the feet moved.
 */
export type CatGaitWant = 'walk' | 'run' | 'stalk';

export const CAT_SPEED = {
  walk: 1.0,
  run: 3.2,
  stalk: 0.45,
  /** Acceleration (m/s^2) per gait, braking. */
  accel: { walk: 2.6, run: 6.5, stalk: 1.2 },
  brake: 7,
  /** Body turn rate while moving (rad/s) per gait, and on the spot. */
  turn: { walk: 5.5, run: 4.2, stalk: 3.2 },
  turnInPlace: 4.5,
  /** Heading error over this turns on the spot first (rad). */
  turnFirst: 1.0,
  /** Speed into a take off: a jump up from a near stop, a drop at a walk, a leap at full speed. */
  into: { jump: 0.35, drop: 0.8, leap: 3.2 },
  /** Crouch before take off (s): from a stand, and at speed (a leap from a run hardly gathers). */
  prep: { jump: 0.24, drop: 0.1, leap: 0.18, leapRun: 0.07 },
  /** Landing (s): base plus per metre fallen, capped. */
  land: { base: 0.14, perDrop: 0.06, max: 0.36 },
} as const;

/** P4-011: `sit` and `curl` (asleep) are held poses set from outside (`drive`): the kitten follower. */
export type CatMoveMode = 'stand' | 'turn' | 'move' | 'prep' | 'air' | 'land' | 'sit' | 'curl' | 'crouch';

/**
 * P4-011: how long the body takes to settle into a held pose (s): sat down, curled up asleep. P4-009: Shiro's hunting
 * crouch (quick: the pounce tell is 0.45 s and must read crouched from its first third).
 */
export const CAT_HOLD_SETTLE = { sit: 0.45, curl: 0.9, crouch: 0.16 } as const;

/** P4-011: a hop in progress driven from outside (`CatMover.drive`): 0..1 through it, its take off and landing. */
export interface CatHopDrive {
  t: number;
  from: Vec3Tuple;
  to: Vec3Tuple;
}

export interface CatFlight {
  kind: CatLinkKind;
  from: Vec3Tuple;
  to: Vec3Tuple;
  arc: { apex: number; tUp: number; tDown: number; time: number };
  rise: number;
  dist: number;
  link?: string;
}

export interface CatMoverState {
  pos: Vec3Tuple;
  yaw: number;
  speed: number;
  mode: CatMoveMode;
  /** Seconds in the mode, and progress 0..1 through prep, air and land. */
  modeT: number;
  progress: number;
  flight: CatFlight | null;
  /** Vertical speed over the take off speed in the air (+1 leaving, -1 or below coming down). */
  vy: number;
  /** Yaw rate this step (rad/s). */
  turn: number;
  /** Distance the feet moved this step (m, horizontal). */
  moved: number;
  /** The surface the feet are on (path step), if known. */
  surface: string | null;
  /** Index of the path step it is heading for, and whether the path is done. */
  step: number;
  done: boolean;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (t: number): number => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};

export class CatMover {
  pos: Vec3Tuple;
  yaw: number;
  speed = 0;
  mode: CatMoveMode = 'stand';
  modeT = 0;
  gait: CatGaitWant = 'walk';
  /**
   * P4-011: speed scale of the gaits (1 Shiro; the kitten 0.5: its bolt is a run of 1.6 m/s). The gait weights read the speed
   * over it, so the kitten's body gallops at its own top speed.
   */
  pace = 1;
  private path: CatPathStep[] = [];
  private i = 0;
  private flight: CatFlight | null = null;
  private landFor = 0;
  private prepFor = 0;
  private lastTurn = 0;
  private moved = 0;
  /** P4-009: the crouch turns the body to this yaw (null: holds its heading). */
  private crouchFace: number | null = null;
  private surface: string | null = null;
  /** Every link flown since the last order (for scenarios and the brain): kind, gap, rise, where it took off and landed. */
  readonly flown: Array<{ kind: CatLinkKind; link?: string; from: Vec3Tuple; to: Vec3Tuple; rise: number; dist: number; time: number }> = [];

  constructor(pos: Vec3Tuple, yaw: number) {
    this.pos = [...pos];
    this.yaw = yaw;
  }

  /** Puts the cat somewhere, standing, with no order. */
  place(pos: Vec3Tuple, yaw: number, surface: string | null = null): void {
    this.pos = [...pos];
    this.yaw = yaw;
    this.speed = 0;
    this.setMode('stand');
    this.path = [];
    this.i = 0;
    this.flight = null;
    this.surface = surface;
    this.flown.length = 0;
  }

  /** Follow a found path at a gait (an empty or missing path stops it). Mid flight it lands first. */
  follow(path: CatPath | null, gait: CatGaitWant): void {
    this.gait = gait;
    this.standFace = null;
    this.path = path && path.found ? path.steps.map((s) => ({ ...s, pos: [...s.pos] as Vec3Tuple })) : [];
    this.i = 0;
    this.flown.length = 0;
    if ((this.mode === 'stand' || this.mode === 'sit' || this.mode === 'curl' || this.mode === 'crouch') && this.path.length) this.setMode('move');
  }

  /**
   * P4-009: crouch where it stands (Shiro's ambush wait and pounce tell), turning the body to `faceYaw` when given. Mid
   * flight it lands first (the order waits for the landing). A path order stands it up again.
   */
  crouch(faceYaw: number | null): void {
    this.crouchFace = faceYaw;
    if (this.mode === 'air' || this.mode === 'prep') return;
    this.path = [];
    this.i = 0;
    if (this.mode !== 'crouch') {
      this.setMode('crouch');
      this.speed = 0;
    }
  }

  /**
   * P4-009: the pounce: straight into the air to `to` from where it is (no prep: the tell was the crouch), a leap arc, then
   * the landing. Returns the flight.
   */
  leap(to: Vec3Tuple): CatFlight {
    const from: Vec3Tuple = [...this.pos];
    const arc = catArc('leap', from, to);
    this.flight = { kind: 'leap', from, to: [...to], arc, rise: to[1] - from[1], dist: Math.hypot(to[0] - from[0], to[2] - from[2]) };
    this.path = [{ pos: [...to], surface: this.surface ?? '', via: 'leap', from, rise: to[1] - from[1] }];
    this.i = 0;
    this.flown.length = 0;
    this.yaw = this.flight.dist > 0.02 ? Math.atan2(to[0] - from[0], to[2] - from[2]) : this.yaw;
    this.setMode('air');
    return this.flight;
  }

  stop(): void {
    this.path = [];
    this.i = 0;
  }

  /** P4-009: no order: stand where it is (out of a held crouch too), turning on the spot to `faceYaw` when given. */
  stand(faceYaw: number | null = null): void {
    this.path = [];
    this.i = 0;
    this.standFace = faceYaw;
    if (this.mode === 'crouch' || this.mode === 'sit' || this.mode === 'curl') this.setMode('stand');
  }

  /** P4-009: standing with no order, the body turns on the spot to this yaw (null: it keeps its heading). */
  private standFace: number | null = null;

  /** P4-009: standing still with no order (or held in a crouch): a new order can start at once. */
  get idle(): boolean {
    return this.i >= this.path.length && (this.mode === 'stand' || this.mode === 'turn' || this.mode === 'crouch');
  }

  get busy(): boolean {
    return this.mode !== 'stand' || this.i < this.path.length;
  }

  private setMode(m: CatMoveMode): void {
    this.mode = m;
    this.modeT = 0;
  }

  /** One fixed step. */
  step(dt: number): CatMoverState {
    const yaw0 = this.yaw;
    this.moved = 0;
    this.modeT += dt;
    switch (this.mode) {
      case 'stand':
      case 'turn':
      case 'move':
        this.stepGround(dt);
        break;
      case 'sit':
      case 'curl':
        // P4-011: a held pose (set by `drive`) holds until an order comes.
        if (this.path.length) this.stepGround(dt);
        break;
      case 'crouch':
        // P4-009: held until an order; it turns on the spot to its face.
        this.speed = 0;
        if (this.path.length) this.stepGround(dt);
        else if (this.crouchFace !== null) this.turnToward(this.crouchFace, CAT_SPEED.turnInPlace * 0.7, dt);
        break;
      case 'prep':
        this.stepPrep(dt);
        break;
      case 'air':
        this.stepAir();
        break;
      case 'land':
        if (this.modeT >= this.landFor) this.setMode(this.i < this.path.length ? 'move' : 'stand');
        break;
    }
    this.lastTurn = wrap(this.yaw - yaw0) / dt;
    return this.state();
  }

  state(): CatMoverState {
    const f = this.flight;
    const progress =
      this.mode === 'prep'
        ? clamp(this.modeT / Math.max(1e-3, this.prepFor), 0, 1)
        : this.mode === 'air' && f
          ? clamp(this.modeT / f.arc.time, 0, 1)
          : this.mode === 'land'
            ? clamp(this.modeT / Math.max(1e-3, this.landFor), 0, 1)
            : this.mode === 'sit' || this.mode === 'curl' || this.mode === 'crouch'
              ? clamp(this.modeT / CAT_HOLD_SETTLE[this.mode], 0, 1)
              : 0;
    let vy = 0;
    if (this.mode === 'air' && f) {
      // Over the larger of the take off and the landing speeds: -1 at the landing of a drop, +1 leaving a jump up.
      const g = 9.81;
      const v0 = g * f.arc.tUp;
      const v1 = g * f.arc.tDown;
      const t = this.modeT;
      vy = (t <= f.arc.tUp ? v0 - g * t : -g * (t - f.arc.tUp)) / Math.max(1, v0, v1);
    }
    return {
      pos: [...this.pos],
      yaw: this.yaw,
      speed: this.speed,
      mode: this.mode,
      modeT: this.modeT,
      progress,
      flight: this.mode === 'prep' || this.mode === 'air' || this.mode === 'land' ? f : null,
      vy,
      turn: this.lastTurn,
      moved: this.moved,
      surface: this.surface,
      step: this.i,
      done: !this.busy,
    };
  }

  /** The gait weights for the body at this speed (walk family below a trot, the gallop over it). */
  weights(): Record<CatGaitName, number> {
    const v = this.speed / this.pace;
    if (this.gait === 'stalk' && v < 0.8) return { walk: 0, stalk: 1, run: 0 };
    const r = smooth((v - 1.45) / 0.65);
    return { walk: 1 - r, stalk: 0, run: r };
  }

  private turnToward(want: number, rate: number, dt: number): void {
    const d = wrap(want - this.yaw);
    this.yaw = wrap(this.yaw + clamp(d, -rate * dt, rate * dt));
  }

  /**
   * P4-011: one step driven from outside (the kitten on its leader's trail, `CatWalker.drive`): the feet are put at `pos`
   * facing `yaw`; the mode follows from what they did (a move, a turn on the spot, standing), unless the owner holds a pose
   * (`hold`: sit, curl) or a hop is in progress (`hop`: the body takes the air pose at that point of the hop). No nav order.
   */
  drive(pos: Vec3Tuple, yaw: number, dt: number, o: { hold?: 'sit' | 'curl' | null; hop?: CatHopDrive | null } = {}): void {
    const moved = Math.hypot(pos[0] - this.pos[0], pos[2] - this.pos[2]);
    const raw = dt > 0 ? moved / dt : 0;
    this.speed += (raw - this.speed) * Math.min(1, dt * 14);
    if (this.speed < 0.01 && raw < 0.01) this.speed = 0;
    this.lastTurn = dt > 0 ? wrap(yaw - this.yaw) / dt : 0;
    this.moved = moved;
    this.pos = [pos[0], pos[1], pos[2]];
    this.yaw = yaw;
    this.path = [];
    this.i = 0;
    const hop = o.hop ?? null;
    const want: CatMoveMode = hop ? 'air' : o.hold ? o.hold : raw > 0.03 || this.speed > 0.05 ? 'move' : Math.abs(this.lastTurn) > 0.6 ? 'turn' : 'stand';
    if (want === 'air' && hop) {
      const arc = catArc('jump', hop.from, hop.to);
      this.flight = { kind: 'jump', from: [...hop.from], to: [...hop.to], arc, rise: hop.to[1] - hop.from[1], dist: Math.hypot(hop.to[0] - hop.from[0], hop.to[2] - hop.from[2]) };
      this.mode = 'air';
      this.modeT = clamp(hop.t, 0, 1) * arc.time;
      return;
    }
    if (want !== this.mode) this.setMode(want);
    else this.modeT += dt;
  }

  private stepGround(dt: number): void {
    const S = CAT_SPEED;
    const st = this.path[this.i];
    if (!st) {
      this.speed = Math.max(0, this.speed - S.brake * dt);
      // P4-009: turn on the spot to the face it was given (a hunter looking at a bang, a search spot).
      const f = this.standFace;
      if (f !== null && this.speed < 0.2 && Math.abs(wrap(f - this.yaw)) > 0.12) {
        this.turnToward(f, S.turnInPlace, dt);
        if (this.mode !== 'turn') this.setMode('turn');
        return;
      }
      if (this.mode !== 'stand') this.setMode('stand');
      return;
    }
    if (st.via !== 'walk') {
      // A link: crouch for it (turned to face it), then fly.
      this.beginLink(st);
      return;
    }
    const dx = st.pos[0] - this.pos[0];
    const dz = st.pos[2] - this.pos[2];
    const d = Math.hypot(dx, dz);
    // A step of a few mm (onto a take off point it already stands on) is taken as done: never turn round for it.
    if (d < 0.02 && (this.speed < 0.3 || d < 1e-4)) {
      this.pos = [st.pos[0], st.pos[1], st.pos[2]];
      this.surface = st.surface;
      this.i++;
      return;
    }
    const want = Math.atan2(dx, dz);
    const err = Math.abs(wrap(want - this.yaw));
    const vmax = S[this.gait] * this.pace;
    // Turn round on the spot first (a cat does not walk off sideways).
    if (err > S.turnFirst && this.speed < 0.35) {
      this.speed = Math.max(0, this.speed - S.brake * dt);
      this.turnToward(want, S.turnInPlace, dt);
      if (this.mode !== 'turn') this.setMode('turn');
      return;
    }
    if (this.mode !== 'move') this.setMode('move');
    // How fast it may be going at the end of this run: the next move asks for its speed, a corner for less.
    const next = this.path[this.i + 1];
    let vEnd = 0;
    if (next) {
      if (next.via === 'walk') {
        const nx = next.pos[0] - st.pos[0];
        const nz = next.pos[2] - st.pos[2];
        const turn = Math.abs(wrap(Math.atan2(nx, nz) - want));
        vEnd = Math.hypot(nx, nz) < 0.02 ? vmax : Math.max(0.35, vmax * (1 - turn / Math.PI) ** 1.6);
      } else if (next.via === 'leap') vEnd = Math.min(vmax, S.into.leap);
      else vEnd = Math.min(vmax, next.via === 'jump' ? S.into.jump : S.into.drop);
    }
    // A sharp heading error slows it while it turns into the run.
    const vTurn = vmax * clamp(1 - (err - 0.3) / 1.2, 0.25, 1);
    const vWant = Math.min(vmax, vTurn, Math.sqrt(vEnd * vEnd + 2 * S.brake * 0.8 * d));
    const acc = S.accel[this.gait] * this.pace;
    this.speed = this.speed < vWant ? Math.min(vWant, this.speed + acc * dt) : Math.max(vWant, this.speed - S.brake * dt);
    this.turnToward(want, S.turn[this.gait], dt);
    let move = this.speed * dt;
    if (move >= d) {
      this.pos = [st.pos[0], st.pos[1], st.pos[2]];
      this.moved += d;
      move -= d;
      this.surface = st.surface;
      this.i++;
      if (!this.path[this.i]) {
        this.speed = 0;
        this.setMode('stand');
      }
      return;
    }
    this.pos = [this.pos[0] + (dx / d) * move, st.pos[1], this.pos[2] + (dz / d) * move];
    this.moved += move;
  }

  private beginLink(st: CatPathStep): void {
    const from: Vec3Tuple = [...(st.from ?? this.pos)] as Vec3Tuple;
    const kind = st.via as CatLinkKind;
    const arc = catArc(kind, from, st.pos);
    this.flight = { kind, from, to: [...st.pos], arc, rise: st.rise ?? st.pos[1] - from[1], dist: Math.hypot(st.pos[0] - from[0], st.pos[2] - from[2]), ...(st.link ? { link: st.link } : {}) };
    const P = CAT_SPEED.prep;
    this.prepFor = kind === 'leap' ? (this.speed > 2 ? P.leapRun : P.leap) : kind === 'jump' ? P.jump : P.drop;
    this.setMode('prep');
  }

  private stepPrep(dt: number): void {
    const f = this.flight;
    if (!f) {
      this.setMode('move');
      return;
    }
    // Face the flight, slow to the crouch (a leap from a run keeps its speed into the air).
    const want = Math.atan2(f.to[0] - f.from[0], f.to[2] - f.from[2]);
    const err = Math.abs(wrap(want - this.yaw));
    this.turnToward(want, CAT_SPEED.turnInPlace * 1.6, dt);
    if (f.kind !== 'leap') this.speed = Math.max(0, this.speed - CAT_SPEED.brake * dt);
    // Glide the last few cm onto the take off point.
    const dx = f.from[0] - this.pos[0];
    const dz = f.from[2] - this.pos[2];
    const k = Math.min(1, dt * 12);
    this.pos = [this.pos[0] + dx * k, f.from[1], this.pos[2] + dz * k];
    if (this.modeT >= this.prepFor && err < 0.2) {
      this.pos = [...f.from];
      this.setMode('air');
    }
  }

  private stepAir(): void {
    const f = this.flight;
    if (!f) return;
    const s = clamp(this.modeT / f.arc.time, 0, 1);
    const px = f.from[0] + (f.to[0] - f.from[0]) * s;
    const pz = f.from[2] + (f.to[2] - f.from[2]) * s;
    this.moved = Math.hypot(px - this.pos[0], pz - this.pos[2]);
    this.pos = [px, arcY(f.from, f.arc, s), pz];
    this.speed = f.dist / f.arc.time;
    if (s >= 1) {
      this.pos = [...f.to];
      const st = this.path[this.i];
      this.surface = st?.surface ?? this.surface;
      this.flown.push({ kind: f.kind, ...(f.link ? { link: f.link } : {}), from: [...f.from], to: [...f.to], rise: f.rise, dist: +f.dist.toFixed(3), time: +f.arc.time.toFixed(3) });
      this.i++;
      const fall = Math.max(0, f.arc.apex - f.to[1]);
      const L = CAT_SPEED.land;
      this.landFor = Math.min(L.max, L.base + L.perDrop * fall);
      // A leap runs on out of the landing; a jump up or a drop lands near still.
      this.speed = f.kind === 'leap' ? Math.min(this.speed, CAT_SPEED[this.gait]) * 0.6 : 0.2;
      this.setMode('land');
    }
  }
}
