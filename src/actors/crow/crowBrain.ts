import type { Vec3Tuple } from '../../core/events';
import { CROW, crowSwoopDebug } from './tuning';

/**
 * The crow's AI and flight (P4-006), pure (no three.js, no physics): the runtime gives it what it senses each fixed step
 * and draws where it flies.
 *
 *   circle   glides round its circle 6 to 10 m over the roof (flap bursts between glides); a rat in the open within 8 m
 *            across starts the lock (unless it is cooling down)
 *   lock     keeps circling, the circle drifting over the rat and dropping a little; the rat out of the open (cover, a hide,
 *            a squeeze) or out of range breaks it (`lost`); `CROW.lock` s of it starts the dive
 *   dive     a stoop from where it is to the spot over `CROW.dive.time` s: the spot follows the rat until `dive.aimFix` s
 *            before impact (`aim`), then stays. Cover at any time aborts it (`miss` cover); a dodge any time in it makes it
 *            miss (`miss` dodge); at impact a rat within `hit.radius` of the spot is hit (`hit`), else `miss` out
 *   recover  pulls up along the dive and climbs back to its circle (`CROW.recover` s); `CROW.cooldown` s after the strike
 *            (or the abort) it may lock again
 *   roost    at night: perched at its roost, blind; by day it takes off again (`wake`)
 */
export type CrowMode = 'circle' | 'lock' | 'dive' | 'recover' | 'roost';

export interface CrowHome {
  /** A point on the roof under the circle's centre (y is the roof height). */
  center: Vec3Tuple;
  radius: number;
  /** Circling height over the roof (m). */
  height: number;
  /** Where it perches at night, and its facing there. */
  roost: Vec3Tuple;
  roostYaw: number;
  /** +1 counter clockwise seen from above (x east, z north), -1 clockwise. */
  dir: 1 | -1;
  /** Start angle on the circle (rad) and the bob's phase (rad). */
  phase: number;
}

export interface CrowSense {
  /** The rat's feet, or null (no rat, knocked out). */
  rat: Vec3Tuple | null;
  /** The rat is in the open for this crow: nothing within 0.6 m over it, not hidden or squeezed, a clear line. */
  open: boolean;
  /** The rat is in its dodge this step. */
  dodging: boolean;
  night: boolean;
  /**
   * P7-437: the player camera's flat forward (unit x, z), or null with none (tests, staging): a lock lines its stoop up
   * `CROW.line.reach` m out along it, so the dive comes in from in front of the lens.
   */
  view?: [number, number] | null;
}

export type CrowPhase = 'lock' | 'lost' | 'dive' | 'aim' | 'hit' | 'miss' | 'roost' | 'wake' | 'swoop' | 'strike';
export type CrowWhy = 'cover' | 'dodge' | 'out' | 'night' | 'range';

export interface CrowEvent {
  phase: CrowPhase;
  why?: CrowWhy;
  pos: Vec3Tuple;
  /** The dive's spot (dive, aim, hit, miss). */
  spot?: Vec3Tuple;
  /** The dive's horizontal direction (unit x, z) at a hit or miss: the knockback goes this way. */
  dir?: [number, number];
  /** The rat's horizontal distance from the spot at impact (m). */
  dist?: number;
}

const hdist = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const r4 = (x: number): number => Math.round(x * 10000) / 10000;

