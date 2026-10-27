import type { Vec3Tuple } from '../../core/events';
import { CAT_MOVES, catArc, type CatNav } from '../../world/nav/catNav';

/**
 * P4-009 Shiro, the hunter (GAME.md "Chapter 3 systems" Shiro and "AI archetypes" Shiro). Pure: no three, no physics, no
 * bus. The actor (`shiro.ts`) senses (sight with `SHIRO_SIGHT`, hearing x1.5, cat nav routes) and does what the brain
 * says on the cat walker (go, stand, crouch, leap). States:
 *
 *   stalk    he knows where Haru is and shadows him 4 to 6 m behind, out of his view, silent; when the predicted route
 *            offers an ambush spot he can reach 1 s or more before Haru, he goes there (ambush). Close (3 m) or a fleeing
 *            (sprinting) Haru in sight: chase.
 *   ambush   runs to the spot (`MissionDef.ambushSpots`: a point, a facing and the exits it watches) and waits crouched;
 *            Haru in reach (1.4 m, a clear leap): the pounce. A spot off the route for 2 s, or 15 s waited: stalk again.
 *   chase    runs at Haru (where he sees him, else where he last saw or heard him); in reach: the pounce. Not seen for
 *            1.5 s at the spot he last saw him: search.
 *   pounce   the tell (0.45 s crouch and wiggle), then a leap of at most 1.4 m to the aim he took when the tell began:
 *            where Haru will be when the leap lands if he keeps going as he goes (his velocity times the tell and the
 *            flight, at most 0.9 m on), so a steady walk past him is caught, a still rat is caught, and a rat that changes
 *            what he does on the tell (a dodge, a turn, a stop from a run) is not. A landing within 0.12 m of Haru is a
 *            catch (`caught`), a miss is 0.8 s of recovery. A Haru who squeezes or hides in the tell calls it off.
 *   search   the last seen spot, then the hide spots near it ordered by how often Haru used them this mission
 *            (`ShiroMemory`), looking 1.5 s at each; Haru hidden in one: he waits crouched outside it (ambush).
 *   lose     no sight for 6 s and no path he can follow to Haru within 4 m (a squeeze, a pole, a cord, a wire or a gap over
 *            1.8 m breaks his path): he gives Haru up and waits until he sees or hears him again.
 *   blind    pepper: 3 s with no sight and no close sense (hearing stays on, P4-039), then search.
 *   look     a firecracker: he looks at the bang 2 s, then goes on with what he was doing.
 *   sniff    Dancing Bonito (P4-017): the first chase or pounce of the mission is a sniff of the buff's seconds instead.
 *   recover  0.8 s after a missed pounce.
 *   caught   the pounce landed on Haru (the caught flow runs; the region reload makes a new Shiro).
 *
 * His tell within 2 m of Haru (any hunting state): a white tail flick and the faint tick of his stuffed bell every
 * `SHIRO.tell.every` s (event `tick`).
 */
export type ShiroState = 'idle' | 'stalk' | 'ambush' | 'chase' | 'pounce' | 'recover' | 'search' | 'lose' | 'blind' | 'look' | 'sniff' | 'caught';

export const SHIRO = {
  /** Sight (GAME.md): 8 m in a 120 degree cone, light floor 0.15 (good night vision). Eye height of the standing cat. */
  sight: { range: 8, halfAngleDeg: 60, lightFloor: 0.15, eyeHeight: 0.24, fillRate: 3.0, decayPerSec: 0.25, decayDelay: 0.8 },
  /** Hearing x1.5 a noise's radius. */
  hearing: 1.5,
  /** A rat inside this is felt whatever the light (not hidden, not squeezed, not peppered). */
  closeSense: 0.45,
  stalk: { min: 4, max: 6, keep: 5, repath: 0.5 },
  /** Seen within this (m), or seen sprinting: a chase. */
  chaseNear: 3,
  /** `paws`: the last part of the leap (s) in which the forepaws reach down over the landing (a rat under them counts). */
  pounce: { tell: 0.45, range: 1.4, catch: 0.12, catchHeight: 0.15, recover: 0.8, maxLead: 0.9, paws: 0.1 },
  ambush: { ahead: 1.0, corridor: 1.2, wait: 15, offRoute: 2.0, ratSpeedMin: 1.0, replan: 0.5, arrive: 0.3, minAhead: 0.3, headingCos: 0.3 },
  chase: { repath: 0.25, lostAfter: 1.5 },
  lose: { unseen: 6, follow: 4, check: 0.25, snap: 0.35 },
  search: { look: 1.5, spots: 3, near: 8 },
  blind: 3,
  look: 2,
  tell: { near: 2, every: 1.1 },
} as const;

export type ShiroGait = 'walk' | 'run' | 'stalk';

/** A region spot Shiro waits at (`MissionDef.ambushSpots`, resolved to positions): a point, his facing, the exits it watches. */
export interface AmbushSpot {
  id: string;
  at: Vec3Tuple;
  yaw: number;
  exits: ReadonlyArray<{ id: string; pos: Vec3Tuple }>;
}

