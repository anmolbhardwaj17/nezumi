import type { Vec3Tuple } from '../../core/events';
import { catArc } from '../../world/nav/catNav';
import { LURE, eatSpot } from '../../systems/foodLure';
import { SHIRO, leadAim, type ShiroGait, type ShiroRat } from './shiroBrain';

/**
 * P5-022 the hired market cat (GAME.md "Chapter 4 systems": Food lure), pure: no three, no physics, no bus. A heavy orange
 * tabby the Dobu-kai pay in fish: it guards a spot, springs an ambush on a trigger and can be turned by a fish scrap. The
 * actor (`marketCat.ts`) senses (sight with `MARKET_SIGHT`, hearing x1.5, the close sense) and does what the brain says on
 * the cat walker (go, stand, crouch, leap, the eating crouch). States:
 *
 *   lurk     before the trap springs: crouched out of the way at its lurk spot (it still sees a rat that walks into it).
 *   ambush   the trigger (`cat:ambush`): it runs from the lurk spot to its post.
 *   guard    stands at its post facing the way it watches (the exit). A heard rat noise turns its head and body to it a
 *            moment. A rat it sees: the chase (or the pounce at once when in reach).
 *   chase    runs at the rat; in reach with a clear leap: the pounce. Not seen for 2 s: back to its post.
 *   pounce   Shiro's pounce numbers (`SHIRO.pounce`): the 0.45 s tell, a led leap of at most 1.4 m, a catch within 0.12 m.
 *   recover  0.8 s after a missed pounce, then the chase (seen) or back to the post.
 *   lured    a fish scrap within 6 m (`CatSystem.lure`): it leaves its post and goes to it (a run when over 2.5 m off).
 *   eat      crouched at the scrap, head down, facing it, 5 s; a walk or a sneak behind it goes unheard (a sprint does not).
 *            Its eyes stay open: a rat that walks into its view is seen.
 *   return   walks back to its post.
 *   blind    pepper: 3 s with no sight, then back to its post. look: a firecracker, it looks at the bang 2 s.
 *   caught   the pounce landed on the rat (the caught flow runs).
 *
 * Hunting (chase, pounce, recover, caught) is never turned by a lure.
 */
export type MarketState = 'lurk' | 'ambush' | 'guard' | 'chase' | 'pounce' | 'recover' | 'lured' | 'eat' | 'return' | 'blind' | 'look' | 'caught';

export const MARKET = {
  /** Sight: 7 m in a 110 degree cone, a cat's night vision (light floor 0.15). Eye height of the standing cat. */
  sight: { range: 7, halfAngleDeg: 55, lightFloor: 0.15, eyeHeight: 0.24, fillRate: 3.0, decayPerSec: 0.3, decayDelay: 0.8 },
  hearing: 1.5,
  closeSense: 0.45,
  /** At its post (or the eating spot) within this (m). */
  arrive: 0.12,
  /** Further from its post than this while guarding: it walks back (m). */
  drift: 0.35,
  chase: { lostAfter: 2.0 },
  /** Seconds a heard rat noise holds its head (and body) turned to the noise. */
  heed: 1.5,
  /** While eating it hears only noises this loud (radius, m) or louder: a sprint, never a walk or a sneak. */
  eatHears: 2.0,
  blind: 3,
  look: 2,
  /** How far its post's watch point is set ahead of it (m): the head looks there while it guards. */
  watch: 2,
} as const;

/** A spot it stands at (its post, its lurk spot) and the way it faces there. */
export interface MarketSpot {
  at: Vec3Tuple;
  yaw: number;
}

export interface MarketSense {
  pos: Vec3Tuple;
  yaw: number;
  /** Its eyes (or the close sense) register the rat this step. */
  seen: boolean;
  rat: ShiroRat | null;
  /** A rat noise heard this step: where, and how loud (its radius, m). */
  heard: { pos: Vec3Tuple; radius: number } | null;
  /** A clear leap from it to the rat now. */
  clear: boolean;
  /** The rat stands on a surface it can land on. */
  landable: boolean;
  landAt(p: Vec3Tuple): boolean;
  /** The walker has no order left (arrived, or nothing to do). */
  arrived: boolean;
  /** The walker came down from the pounce leap this step. */
  landed: boolean;
}