export class CrowBrain {
  mode: CrowMode = 'circle';
  /** Time in the current mode (s). */
  t = 0;
  /** Time since spawn (s): the bob and the flap bursts. */
  age = 0;
  lockT = 0;
  /**
   * P7-178: extra lock time (s) for this lock only (M22's first dive, the taught one: the camera shows the crow overhead and
   * the line goes up before the dive). Reset when the lock ends (a dive, a lost lock).
   */
  lockExtra = 0;
  cooldown = 0;
  readonly pos: Vec3Tuple;
  /** Velocity of the last step (m/s). */
  readonly vel: Vec3Tuple = [0, 0, 0];
  yaw = 0;
  /** The circle now: centre (x, z), angle on it, height over the roof. */
  cx: number;
  cz: number;
  theta: number;
  alt: number;
  spot: Vec3Tuple | null = null;
  aimFixed = false;
  dodged = false;
  diveFrom: Vec3Tuple | null = null;
  /** P4-034: the dive is a scripted swoop at a fixed spot (not at the rat): no rat is hit, cover and dodges do nothing. */
  swooping = false;
  /** P7-437: how far the crow has left its circle for the lined up loop in the view (0..1, `CROW.line.blend`). */
  lineW = 0;
  /**
   * P7-437: where the crow senses from: its circle place in a lock, and in a dive the old stoop from that place
   * (`divePoint`). The line up and the straight stoop are how it is drawn; range, the line to the rat (cover) and so
   * when a lock is lost or a dive breaks stay as they were before the line up, so the crows are no harder or easier.
   */
  readonly sightPos: Vec3Tuple = [0, 0, 0];
  private ghostFrom: Vec3Tuple | null = null;
  /** P7-437: the lined up loop's centre (x, y, z) last set in a lock; the crow eases back from it to its circle. */
  private lineAt: [number, number, number] | null = null;
  private recoverFrom: Vec3Tuple = [0, 0, 0];
  private pullDir: [number, number] = [0, 1];
  /** The last strike's result, for the debug snapshot. */
  last: CrowEvent | null = null;

  constructor(
    readonly home: CrowHome,
    night = false,
  ) {
    this.cx = home.center[0];
    this.cz = home.center[2];
    this.theta = home.phase;
    this.alt = home.height;
    this.pos = [0, 0, 0];
    if (night) this.enterRoost();
    else this.placeOnCircle();
  }

  get groundY(): number {
    return this.home.center[1];
  }

  /** Lock time this lock needs before the dive (s): `CROW.lock` plus a taught dive's `lockExtra`. */
  get lockNeed(): number {
    return CROW.lock + this.lockExtra;
  }

  /** Lock progress 0..1 (the HUD eye's fill), 1 through the dive. */
  get lockFill(): number {
    if (this.mode === 'dive') return 1;
    return this.mode === 'lock' ? Math.min(1, this.lockT / this.lockNeed) : 0;
  }

  /** Dive progress 0..1 (the shadow telegraph), or null outside a dive. */
  get diveU(): number | null {
    return this.mode === 'dive' ? Math.min(1, this.t / CROW.dive.time) : null;
  }

  private bobY(): number {
    return CROW.circle.bob * Math.sin((2 * Math.PI * this.age) / CROW.circle.bobPeriod + this.home.phase);
  }

  private syncSight(): void {
    this.sightPos[0] = this.pos[0];
    this.sightPos[1] = this.pos[1];
    this.sightPos[2] = this.pos[2];
  }

  /** On the circle now; the sense point too (P7-437: the line up then moves only the drawn crow). */
  private placeOnCircle(): void {
    const r = this.home.radius;
    this.pos[0] = this.cx + r * Math.cos(this.theta);
    this.pos[1] = this.groundY + this.alt + this.bobY();
    this.pos[2] = this.cz + r * Math.sin(this.theta);
    this.syncSight();
    // Facing along the circle.
    const d = this.home.dir;
    this.yaw = Math.atan2(-Math.sin(this.theta) * d, Math.cos(this.theta) * d);
  }

  private enterRoost(): void {
    this.mode = 'roost';
    this.lineW = 0;
    this.lineAt = null;
    this.t = 0;
    this.lockT = 0;
    this.lockExtra = 0;
    this.spot = null;
    this.pos[0] = this.home.roost[0];
    this.pos[1] = this.home.roost[1];
    this.pos[2] = this.home.roost[2];
    this.syncSight();
    this.yaw = this.home.roostYaw;
  }