/** The rat as the brain knows it: the truth (the actor decides what he perceives, `ShiroSense.seen`). */
export interface ShiroRat {
  pos: Vec3Tuple;
  /** Horizontal velocity (m/s). */
  vel: [number, number];
  hidden: boolean;
  squeezed: boolean;
  dodging: boolean;
  sprinting: boolean;
  /** The hide spot he is tucked in, or null. */
  spot: string | null;
}

export interface ShiroRoute {
  found: boolean;
  /** Metres walked on the route (straight runs and flights). */
  len: number;
  /** Seconds at a run (runs at 3.2 m/s plus each flight's time). */
  time: number;
}

export interface ShiroSense {
  /** Sim seconds (the distraction's clock). */
  now: number;
  pos: Vec3Tuple;
  yaw: number;
  /** His eyes (or the close sense) register the rat this step. */
  seen: boolean;
  rat: ShiroRat | null;
  /** A rat noise heard this step (where it came from). */
  heard: Vec3Tuple | null;
  /** A clear leap from him to the rat now (its arc tested). */
  clear: boolean;
  /** The rat stands on a cat surface he can land on (not on a wire, a cord, a pole). */
  landable: boolean;
  /** A point is on a cat surface he can land on (the led aim of a pounce). */
  landAt(p: Vec3Tuple): boolean;
  /** The walker has no order left (arrived, or nothing to do). */
  arrived: boolean;
  /** The walker came down from the pounce leap this step. */
  landed: boolean;
  /**
   * A cat nav route from him to a point, or not found. The point snaps to the nearest surface within `snap` m (default
   * 0.8: an order's goal); the lose rule asks with `SHIRO.lose.snap` (Haru on a wire is out of his reach, not on the floor
   * under it).
   */
  route(to: Vec3Tuple, snap?: number): ShiroRoute;
  /** The mission's prediction inputs here: the next objective's spot and the region's ambush spots. */
  plan: { goal: Vec3Tuple | null; spots: readonly AmbushSpot[] } | null;
  hideSpots: ReadonlyArray<{ id: string; pos: Vec3Tuple }>;
  memory: ShiroMemory;
  /** Dancing Bonito: seconds he sniffs instead of a chase or pounce (once per mission), else 0. */
  distract(now: number): number;
}

export interface ShiroCommand {
  move: 'stand' | 'go' | 'crouch' | 'leap';
  to: Vec3Tuple | null;
  gait: ShiroGait;
  /** Where the body turns to (stand, crouch). */
  face: Vec3Tuple | null;
  /** The pounce tell in the crouch (0..1). */
  tell: number;
  /** Where the head looks. */
  look: Vec3Tuple | null;
}

export type ShiroEvent =
  | { type: 'state'; from: ShiroState; to: ShiroState; reason: string }
  | { type: 'ambush'; spot: string; exit: string; tShiro: number; tRat: number }
  | { type: 'arrived'; spot: string }
  | { type: 'tell'; aim: Vec3Tuple }
  | { type: 'leap'; from: Vec3Tuple; to: Vec3Tuple; time: number }
  | { type: 'land'; at: Vec3Tuple; hit: boolean; dist: number | null; why: string }
  | { type: 'search'; order: string[] }
  | { type: 'searched'; spot: string }
  | { type: 'found'; spot: string }
  | { type: 'lose'; unseen: number; route: string }
  | { type: 'tick'; dist: number }
  | { type: 'detected' }
  | { type: 'sniff'; seconds: number };

const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const r2 = (v: number): number => Math.round(v * 100) / 100;

/**
 * The hide spots Haru used this mission (GAME.md: Shiro "learns your favorite hide spots within a mission"). Counted by
 * the actor each time Haru tucks into one; reset when a mission starts (never on a checkpoint restart).
 */
export class ShiroMemory {
  private readonly counts = new Map<string, number>();

  use(id: string): void {
    this.counts.set(id, (this.counts.get(id) ?? 0) + 1);
  }

  count(id: string): number {
    return this.counts.get(id) ?? 0;
  }

  reset(): void {
    this.counts.clear();
  }

  /** Spots ordered by how often Haru used them (most first), then by distance from `from`. */
  order<T extends { id: string; pos: Vec3Tuple }>(spots: readonly T[], from: Vec3Tuple): T[] {
    return [...spots].sort((a, b) => this.count(b.id) - this.count(a.id) || flat(a.pos, from) - flat(b.pos, from) || (a.id < b.id ? -1 : 1));
  }

  snapshot(): Record<string, number> {
    return Object.fromEntries([...this.counts.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  }
}

/** Distance from p to the segment ab (horizontal) and how far along it (m from a) its nearest point is. */
function toSegment(p: Vec3Tuple, a: Vec3Tuple, b: Vec3Tuple): { d: number; s: number; len: number } {
  const dx = b[0] - a[0];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return { d: flat(p, a), s: 0, len: 0 };
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[2] - a[2]) * dz) / (len * len)));
  return { d: Math.hypot(a[0] + dx * t - p[0], a[2] + dz * t - p[2]), s: t * len, len };
}