export interface MarketCommand {
  move: 'stand' | 'go' | 'crouch' | 'leap';
  to: Vec3Tuple | null;
  gait: ShiroGait;
  face: Vec3Tuple | null;
  tell: number;
  look: Vec3Tuple | null;
  /** The eating crouch: head down over the scrap, chewing. */
  eat: boolean;
}

export type MarketEvent =
  | { type: 'state'; from: MarketState; to: MarketState; reason: string }
  | { type: 'ambush'; to: Vec3Tuple }
  | { type: 'lure'; scrap: string; at: Vec3Tuple; dist: number }
  | { type: 'eat'; scrap: string }
  | { type: 'ate'; scrap: string }
  | { type: 'leave'; scrap: string; why: string }
  | { type: 'tell'; aim: Vec3Tuple }
  | { type: 'leap'; from: Vec3Tuple; to: Vec3Tuple; time: number }
  | { type: 'land'; at: Vec3Tuple; hit: boolean; dist: number | null; why: string }
  | { type: 'detected' };

const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const r2 = (v: number): number => Math.round(v * 100) / 100;
const ahead = (s: MarketSpot, k: number): Vec3Tuple => [s.at[0] + Math.sin(s.yaw) * k, s.at[1], s.at[2] + Math.cos(s.yaw) * k];

const HUNTING: ReadonlySet<MarketState> = new Set(['chase', 'pounce', 'recover', 'caught']);

export class MarketCatBrain {
  state: MarketState;
  stateT = 0;
  readonly events: MarketEvent[] = [];
  readonly cmd: MarketCommand = { move: 'stand', to: null, gait: 'walk', face: null, tell: 0, look: null, eat: false };
  /** The scrap it goes to or eats, and where it stands to eat it. */
  scrap: { id: string; at: Vec3Tuple } | null = null;
  eatAt: { pos: Vec3Tuple; yaw: number } | null = null;
  /** The pounce: the aim, the leap once launched. */
  aim: Vec3Tuple | null = null;
  leap: { from: Vec3Tuple; to: Vec3Tuple; time: number } | null = null;
  private closest = Infinity;
  /** Seconds since it last saw the rat, and where. */
  unseen = Infinity;
  known: Vec3Tuple | null = null;
  blindT = 0;
  private lookAt: Vec3Tuple | null = null;
  private heedAt: Vec3Tuple | null = null;
  private heedT = 0;
  /** A pounce was reported as a detection (once per spell on the rat). */
  private reported = false;
  /**
   * P5-024 (M38, "it likes the fish more than the job"): turned for good by its paymaster's rival. Off the hunt it no longer
   * sees or hears the rat; after any meal it walks to its post (a new one when `turn` gave it) and lies there.
   */
  turned = false;

  constructor(
    public post: MarketSpot,
    readonly lurkSpot: MarketSpot | null = null,
  ) {
    this.state = lurkSpot ? 'lurk' : 'guard';
  }

  /** P5-024: turned for good (see `turned`), resting at `post` when given. A hunting cat finishes its hunt first. */
  turn(post?: MarketSpot | null): void {
    this.turned = true;
    if (post) this.post = { at: [...post.at], yaw: post.yaw };
    if (this.state === 'guard' || this.state === 'lurk' || this.state === 'look') this.set('return', 'turned');
  }

  /** On the hunt (chasing, pouncing, recovering, or it caught the rat): a lure does nothing to it. */
  get hunting(): boolean {
    return HUNTING.has(this.state);
  }

  /** Busy with a scrap (walking to it or eating it). */
  get busy(): boolean {
    return this.state === 'lured' || this.state === 'eat';
  }

  /** A fresh scrap may turn it now: not hunting, not busy with one, not blind, not caught. */
  get lurable(): boolean {
    return !this.hunting && !this.busy && this.state !== 'blind';
  }