  private startRecover(dir: [number, number]): void {
    this.mode = 'recover';
    this.t = 0;
    this.recoverFrom = [this.pos[0], this.pos[1], this.pos[2]];
    const len = Math.hypot(dir[0], dir[1]);
    this.pullDir = len > 1e-6 ? [dir[0] / len, dir[1] / len] : [Math.sin(this.yaw), Math.cos(this.yaw)];
    this.cooldown = CROW.cooldown;
    this.lockT = 0;
    this.lockExtra = 0;
  }

  /** Joins the circle where it is, flying along `h` (unit x, z). */
  private joinCircle(h: [number, number]): void {
    const r = this.home.radius;
    this.theta = this.home.dir === 1 ? Math.atan2(-h[0], h[1]) : Math.atan2(h[0], -h[1]);
    this.cx = this.pos[0] - r * Math.cos(this.theta);
    this.cz = this.pos[2] - r * Math.sin(this.theta);
    this.alt = this.pos[1] - this.groundY - this.bobY();
    this.mode = 'circle';
    this.t = 0;
  }

  private diveDir(): [number, number] {
    const f = this.diveFrom;
    const s = this.spot;
    if (!f || !s) return [Math.sin(this.yaw), Math.cos(this.yaw)];
    const dx = s[0] - f[0];
    const dz = s[2] - f[2];
    const len = Math.hypot(dx, dz);
    return len > 1e-6 ? [dx / len, dz / len] : [Math.sin(this.yaw), Math.cos(this.yaw)];
  }

  /**
   * P7-437: a dive at the rat: a straight stoop from `from` to the strike point over `spot`, speeding up (`dive.stoopPow`).
   * Seen from a camera behind the rat with the crow lined up in front, it only ever comes down the frame toward the rat.
   */
  static stoopPoint(from: Vec3Tuple, spot: Vec3Tuple, t: number): Vec3Tuple {
    const u = Math.min(1, Math.max(0, t / CROW.dive.time));
    const k = u ** CROW.dive.stoopPow;
    const ty = spot[1] + CROW.dive.strikeY;
    return [from[0] + (spot[0] - from[0]) * k, from[1] + (ty - from[1]) * k, from[2] + (spot[2] - from[2]) * k];
  }

  /**
   * P7-437: the lined up loop: blends the crow from its circle place toward a small loop `CROW.line.reach` m out from the
   * rat along the view (in a lock with a view), or back to the circle (else). Call after `placeOnCircle`.
   */
  private lineUp(dt: number, s: CrowSense, locking: boolean): void {
    const L = CROW.line;
    const v = s.view;
    const on = locking && !!v && !!s.rat && !crowSwoopDebug.old;
    if (on && v && s.rat) {
      const len = Math.hypot(v[0], v[1]);
      if (len > 1e-6) this.lineAt = [s.rat[0] + (v[0] / len) * L.reach, s.rat[1] + L.height, s.rat[2] + (v[1] / len) * L.reach];
    }
    this.lineW = Math.max(0, Math.min(1, this.lineW + (on && this.lineAt ? dt : -dt) / L.blend));
    if (this.lineW <= 0 || !this.lineAt) {
      if (this.lineW <= 0) this.lineAt = null;
      return;
    }
    const k = this.lineW * this.lineW * (3 - 2 * this.lineW);
    const lx = this.lineAt[0] + L.loop * Math.cos(this.theta);
    const lz = this.lineAt[2] + L.loop * Math.sin(this.theta);
    const ly = this.lineAt[1] + 0.15 * Math.sin(this.theta * 2);
    this.pos[0] += (lx - this.pos[0]) * k;
    this.pos[1] += (ly - this.pos[1]) * k;
    this.pos[2] += (lz - this.pos[2]) * k;
  }