/**
 * Haru's predicted route: from where he is to the next objective's spot, unless he is heading well away from it (his
 * heading then wins: a ray 10 m along it). No goal: the heading ray. Neither: none.
 */
export function predictRoute(rat: Vec3Tuple, heading: [number, number] | null, goal: Vec3Tuple | null): [Vec3Tuple, Vec3Tuple] | null {
  const ray = (h: [number, number]): [Vec3Tuple, Vec3Tuple] => [rat, [rat[0] + h[0] * 10, rat[1], rat[2] + h[1] * 10]];
  if (goal && flat(goal, rat) > 0.3) {
    if (heading) {
      const gx = (goal[0] - rat[0]) / flat(goal, rat);
      const gz = (goal[2] - rat[2]) / flat(goal, rat);
      if (gx * heading[0] + gz * heading[1] < 0) return ray(heading);
    }
    return [rat, goal];
  }
  return heading ? ray(heading) : null;
}

export interface AmbushCandidate {
  id: string;
  exit: string;
  onRoute: boolean;
  tRat: number;
  tShiro: number | null;
  ok: boolean;
}

/**
 * The ambush spot on Haru's predicted route that Shiro reaches `SHIRO.ambush.ahead` (1 s) or more before Haru reaches its
 * exit: of those, the exit Haru reaches first (then the quicker spot for Shiro). An exit is on the route when it lies
 * within the corridor of the route and ahead of Haru. Haru's time is the straight distance to the exit over his speed
 * (at least 1 m/s: a pause is not a stop); Shiro's is his cat nav route at a run (`shiroTime`, null: no route).
 */
export function pickAmbush(inp: {
  rat: Vec3Tuple;
  heading: [number, number] | null;
  ratSpeed: number;
  goal: Vec3Tuple | null;
  spots: readonly AmbushSpot[];
  shiroTime(spot: AmbushSpot): number | null;
}): { pick: (AmbushCandidate & { spot: AmbushSpot }) | null; considered: AmbushCandidate[] } {
  const A = SHIRO.ambush;
  const route = predictRoute(inp.rat, inp.heading, inp.goal);
  const considered: AmbushCandidate[] = [];
  let best: (AmbushCandidate & { spot: AmbushSpot }) | null = null;
  if (!route) return { pick: null, considered };
  const speed = Math.max(A.ratSpeedMin, inp.ratSpeed);
  for (const spot of inp.spots) {
    let time: number | null | undefined;
    for (const ex of spot.exits) {
      const g = toSegment(ex.pos, route[0], route[1]);
      const onRoute = g.d <= A.corridor && g.s >= A.minAhead && flat(ex.pos, inp.rat) >= A.minAhead;
      const tRat = flat(ex.pos, inp.rat) / speed;
      if (onRoute && time === undefined) time = inp.shiroTime(spot);
      const tShiro = onRoute ? (time ?? null) : null;
      const ok = onRoute && tShiro !== null && tShiro + A.ahead <= tRat;
      const c: AmbushCandidate = { id: spot.id, exit: ex.id, onRoute, tRat: r2(tRat), tShiro: tShiro === null ? null : r2(tShiro), ok };
      considered.push(c);
      if (!ok || tShiro === null) continue;
      if (!best || tRat < best.tRat - 1e-6 || (Math.abs(tRat - best.tRat) < 1e-6 && tShiro < (best.tShiro ?? Infinity))) best = { ...c, tRat, tShiro, spot };
    }
  }
  return { pick: best ? { ...best, tRat: r2(best.tRat), tShiro: r2(best.tShiro ?? 0) } : null, considered };
}

/** Run speed for route times (m/s, GAME.md: 3.2) and the time to get going (s). */
const RUN = 3.2;
const START = 0.35;

/**
 * A route on the cat nav from `from` to `to`, both snapped to the nearest surface (`from` within 0.5 m, `to` within
 * `snap`): its length (straight runs and flights) and its time at a run (each flight its fixed time).
 */
export function routeOn(nav: CatNav, from: Vec3Tuple, to: Vec3Tuple, snap = 0.8): ShiroRoute {
  const a = nav.nearest(from, 0.5) ?? from;
  const b = nav.nearest(to, snap);
  if (!b) return { found: false, len: 0, time: 0 };
  const p = nav.path(a, b);
  if (!p.found) return { found: false, len: 0, time: 0 };
  let len = 0;
  let time = START;
  let at = a;
  for (const st of p.steps) {
    const d = Math.hypot(st.pos[0] - at[0], st.pos[2] - at[2]);
    len += d;
    time += st.via === 'walk' ? d / RUN : CAT_MOVES.moveTime[st.via];
    at = st.pos;
  }
  return { found: true, len: +len.toFixed(3), time: +time.toFixed(3) };
}