  private set(to: MarketState, reason: string): void {
    const from = this.state;
    if (from === 'pounce') {
      this.leap = null;
      this.aim = null;
    }
    this.state = to;
    this.stateT = 0;
    this.events.push({ type: 'state', from, to, reason });
  }

  /** Leaves its scrap unfinished (called away). */
  private leaveScrap(why: string): void {
    if (this.scrap && this.busy) this.events.push({ type: 'leave', scrap: this.scrap.id, why });
    this.scrap = null;
    this.eatAt = null;
  }

  /** The trigger (`cat:ambush`): from its lurk spot it runs to its post. False when it is not lurking. */
  ambush(): boolean {
    if (this.state !== 'lurk') return false;
    this.events.push({ type: 'ambush', to: [...this.post.at] });
    this.set('ambush', 'trigger');
    return true;
  }

  /** A fish scrap at `at` turns it (when `lurable`): it goes over from `from` and eats. */
  lure(scrap: { id: string; at: Vec3Tuple }, from: Vec3Tuple): boolean {
    if (!this.lurable) return false;
    this.scrap = { id: scrap.id, at: [...scrap.at] };
    this.eatAt = eatSpot(from, scrap.at);
    this.events.push({ type: 'lure', scrap: scrap.id, at: [...scrap.at], dist: r2(flat(from, scrap.at)) });
    this.set('lured', 'scrap');
    return true;
  }

  /** The scrap it walks to went stale before it got there: back to its post. */
  scrapGone(id: string): void {
    if (this.state !== 'lured' || this.scrap?.id !== id) return;
    this.leaveScrap('stale');
    this.set('return', 'stale');
  }

  /** P4-007 pepper: blind `seconds` (not mid leap: it flies on), then back to its post. */
  pepper(seconds: number): void {
    if (this.state === 'caught') return;
    this.blindT = Math.max(this.blindT, seconds);
    if (this.state === 'pounce' && this.leap) return;
    this.leaveScrap('pepper');
    this.set('blind', 'pepper');
  }

  /** P4-007 firecracker: it looks at the bang 2 s (not on the hunt, not blind). */
  hearBang(at: Vec3Tuple): boolean {
    if (this.hunting || this.state === 'blind') return false;
    this.leaveScrap('bang');
    this.lookAt = [...at];
    this.set('look', 'bang');
    return true;
  }

  private canPounce(s: MarketSense): boolean {
    const r = s.rat;
    const P = SHIRO.pounce;
    if (!s.seen || !r || r.hidden || r.squeezed || !s.clear || !s.landable || Math.abs(r.pos[1] - s.pos[1]) >= 0.6) return false;
    if (flat(r.pos, s.pos) > P.range + P.maxLead) return false;
    return flat(leadAim(s.pos, r, s.landAt), s.pos) <= P.range;
  }

  /** It saw the rat: the pounce when in reach, else the chase. */
  private engage(s: MarketSense, reason: string): void {
    this.leaveScrap('seen');
    const r = s.rat;
    if (r && this.canPounce(s)) {
      this.set('pounce', reason);
      this.aim = leadAim(s.pos, r, s.landAt);
      this.events.push({ type: 'tell', aim: [...this.aim] });
      return;
    }
    this.set('chase', reason);
  }