  /** The dive's point at time `t` from `from` to the strike point over `spot`. */
  static divePoint(from: Vec3Tuple, spot: Vec3Tuple, t: number): Vec3Tuple {
    const u = Math.min(1, Math.max(0, t / CROW.dive.time));
    const eh = 1 - (1 - u) * (1 - u);
    const ev = u ** CROW.dive.dropPow;
    const ty = spot[1] + CROW.dive.strikeY;
    return [from[0] + (spot[0] - from[0]) * eh, from[1] + (ty - from[1]) * ev, from[2] + (spot[2] - from[2]) * eh];
  }

  /** Whether this crow can see the rat now (open, in range, not cooling down is checked by the caller). */
  sees(s: CrowSense): boolean {
    return s.rat !== null && s.open && hdist(this.sightPos, s.rat) <= CROW.sight.across;
  }

  step(dt: number, s: CrowSense): CrowEvent[] {
    const ev: CrowEvent[] = [];
    const px = this.pos[0];
    const py = this.pos[1];
    const pz = this.pos[2];
    this.age += dt;
    this.t += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    const at = (): Vec3Tuple => [r4(this.pos[0]), r4(this.pos[1]), r4(this.pos[2])];
    switch (this.mode) {
      case 'roost': {
        if (!s.night) {
          // Take off from the perch along its facing.
          this.startRecover([Math.sin(this.home.roostYaw), Math.cos(this.home.roostYaw)]);
          this.cooldown = 0;
          ev.push({ phase: 'wake', pos: at() });
        }
        break;
      }
      case 'circle':
      case 'lock': {
        if (s.night) {
          if (this.mode === 'lock') ev.push({ phase: 'lost', why: 'night', pos: at() });
          this.enterRoost();
          ev.push({ phase: 'roost', pos: at() });
          break;
        }
        const C = CROW.circle;
        const locked = this.mode === 'lock' && s.rat;
        const tx = locked && s.rat ? s.rat[0] : this.home.center[0];
        const tz = locked && s.rat ? s.rat[2] : this.home.center[2];
        const dx = tx - this.cx;
        const dz = tz - this.cz;
        const dl = Math.hypot(dx, dz);
        const step = C.drift * dt;
        if (dl > 1e-6) {
          const k = Math.min(1, step / dl);
          this.cx += dx * k;
          this.cz += dz * k;
        }
        const wantAlt = this.mode === 'lock' ? C.lockHeight : this.home.height;
        this.alt += Math.max(-C.climb * dt, Math.min(C.climb * dt, wantAlt - this.alt));
        this.theta += (this.home.dir * C.speed * dt) / this.home.radius;
        this.placeOnCircle();
        this.lineUp(dt, s, this.mode === 'lock');
        // P7-178: a taught lock (`lockExtra`) holds while the rat stays in the open: only cover breaks it, not its edge of range.
        const sees = this.sees(s) || (this.mode === 'lock' && this.lockExtra > 0 && s.rat !== null && s.open);
        if (this.mode === 'circle') {
          if (sees && this.cooldown <= 0) {
            this.mode = 'lock';
            this.t = 0;
            this.lockT = 0;
            ev.push({ phase: 'lock', pos: at() });
          }
        } else if (!sees) {
          this.mode = 'circle';
          this.t = 0;
          this.lockT = 0;
          this.lockExtra = 0;
          ev.push({ phase: 'lost', why: s.rat && !s.open ? 'cover' : 'range', pos: at() });
        } else {
          this.lockT += dt;
          if (this.lockT >= this.lockNeed - 1e-9 && s.rat) {
            this.lockExtra = 0;
            this.lineW = 0;
            this.lineAt = null;
            this.ghostFrom = [this.sightPos[0], this.sightPos[1], this.sightPos[2]];
            this.mode = 'dive';
            this.t = 0;
            this.diveFrom = [this.pos[0], this.pos[1], this.pos[2]];
            this.spot = [s.rat[0], s.rat[1], s.rat[2]];
            this.aimFixed = false;
            this.dodged = false;
            ev.push({ phase: 'dive', pos: at(), spot: [...this.spot] as Vec3Tuple });
          }
        }
        break;
      }
      case 'dive': {
        if (this.swooping) {
          // P4-034: the scripted swoop flies its stoop onto the fixed spot, strikes (the target, never the rat), pulls up.
          const from = this.diveFrom ?? this.pos;
          const spot = this.spot ?? from;
          const p = CrowBrain.divePoint(from, spot, this.t);
          this.pos[0] = p[0];
          this.pos[1] = p[1];
          this.pos[2] = p[2];
          if (this.t >= CROW.dive.time - 1e-9) {
            const dir = this.diveDir();
            const e: CrowEvent = { phase: 'strike', pos: at(), spot: [...spot] as Vec3Tuple, dir: [r4(dir[0]), r4(dir[1])] };
            ev.push(e);
            this.last = e;
            this.swooping = false;
            this.startRecover(dir);
          }
          break;
        }
        if (s.dodging) this.dodged = true;
        if (s.rat && !s.open) {
          ev.push({ phase: 'miss', why: 'cover', pos: at(), ...(this.spot ? { spot: [...this.spot] as Vec3Tuple } : {}) });
          this.last = ev[ev.length - 1] ?? null;
          this.startRecover([this.vel[0], this.vel[2]]);
          break;
        }
        const T = CROW.dive.time;
        if (!this.aimFixed && s.rat && this.spot) {
          this.spot[0] = s.rat[0];
          this.spot[1] = s.rat[1];
          this.spot[2] = s.rat[2];
        }
        if (!this.aimFixed && this.t >= T - CROW.dive.aimFix - 1e-9) {
          this.aimFixed = true;
          ev.push({ phase: 'aim', pos: at(), ...(this.spot ? { spot: [...this.spot] as Vec3Tuple } : {}) });
        }
        const from = this.diveFrom ?? this.pos;
        const spot = this.spot ?? from;
        const p = crowSwoopDebug.old ? CrowBrain.divePoint(from, spot, this.t) : CrowBrain.stoopPoint(from, spot, this.t);
        const g = CrowBrain.divePoint(this.ghostFrom ?? from, spot, this.t);
        this.sightPos[0] = g[0];
        this.sightPos[1] = g[1];
        this.sightPos[2] = g[2];
        this.pos[0] = p[0];
        this.pos[1] = p[1];
        this.pos[2] = p[2];
        if (this.t >= T - 1e-9) {
          const dir = this.diveDir();
          const dist = s.rat ? hdist(s.rat, spot) : Infinity;
          const dy = s.rat ? Math.abs(s.rat[1] - spot[1]) : Infinity;
          const base = { pos: at(), spot: [...spot] as Vec3Tuple, dir: [r4(dir[0]), r4(dir[1])] as [number, number], dist: Number.isFinite(dist) ? r4(dist) : -1 };
          let e: CrowEvent;
          if (this.dodged) e = { phase: 'miss', why: 'dodge', ...base };
          else if (dist > CROW.hit.radius || dy > CROW.hit.dy) e = { phase: 'miss', why: 'out', ...base };
          else e = { phase: 'hit', ...base };
          ev.push(e);
          this.last = e;
          this.startRecover(dir);
        }
        break;
      }
      case 'recover': {
        const u = Math.min(1, this.t / CROW.recover);
        const f = this.recoverFrom;
        const top = this.groundY + this.home.height;
        // Pulls up hard at once, then eases into the circle's height while it flies on along the dive.
        const lift = 1 - (1 - u) * (1 - u);
        const run = CROW.pullUp * this.t * (1 - 0.35 * u);
        this.pos[0] = f[0] + this.pullDir[0] * run;
        this.pos[1] = f[1] + (top - f[1]) * lift;
        this.pos[2] = f[2] + this.pullDir[1] * run;
        if (u >= 1) {
          if (s.night) {
            this.enterRoost();
            ev.push({ phase: 'roost', pos: at() });
          } else this.joinCircle(this.pullDir);
        }
        break;
      }
    }
    if (this.mode === 'recover' || this.mode === 'roost') this.syncSight();
    if (dt > 0) {
      this.vel[0] = (this.pos[0] - px) / dt;
      this.vel[1] = (this.pos[1] - py) / dt;
      this.vel[2] = (this.pos[2] - pz) / dt;
      if (this.mode !== 'roost' && Math.hypot(this.vel[0], this.vel[2]) > 0.2) this.yaw = Math.atan2(this.vel[0], this.vel[2]);
    }
    return ev;
  }