/**
 * Where a pounce lands: the rat's feet led by its velocity over the tell and the leap's flight (at most `maxLead` m on),
 * when that point is one he can land on; else the rat's feet. Never further than the pounce range from him (the leap
 * goes `range` toward it).
 */
export function leadAim(from: Vec3Tuple, rat: { pos: Vec3Tuple; vel: [number, number] }, landAt: (p: Vec3Tuple) => boolean): Vec3Tuple {
  const P = SHIRO.pounce;
  let led: Vec3Tuple = [...rat.pos];
  let l = 0;
  // Twice: the flight's time depends on how far the led point is.
  for (let i = 0; i < 2; i++) {
    const t = P.tell + catArc('leap', from, led).time;
    let lx = rat.vel[0] * t;
    let lz = rat.vel[1] * t;
    l = Math.hypot(lx, lz);
    if (l > P.maxLead) {
      lx *= P.maxLead / l;
      lz *= P.maxLead / l;
    }
    led = [rat.pos[0] + lx, rat.pos[1], rat.pos[2] + lz];
  }
  return l > 0.01 && landAt(led) ? led : [...rat.pos];
}

/** The lose rule: unseen `SHIRO.lose.unseen` s and no route he can follow to Haru of `SHIRO.lose.follow` m or less. */
export function losesHaru(unseen: number, route: ShiroRoute): boolean {
  return unseen >= SHIRO.lose.unseen && (!route.found || route.len > SHIRO.lose.follow);
}

/** What a search visits: the last seen spot, then the hide spots near it, most used first (at most `SHIRO.search.spots`). */
export function searchOrder(last: Vec3Tuple, hideSpots: ReadonlyArray<{ id: string; pos: Vec3Tuple }>, memory: ShiroMemory, reachable: (p: Vec3Tuple) => boolean): Array<{ id: string; pos: Vec3Tuple; hide: boolean }> {
  const near = hideSpots.filter((h) => flat(h.pos, last) <= SHIRO.search.near && reachable(h.pos));
  const out: Array<{ id: string; pos: Vec3Tuple; hide: boolean }> = [{ id: 'last_seen', pos: [...last], hide: false }];
  for (const h of memory.order(near, last).slice(0, SHIRO.search.spots)) out.push({ id: h.id, pos: [...h.pos], hide: true });
  return out;
}

const HUNTING: ReadonlySet<ShiroState> = new Set(['stalk', 'ambush', 'chase', 'pounce', 'recover', 'search', 'look', 'sniff', 'blind']);

export class ShiroBrain {
  state: ShiroState = 'idle';
  stateT = 0;
  /** Where he last saw or heard Haru, and when (sim s since the hunt began). */
  known: Vec3Tuple | null = null;
  knownHeading: [number, number] | null = null;
  /** Seconds since he last saw Haru. */
  unseen = 0;
  /** The ambush spot he goes to or waits at, and whether he is there. */
  spot: AmbushSpot | null = null;
  atSpot = false;
  /**
   * P4-034: the spot is a lure the mission set (`lure`): he waits there while Haru stays out of his reach (no stalk again
   * for an off route or a long wait, no lose), until a pounce or a new hunt ends it.
   */
  lured = false;
  private offRouteT = 0;
  private replanT = 0;
  /** The pounce: the aim, the leap (from, to, time) once launched. */
  aim: Vec3Tuple | null = null;
  leap: { from: Vec3Tuple; to: Vec3Tuple; time: number } | null = null;
  /** The search's queue and where in it he is. */
  queue: Array<{ id: string; pos: Vec3Tuple; hide: boolean }> = [];
  private qi = 0;
  private lookT = 0;
  /** What a look or a sniff interrupts, to go back to. */
  private resume: ShiroState | null = null;
  private lookAt: Vec3Tuple | null = null;
  private blindT = 0;
  /** What blinded him last (pepper, a crow's swoop): the search after it carries it as its reason. */
  private blindWhy = 'pepper';
  private sniffT = 0;
  private loseCheckT = 0;
  private tickT = 0;
  /** A chase or pounce was reported as a detection this spell (reset when he loses Haru). */
  reported = false;
  private chaseFrom = 0;
  /** Nearest the rat came to the landing spot over the end of the leap. */
  private closest = Infinity;
  private lastDist = Infinity;
  private awayT = 0;
  /** The last ambush pick's candidates (debug). */
  considered: AmbushCandidate[] = [];
  readonly events: ShiroEvent[] = [];
  readonly cmd: ShiroCommand = { move: 'stand', to: null, gait: 'walk', face: null, tell: 0, look: null };

  /**
   * Starts the hunt in `state` (stalk by default), knowing where Haru is (a hunter on a scripted chase does); a search
   * starts at its next step from `known`.
   */
  start(state: ShiroState = 'stalk', known: Vec3Tuple | null = null): void {
    this.known = known ? [...known] : null;
    this.unseen = 0;
    this.reported = false;
    this.set(state, 'hunt');
    this.pendingSearch = state === 'search';
  }

  private pendingSearch = false;