  tick(dt: number, sense: MarketSense): MarketCommand {
    // P5-024: a turned cat off the hunt neither sees nor hears the rat.
    const s: MarketSense = this.turned && !this.hunting ? { ...sense, seen: false, heard: null } : sense;
    this.stateT += dt;
    const c = this.cmd;
    c.move = 'stand';
    c.to = null;
    c.gait = 'walk';
    c.face = null;
    c.tell = 0;
    c.look = null;
    c.eat = false;
    if (this.blindT > 0) this.blindT = Math.max(0, this.blindT - dt);
    const r = s.rat;
    if (s.seen && r) {
      this.unseen = 0;
      this.known = [...r.pos];
    } else this.unseen += dt;
    this.heedT = Math.max(0, this.heedT - dt);
    if (s.heard) {
      const calm = this.state === 'guard' || this.state === 'return' || this.state === 'lurk';
      const loud = (this.state === 'eat' || this.state === 'lured') && s.heard.radius >= MARKET.eatHears;
      if (calm || loud) {
        this.heedAt = [...s.heard.pos];
        this.heedT = MARKET.heed;
        if (loud) {
          this.leaveScrap('heard');
          this.set('guard', 'heard');
        }
      }
    }
    const P = SHIRO.pounce;
    switch (this.state) {
      case 'lurk': {
        const L = this.lurkSpot ?? this.post;
        if (s.seen) return this.after(s, 'seen');
        c.move = 'crouch';
        c.face = ahead(L, 1);
        c.look = this.heedT > 0 ? this.heedAt : null;
        break;
      }
      case 'ambush':
        if (s.seen) return this.after(s, 'seen');
        if (flat(s.pos, this.post.at) <= MARKET.arrive || (s.arrived && this.stateT > 0.2)) {
          this.set('guard', 'arrived');
          break;
        }
        c.move = 'go';
        c.to = this.post.at;
        c.gait = 'run';
        break;
      case 'return':
        if (s.seen) return this.after(s, 'seen');
        if (flat(s.pos, this.post.at) <= MARKET.arrive || (s.arrived && this.stateT > 0.2)) {
          this.set('guard', 'arrived');
          break;
        }
        c.move = 'go';
        c.to = this.post.at;
        c.look = this.heedT > 0 ? this.heedAt : null;
        break;
      case 'guard':
        if (s.seen) return this.after(s, 'seen');
        if (flat(s.pos, this.post.at) > MARKET.drift) {
          c.move = 'go';
          c.to = this.post.at;
          break;
        }
        // P5-024: a turned cat lies at its post (the crouch), facing the way it rests.
        c.move = this.turned ? 'crouch' : 'stand';
        c.face = this.heedT > 0 && this.heedAt ? this.heedAt : ahead(this.post, MARKET.watch);
        c.look = this.heedT > 0 ? this.heedAt : ahead(this.post, MARKET.watch);
        break;
      case 'lured': {
        if (s.seen) return this.after(s, 'seen');
        const E = this.eatAt;
        const S = this.scrap;
        if (!E || !S) {
          this.set('return', 'no_scrap');
          break;
        }
        const d = flat(s.pos, E.pos);
        if (d <= MARKET.arrive + 0.05) {
          this.events.push({ type: 'eat', scrap: S.id });
          this.set('eat', 'scrap');
          c.move = 'crouch';
          c.face = S.at;
          c.look = S.at;
          c.eat = true;
          break;
        }
        // No way there (it stopped short): it gives the scrap up.
        if (s.arrived && this.stateT > 0.5 && d > 0.4) {
          this.leaveScrap('no_route');
          this.set('return', 'no_route');
          break;
        }
        c.move = 'go';
        c.to = E.pos;
        c.gait = flat(s.pos, S.at) > LURE.runOver ? 'run' : 'walk';
        c.look = S.at;
        break;
      }
      case 'eat': {
        const S = this.scrap;
        if (s.seen) return this.after(s, 'seen');
        if (!S) {
          this.set('return', 'no_scrap');
          break;
        }
        if (this.stateT >= LURE.eat - 1e-9) {
          this.events.push({ type: 'ate', scrap: S.id });
          this.scrap = null;
          this.eatAt = null;
          this.set('return', 'ate');
          break;
        }
        c.move = 'crouch';
        c.face = S.at;
        c.look = S.at;
        c.eat = true;
        break;
      }
      case 'chase': {
        if (s.seen && this.canPounce(s)) return this.after(s, 'in_reach');
        if (!s.seen && this.unseen >= MARKET.chase.lostAfter) {
          this.set('return', 'lost');
          break;
        }
        const K = this.known;
        if (!K) {
          this.set('return', 'lost');
          break;
        }
        c.move = 'go';
        c.to = K;
        c.gait = 'run';
        c.look = K;
        break;
      }
      case 'pounce':
        this.pounce(s);
        break;
      case 'recover':
        // It turns on the spot to where it last saw the rat.
        c.face = this.known;
        c.look = this.known;
        if (this.stateT >= P.recover) {
          if (s.seen) return this.after(s, 'recovered');
          this.set('return', 'recovered');
        }
        break;
      case 'blind':
        if (this.blindT <= 0) this.set('return', 'pepper_over');
        break;
      case 'look':
        c.face = this.lookAt;
        c.look = this.lookAt;
        if (this.stateT >= MARKET.look) this.set('return', 'looked');
        break;
      case 'caught':
        break;
    }
    return c;
  }