  /**
   * P4-034: a scripted swoop (M30: Karasu dives at the white cat): a stoop from where it is (its roost too) onto `spot` over
   * `CROW.dive.time`, the spot fixed from the start, then the usual pull up (`strike` at impact). It hits no rat.
   */
  swoop(spot: Vec3Tuple): CrowEvent {
    this.mode = 'dive';
    this.t = 0;
    this.diveFrom = [this.pos[0], this.pos[1], this.pos[2]];
    this.spot = [...spot] as Vec3Tuple;
    this.aimFixed = true;
    this.dodged = false;
    this.swooping = true;
    this.ghostFrom = null;
    this.cooldown = CROW.cooldown;
    return { phase: 'swoop', pos: [r4(this.pos[0]), r4(this.pos[1]), r4(this.pos[2])], spot: [...spot] as Vec3Tuple };
  }

  /**
   * Staging (stills only): holds the crow `t` s into a dive from `from` onto `spot` (the spot already fixed when `t` is
   * past the aim time), or back on its circle at angle `theta`. Deterministic: no events, nothing sensed.
   */
  stageDive(from: Vec3Tuple, spot: Vec3Tuple, t: number): void {
    this.mode = 'dive';
    this.t = t;
    this.diveFrom = [...from] as Vec3Tuple;
    this.spot = [...spot] as Vec3Tuple;
    this.aimFixed = t >= CROW.dive.time - CROW.dive.aimFix;
    this.dodged = false;
    const p = CrowBrain.divePoint(from, spot, t);
    const q = CrowBrain.divePoint(from, spot, Math.max(0, t - 1 / 60));
    this.pos[0] = p[0];
    this.pos[1] = p[1];
    this.pos[2] = p[2];
    this.ghostFrom = [...from] as Vec3Tuple;
    this.syncSight();
    this.vel[0] = (p[0] - q[0]) * 60;
    this.vel[1] = (p[1] - q[1]) * 60;
    this.vel[2] = (p[2] - q[2]) * 60;
    if (Math.hypot(this.vel[0], this.vel[2]) > 0.05) this.yaw = Math.atan2(this.vel[0], this.vel[2]);
  }