  stop(): void {
    this.set('idle', 'stop');
  }

  get hunting(): boolean {
    return HUNTING.has(this.state);
  }

  /** Seconds of pepper blindness left. */
  get blind(): number {
    return this.blindT;
  }

  private set(to: ShiroState, reason: string): void {
    const from = this.state;
    if (from === to && reason !== 'hunt') return;
    this.state = to;
    this.stateT = 0;
    this.events.push({ type: 'state', from, to, reason });
    if (to !== 'ambush') this.lured = false;
    if (to !== 'ambush') {
      this.atSpot = false;
      if (to !== 'look' && to !== 'sniff') this.spot = null;
    }
    if (to !== 'pounce') {
      this.aim = null;
      this.leap = null;
    }
  }

  /**
   * P4-007 pepper: blind `seconds` (no sight, no close sense; he still hears), then a search. P4-034: a crow's swoop at his
   * face does the same (`reason` swoop).
   */
  pepper(seconds: number, reason = 'pepper'): void {
    if (this.state === 'caught' || this.state === 'idle') return;
    this.blindT = Math.max(this.blindT, seconds);
    this.blindWhy = reason;
    // Mid leap the leap flies on (blind, it catches nothing); it goes blind when it lands.
    if (this.state === 'pounce' && this.leap) return;
    this.set('blind', reason);
  }

  /**
   * P4-034: the mission sends him to wait at `spot` (M30's lure: the catwalk's sign bay under Haru on the sign's top). He
   * runs there and waits crouched as at an ambush, but holds it while Haru stays out of his reach; a pounce at a Haru in
   * reach still comes. Not while caught, idle or mid pounce.
   */
  lure(spot: AmbushSpot): boolean {
    if (this.state === 'caught' || this.state === 'idle' || this.state === 'pounce') return false;
    this.set('ambush', 'lure');
    this.spot = spot;
    this.atSpot = false;
    this.lured = true;
    this.offRouteT = 0;
    this.events.push({ type: 'ambush', spot: spot.id, exit: spot.exits[0]?.id ?? '', tShiro: 0, tRat: 0 });
    return true;
  }

  /** P4-007 firecracker: he looks at the bang 2 s, then goes on (not mid pounce, nor blind, nor when he caught Haru). */
  hearBang(at: Vec3Tuple): boolean {
    if (this.state === 'pounce' || this.state === 'caught' || this.state === 'blind' || this.state === 'idle') return false;
    if (this.state !== 'look') this.resume = this.state === 'sniff' ? 'chase' : this.state;
    this.lookAt = [...at];
    this.lookT = SHIRO.look;
    this.set('look', 'bang');
    return true;
  }

  /** One fixed step: senses in, the command out (`cmd`), what happened in `events` (cleared at the start of each tick). */
  tick(dt: number, s: ShiroSense): ShiroCommand {
    this.events.length = 0;
    this.stateT += dt;
    const c = this.cmd;
    c.move = 'stand';
    c.to = null;
    c.face = null;
    c.tell = 0;
    c.look = null;
    if (this.blindT > 0) this.blindT = Math.max(0, this.blindT - dt);
    const seen = s.seen && this.blindT <= 0 && !!s.rat;
    const rat = s.rat;
    if (seen && rat) {
      this.known = [...rat.pos];
      const v = Math.hypot(rat.vel[0], rat.vel[1]);
      if (v > 0.2) this.knownHeading = [rat.vel[0] / v, rat.vel[1] / v];
      this.unseen = 0;
    } else {
      this.unseen += dt;
      if (s.heard) this.known = [...s.heard];
    }
    const dRat = rat ? flat(rat.pos, s.pos) : Infinity;
    // The tell near Haru: the tail flick and the bell's tick.
    if (this.hunting && dRat <= SHIRO.tell.near) {
      this.tickT -= dt;
      if (this.tickT <= 0) {
        this.events.push({ type: 'tick', dist: r2(dRat) });
        this.tickT = SHIRO.tell.every;
      }
    } else this.tickT = 0;
    // The lose rule (every hunting state but the pounce and the ones that end on their own).
    if (this.state === 'stalk' || this.state === 'chase' || this.state === 'search' || this.state === 'ambush' || this.state === 'recover') {
      this.loseCheckT -= dt;
      if (rat && !this.lured && this.unseen >= SHIRO.lose.unseen && this.loseCheckT <= 0) {
        this.loseCheckT = SHIRO.lose.check;
        // A rat tucked in a hide spot is followed to the spot's mouth (he can stand there); one on a wire or a pole is not.
        const r = s.route(rat.pos, rat.hidden ? 0.8 : SHIRO.lose.snap);
        // Waiting outside the spot Haru hides in is not losing him: he knows where he is.
        const watching = this.state === 'ambush' && this.spot?.id.startsWith('hide:') && rat.hidden;
        if (!watching && losesHaru(this.unseen, r)) {
          this.events.push({ type: 'lose', unseen: r2(this.unseen), route: r.found ? `${r2(r.len)} m` : 'none' });
          this.reported = false;
          this.set('lose', r.found ? 'too_far' : 'no_route');
        }
      }
    }
    if (this.pendingSearch) {
      this.pendingSearch = false;
      if (this.state === 'search') this.beginSearch(s, 'hunt');
    }
    switch (this.state) {
      case 'idle':
      case 'caught':
        break;
      case 'stalk':
        this.stalk(dt, s, seen, dRat);
        break;
      case 'ambush':
        this.ambush(dt, s, seen, dRat);
        break;
      case 'chase':
        this.chase(dt, s, seen, dRat);
        break;
      case 'pounce':
        this.pounce(dt, s, seen);
        break;
      case 'recover':
        c.face = this.known;
        c.look = this.known;
        if (this.stateT >= SHIRO.pounce.recover) this.afterLost(s, seen, 'recovered');
        break;
      case 'search':
        this.search(dt, s, seen, dRat);
        break;
      case 'lose':
        c.look = null;
        if (seen && rat) this.set(dRat <= SHIRO.chaseNear ? 'chase' : 'stalk', 'seen');
        else if (s.heard) this.set('stalk', 'heard');
        break;
      case 'blind':
        c.look = this.known;
        if (this.blindT <= 0) this.beginSearch(s, this.blindWhy);
        break;
      case 'look':
        c.face = this.lookAt;
        c.look = this.lookAt;
        this.lookT -= dt;
        if (this.lookT <= 0) {
          const back = this.resume ?? 'search';
          this.resume = null;
          if (back === 'search') this.beginSearch(s, 'looked');
          else this.set(back, 'looked');
        }
        break;
      case 'sniff':
        c.look = null;
        this.sniffT -= dt;
        if (this.sniffT <= 0) this.set(seen ? 'chase' : 'search', 'sniffed');
        break;
    }
    return c;
  }