  /** Seen in a calm state: the pounce when in reach, else the chase. Returns the command. */
  private after(s: MarketSense, reason: string): MarketCommand {
    this.engage(s, reason);
    if (this.state === 'pounce') this.pounce(s);
    else {
      const c = this.cmd;
      c.move = 'go';
      c.to = this.known;
      c.gait = 'run';
      c.look = this.known;
    }
    return this.cmd;
  }

  private pounce(s: MarketSense): void {
    const c = this.cmd;
    const P = SHIRO.pounce;
    const r = s.rat;
    if (!this.leap) {
      if (r && (r.hidden || r.squeezed)) {
        this.set('return', r.squeezed ? 'squeezed' : 'hid');
        return;
      }
      const A = this.aim ?? s.pos;
      c.move = 'crouch';
      c.face = A;
      c.look = A;
      c.tell = 1;
      if (this.stateT < P.tell - 1e-6) return;
      const d = flat(A, s.pos);
      const k = d > P.range ? P.range / d : 1;
      const to: Vec3Tuple = [s.pos[0] + (A[0] - s.pos[0]) * k, A[1], s.pos[2] + (A[2] - s.pos[2]) * k];
      const time = catArc('leap', s.pos, to).time;
      this.leap = { from: [...s.pos], to, time };
      if (!this.reported) {
        this.reported = true;
        this.events.push({ type: 'detected' });
      }
      this.events.push({ type: 'leap', from: [...s.pos], to: [...to], time: r2(time) });
      this.closest = Infinity;
      c.move = 'leap';
      c.to = to;
      return;
    }
    const L = this.leap.to;
    if (r && this.stateT >= P.tell + this.leap.time - P.paws) this.closest = Math.min(this.closest, flat(r.pos, L));
    if (!s.landed && this.stateT < P.tell + this.leap.time + 0.1) return;
    const dist = r ? Math.min(this.closest, flat(r.pos, L)) : null;
    let why = 'missed';
    if (!r) why = 'no rat';
    else if (this.blindT > 0) why = 'blind';
    else if (r.hidden || r.squeezed) why = r.squeezed ? 'squeezed' : 'hidden';
    else if (r.dodging) why = 'dodge';
    else if (Math.abs(r.pos[1] - L[1]) > P.catchHeight) why = 'height';
    const hit = why === 'missed' && dist !== null && dist <= P.catch;
    this.events.push({ type: 'land', at: [...L], hit, dist: dist === null ? null : r2(dist), why: hit ? 'caught' : why });
    if (hit) return this.set('caught', 'pounce');
    if (this.blindT > 0) return this.set('blind', 'pepper');
    this.set('recover', 'missed');
  }

  describe(): { state: MarketState; t: number; scrap: string | null; eatAt: Vec3Tuple | null; aim: Vec3Tuple | null; leap: { from: Vec3Tuple; to: Vec3Tuple; time: number } | null; unseen: number; blind: number } {
    return {
      state: this.state,
      t: +this.stateT.toFixed(3),
      scrap: this.scrap?.id ?? null,
      eatAt: this.eatAt ? [...this.eatAt.pos] : null,
      aim: this.aim,
      leap: this.leap,
      unseen: Number.isFinite(this.unseen) ? +this.unseen.toFixed(2) : -1,
      blind: +this.blindT.toFixed(3),
    };
  }
}