  /**
   * P7-178: breaks a lock without a sense (a taught dive holds the other crows off): back to circling, `cooldown` s before it
   * may lock again. True when it was locking.
   */
  calm(cooldown: number): boolean {
    const was = this.mode === 'lock';
    if (was) {
      this.mode = 'circle';
      this.t = 0;
      this.lockT = 0;
      this.lockExtra = 0;
    }
    if (this.mode !== 'dive') this.cooldown = Math.max(this.cooldown, cooldown);
    return was;
  }

  stageCircle(theta: number, o: { center?: [number, number]; alt?: number } = {}): void {
    this.mode = 'circle';
    this.lineW = 0;
    this.lineAt = null;
    this.t = 0;
    this.lockT = 0;
    this.lockExtra = 0;
    this.spot = null;
    this.theta = theta;
    if (o.center) {
      this.cx = o.center[0];
      this.cz = o.center[1];
    }
    if (o.alt !== undefined) this.alt = o.alt;
    this.placeOnCircle();
    const d = this.home.dir;
    const sp = CROW.circle.speed;
    this.vel[0] = -Math.sin(theta) * d * sp;
    this.vel[1] = 0;
    this.vel[2] = Math.cos(theta) * d * sp;
  }

  stageRoost(): void {
    this.enterRoost();
    this.vel[0] = this.vel[1] = this.vel[2] = 0;
  }
}