  /** A chase or a pounce is about to start: Dancing Bonito's sniff first (once per mission). True when it sniffs. */
  private distracted(s: ShiroSense): boolean {
    const sec = s.distract(s.now);
    if (sec <= 0) return false;
    this.sniffT = sec;
    this.events.push({ type: 'sniff', seconds: sec });
    this.set('sniff', 'bonito');
    return true;
  }

  private beginChase(s: ShiroSense, reason: string): void {
    if (this.distracted(s)) return;
    if (!this.reported) {
      this.reported = true;
      this.events.push({ type: 'detected' });
    }
    this.chaseFrom = s.now;
    this.set('chase', reason);
  }

  private beginPounce(s: ShiroSense, rat: ShiroRat): void {
    if (this.distracted(s)) return;
    this.set('pounce', 'in_reach');
    this.aim = leadAim(s.pos, rat, s.landAt);
    this.events.push({ type: 'tell', aim: [...this.aim] });
  }

  /**
   * Seen with a clear leap and the led aim in reach (1.4 m): the pounce (never at a squeezed or hidden rat, nor one off
   * the surfaces he lands on).
   */
  private canPounce(s: ShiroSense, seen: boolean, dRat: number): boolean {
    const r = s.rat;
    const P = SHIRO.pounce;
    if (!seen || !r || r.hidden || r.squeezed || !s.clear || !s.landable || Math.abs(r.pos[1] - s.pos[1]) >= 0.6 || dRat > P.range + P.maxLead) return false;
    return flat(leadAim(s.pos, r, s.landAt), s.pos) <= P.range;
  }

  private stalk(dt: number, s: ShiroSense, seen: boolean, dRat: number): void {
    const c = this.cmd;
    const r = s.rat;
    if (this.canPounce(s, seen, dRat) && r) return this.beginPounce(s, r);
    if (seen && r && (dRat <= SHIRO.chaseNear || r.sprinting)) return this.beginChase(s, r.sprinting ? 'fled' : 'close');
    // The prediction: an ambush spot ahead of him on Haru's route.
    this.replanT -= dt;
    if (this.replanT <= 0 && this.known) {
      this.replanT = SHIRO.ambush.replan;
      const p = this.predict(s);
      if (p) {
        this.spot = p.spot;
        this.offRouteT = 0;
        this.events.push({ type: 'ambush', spot: p.id, exit: p.exit, tShiro: p.tShiro ?? 0, tRat: p.tRat });
        this.set('ambush', 'predicted');
        return this.ambush(0, s, seen, dRat);
      }
    }
    const K = this.known;
    if (!K) return;
    c.look = K;
    // Shadow him from behind, 4 to 6 m off (out of his view), silent.
    const d = flat(K, s.pos);
    const h = this.knownHeading;
    const away: [number, number] = h ? [-h[0], -h[1]] : d > 1e-3 ? [(s.pos[0] - K[0]) / d, (s.pos[2] - K[2]) / d] : [0, -1];
    const T: Vec3Tuple = [K[0] + away[0] * SHIRO.stalk.keep, s.pos[1], K[2] + away[1] * SHIRO.stalk.keep];
    if (d <= SHIRO.stalk.max && d >= SHIRO.stalk.min && flat(T, s.pos) < 1.2) {
      c.face = K;
      return;
    }
    c.move = 'go';
    c.to = T;
    c.gait = d > SHIRO.stalk.max + 2 ? 'run' : d > SHIRO.stalk.max ? 'walk' : 'stalk';
  }

  private predict(s: ShiroSense): (AmbushCandidate & { spot: AmbushSpot }) | null {
    const K = this.known;
    if (!K || !s.plan || s.plan.spots.length === 0) return null;
    const r = s.rat;
    const v = r ? Math.hypot(r.vel[0], r.vel[1]) : 0;
    const res = pickAmbush({
      rat: K,
      heading: r && v > 0.2 ? [r.vel[0] / v, r.vel[1] / v] : this.knownHeading,
      ratSpeed: v,
      goal: s.plan.goal,
      spots: s.plan.spots,
      shiroTime: (spot) => {
        const rt = s.route(spot.at);
        return rt.found ? rt.time : null;
      },
    });
    this.considered = res.considered;
    return res.pick;
  }

  private ambush(dt: number, s: ShiroSense, seen: boolean, dRat: number): void {
    const c = this.cmd;
    const r = s.rat;
    const sp = this.spot;
    if (!sp) return this.set('stalk', 'no_spot');
    if (this.canPounce(s, seen, dRat) && r) return this.beginPounce(s, r);
    const hideWatch = sp.id.startsWith('hide:');
    // Waiting at the spot: Haru in sight going away from him close by is a chase (on the way there he keeps going).
    if (seen && r && this.atSpot) {
      // Haru in sight and going away from him close by: a chase. Coming at him: he waits.
      const closing = dRat < this.lastDist - 0.002;
      this.awayT = closing ? 0 : this.awayT + dt;
      this.lastDist = dRat;
      if (!this.lured && ((dRat <= SHIRO.chaseNear && this.awayT > 0.6 && !hideWatch) || (r.sprinting && dRat <= SHIRO.chaseNear))) return this.beginChase(s, 'escaping');
    } else {
      this.awayT = 0;
      this.lastDist = Infinity;
    }
    if (hideWatch) {
      // Outside the spot Haru hides in: crouched, facing it, until he comes out (seen) or is gone.
      if (r && !r.hidden && !seen && this.stateT > 1.0) return this.beginSearch(s, 'gone');
    } else if (this.atSpot && !this.lured) {
      // Off the route for 2 s, or waited too long: stalk again.
      this.replanT -= dt;
      if (this.replanT <= 0) {
        this.replanT = SHIRO.ambush.replan;
        const p = this.known ? this.predict(s) : null;
        this.offRouteT = p && p.id === sp.id ? 0 : this.offRouteT + SHIRO.ambush.replan;
      }
      if (this.offRouteT >= SHIRO.ambush.offRoute || this.stateT >= SHIRO.ambush.wait) return this.set('stalk', this.stateT >= SHIRO.ambush.wait ? 'waited' : 'off_route');
    }
    if (!this.atSpot) {
      if (flat(sp.at, s.pos) <= SHIRO.ambush.arrive && s.arrived) {
        this.atSpot = true;
        this.replanT = SHIRO.ambush.replan;
        this.events.push({ type: 'arrived', spot: sp.id });
      } else {
        c.move = 'go';
        c.to = sp.at;
        c.gait = 'run';
        c.look = this.known;
        return;
      }
    }
    c.move = 'crouch';
    c.face = [sp.at[0] + Math.sin(sp.yaw), sp.at[1], sp.at[2] + Math.cos(sp.yaw)];
    c.look = seen && r ? r.pos : c.face;
  }

  private chase(_dt: number, s: ShiroSense, seen: boolean, dRat: number): void {
    const c = this.cmd;
    const r = s.rat;
    if (this.canPounce(s, seen, dRat) && r) return this.beginPounce(s, r);
    const K = seen && r ? r.pos : this.known;
    if (!K) return this.beginSearch(s, 'no_trace');
    c.look = K;
    // Seen going into a hide spot: wait outside it.
    if (r && r.hidden && r.spot && this.unseen < 0.5) return this.watchHide(s, r.spot, r.pos);
    if (!seen && this.unseen >= SHIRO.chase.lostAfter && (flat(K, s.pos) < 0.5 || s.arrived)) return this.beginSearch(s, 'lost_sight');
    c.move = 'go';
    c.to = K;
    c.gait = 'run';
  }

  private pounce(_dt: number, s: ShiroSense, seen: boolean): void {
    const c = this.cmd;
    const P = SHIRO.pounce;
    const r = s.rat;
    if (!this.leap) {
      // The tell: crouched and wiggling, the aim fixed when it began.
      if (r && (r.hidden || r.squeezed)) return this.afterLost(s, seen, r.squeezed ? 'squeezed' : 'hid');
      const A = this.aim ?? s.pos;
      c.move = 'crouch';
      c.face = A;
      c.look = A;
      c.tell = 1;
      // (A step's worth of float slack: 27 steps of 1/60 s are the 0.45 s.)
      if (this.stateT < P.tell - 1e-6) return;
      // Launch: at most `range` toward the aim.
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
    // The paws come down over the last of the flight: the nearest the rat came to the landing then counts.
    const L = this.leap.to;
    if (r && this.stateT >= P.tell + this.leap.time - P.paws) this.closest = Math.min(this.closest, flat(r.pos, L));
    // In the air until the walker lands (or the arc's time is up).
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
    if (this.blindT > 0) return this.set('blind', this.blindWhy);
    this.set('recover', 'missed');
  }

  private watchHide(s: ShiroSense, id: string, at: Vec3Tuple): void {
    const d = flat(at, s.pos);
    // Stand 0.5 m off the spot on his side of it, facing it.
    const k = d > 1e-3 ? Math.min(1, 0.5 / d) : 0;
    const stand: Vec3Tuple = [at[0] + (s.pos[0] - at[0]) * k, s.pos[1], at[2] + (s.pos[2] - at[2]) * k];
    this.spot = { id: `hide:${id}`, at: stand, yaw: Math.atan2(at[0] - stand[0], at[2] - stand[2]), exits: [{ id, pos: [...at] }] };
    this.atSpot = false;
    this.events.push({ type: 'found', spot: id });
    this.set('ambush', 'found_hidden');
  }

  /** After a miss, a called off pounce or a recovery: chase what he sees, else search. */
  private afterLost(s: ShiroSense, seen: boolean, reason: string): void {
    if (seen && s.rat && !s.rat.hidden && !s.rat.squeezed) this.beginChase(s, reason);
    else if (s.rat && s.rat.hidden && s.rat.spot && this.unseen < 0.5) this.watchHide(s, s.rat.spot, s.rat.pos);
    else this.beginSearch(s, reason);
  }

  private beginSearch(s: ShiroSense, reason: string): void {
    const from = this.known ?? s.pos;
    this.queue = searchOrder(from, s.hideSpots, s.memory, (p) => s.route(p).found);
    this.qi = 0;
    this.lookT = 0;
    this.events.push({ type: 'search', order: this.queue.map((q) => q.id) });
    this.set('search', reason);
  }

  private search(dt: number, s: ShiroSense, seen: boolean, dRat: number): void {
    const c = this.cmd;
    const r = s.rat;
    if (this.canPounce(s, seen, dRat) && r) return this.beginPounce(s, r);
    if (seen && r && !r.hidden) return this.beginChase(s, 'spotted');
    const q = this.queue[this.qi];
    if (!q) {
      // Every place looked at: he has lost Haru.
      this.reported = false;
      this.events.push({ type: 'lose', unseen: r2(this.unseen), route: 'searched' });
      return this.set('lose', 'searched');
    }
    const there = flat(q.pos, s.pos) <= (q.hide ? 0.75 : 0.5) || (s.arrived && this.stateT > 0.2 && this.lookT === 0 && this.went);
    if (!there) {
      c.move = 'go';
      c.to = q.pos;
      c.gait = 'walk';
      c.look = q.pos;
      this.went = true;
      return;
    }
    if (this.lookT === 0) {
      this.events.push({ type: 'searched', spot: q.id });
      // Haru tucked in this very spot: found; he waits outside it.
      if (q.hide && r && r.hidden && (r.spot === q.id || flat(r.pos, q.pos) <= 0.5)) return this.watchHide(s, q.id, r.pos);
    }
    this.lookT += dt;
    c.face = q.pos;
    // Looking round: the head sweeps left and right of the spot.
    const sw = Math.sin(this.lookT * 3.2) * 0.9;
    const base = Math.atan2(q.pos[0] - s.pos[0], q.pos[2] - s.pos[2]);
    c.look = [s.pos[0] + Math.sin(base + sw), s.pos[1], s.pos[2] + Math.cos(base + sw)];
    if (this.lookT >= SHIRO.search.look) {
      this.qi++;
      this.lookT = 0;
      this.went = false;
    }
  }

  private went = false;

  /** Debug: the hunt's facts. */
  describe(): { state: ShiroState; t: number; unseen: number; known: Vec3Tuple | null; spot: string | null; atSpot: boolean; lured: boolean; aim: Vec3Tuple | null; leap: { from: Vec3Tuple; to: Vec3Tuple; time: number } | null; queue: string[]; qi: number; blind: number; considered: AmbushCandidate[]; chaseFrom: number } {
    return {
      state: this.state,
      t: r2(this.stateT),
      unseen: r2(this.unseen),
      known: this.known,
      spot: this.spot?.id ?? null,
      atSpot: this.atSpot,
      lured: this.lured,
      aim: this.aim,
      leap: this.leap,
      queue: this.queue.map((q) => q.id),
      qi: this.qi,
      blind: r2(this.blindT),
      considered: this.considered,
      chaseFrom: this.chaseFrom,
    };
  }
}
