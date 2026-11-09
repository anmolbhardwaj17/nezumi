import type { BotArena, BotProfile } from './gonzoBot';
import type { AiState } from '../../actors/ai/brain';
import type { ChaseStill, CutsceneStill, MoveMode, Step, Target, World } from './types';

/** Solution script DSL (VERIFY.md). Steps are plain data; `runner.ts` plays them through the real input actions. */

/**
 * Walk to an anchor or [x, z], optionally through waypoints (until the navmesh lands). Stops early if a region link carries the rat away.
 * `holdWhile` makes the rat stand still (moving keys released, sneak kept) while the predicate is true, as a player freezes when a guard turns;
 * the time spent standing does not count against `timeout`.
 */
export const goto = (target: Target, o: { via?: Target[]; mode?: MoveMode; tol?: number; timeout?: number; holdWhile?: (w: World) => boolean; until?: (w: World) => boolean } = {}): Step => ({ kind: 'goto', target, ...o });

/** Wait (without input) until the predicate holds. `timeout` is in simulated seconds. */
export const waitUntil = (label: string, test: (w: World) => boolean, o: { timeout?: number } = {}): Step => ({ kind: 'waitUntil', label, test, ...o });

export const wait = (seconds: number): Step => ({ kind: 'wait', seconds });

/**
 * Press interact once the focused interactable is `focus` (any if omitted). When the prompt is not up after a moment (the rat
 * skidded past the spot and faces away), it creeps back toward `at` (default: where the last goto arrived) until it shows.
 */
export const interact = (o: { focus?: string; at?: Target; timeout?: number } = {}): Step => ({ kind: 'interact', ...o });

/**
 * P5-031: a hold to use (a valve wheel, `Interactable.hold`): waits for the focus as `interact` does (creeping back to `at`),
 * then holds interact until the hold is done (its progress `state().player.hold` reached the end). A hold cancelled part way
 * (a step, the focus lost) lets go and presses again, up to `tries` (default 3). `timeout` is sim seconds per try (default 8).
 */
export const holdInteract = (o: { focus?: string; at?: Target; timeout?: number; tries?: number } = {}): Step => ({ kind: 'holdInteract', ...o });

/** Hold an action for some seconds or until the predicate holds. */
export const hold = (action: string, o: { seconds?: number; until?: (w: World) => boolean; timeout?: number } = {}): Step => ({ kind: 'hold', action, ...o });

/** Hold gnaw until the gnawable (`id`, any if omitted) is chewed through. */
export const gnaw = (id?: string, o: { timeout?: number } = {}): Step => ({ kind: 'gnaw', ...(id ? { id } : {}), ...o });

/**
 * P5-021: one magnet charm pull (the gadget button, G / Mouse 5 / D-pad right): the rat turns toward `toward` with short stick
 * taps until the charm aims at something (its Pull prompt), presses the gadget and waits until the item lands (`magnet:land`).
 */
export const magnet = (toward: Target, o: { timeout?: number } = {}): Step => ({ kind: 'magnet', toward, ...o });

/** Sneak on or off for the goto steps that follow. */
export const sneak = (on = true): Step => ({ kind: 'sneak', on });

/**
 * Press jump while holding move toward a target (straight ahead of the camera if omitted), then wait to land.
 * `runUp`: sim seconds of running before the press. `takeoff` (P2-143, needs `toward`): run along the line from `takeoff` to
 * `toward` (steering back onto it) and press when the rat passes the take-off point, so where it leaves the ground does not
 * depend on frame timing or on the speed it started with. `hold`: sim seconds the jump is held (default 60 ms of wall time
 * at the run's time scale; 0.06 s is a 0.2 m hop). `double` (P2-066): press jump again this many sim seconds after the
 * first press (the double jump, once the rat has its 0.1 s of air), held `doubleHold` sim seconds (default 0.15). The step
 * ends when the rat stands again, so a jump that catches a ledge ends on top of it (the held move pulls up).
 * P4-031 `pullUp` (a hop onto a ledge from a standstill, with `toward`): plays at time scale 1 at most, keeps the stick on the
 * target every tick through the flight and the hang (the held stick pulls up), and lets go the moment the mantle starts, so
 * the rat stands still where the pull up puts it (a stick still held there walks on: off a 24 cm coping into a street).
 */
/**
 * A jump (see the runner). P4-053 `paced` (with `takeoff`): the bot stands still a few frames to time the page, then runs
 * up, presses, double jumps and lands at a time scale fitted to the frame rate (`FramePace`, about 2 fixed steps a frame):
 * on a loaded page (200 ms frames) a frame at time scale 1 runs 12 steps, so the press on position and the double press
 * came up to 0.2 s off and a short run up (a 0.3 m sill) left too slow or too late.
 */
export const jump = (o: { toward?: Target; sprint?: boolean; runUp?: number; takeoff?: Target; hold?: number; double?: number; doubleHold?: number; steerAir?: boolean; pullUp?: boolean; paced?: boolean } = {}): Step => ({ kind: 'jump', ...o });

/**
 * P4-031: tilts the camera with the look stick for `seconds` of sim time (positive looks down, negative up), as a player
 * looks down off a ledge at the street. Input only.
 */
export const tilt = (seconds: number): Step => ({ kind: 'tilt', seconds });

/** P4-034: a dodge roll toward `toward` (away from the pouncing cat), then still until `until` (his leap landed). */
export const dodge = (o: { toward?: (w: World) => [number, number] | null; until?: (w: World) => boolean; timeout?: number } = {}): Step => ({ kind: 'dodge', ...o });

/** Push toward a wall until the rat climbs it, and keep going until it stands on top. */
/**
 * P3-030: up a chimney (two walls 0.3 to 0.5 m apart, P3-002) with wall kicks: walk at the wall point `toward`, a full jump
 * `press` m short of it, then a press on every kickable wall touch (released one step first), the stick let go; near the top
 * the press is the double jump and the stick steers back toward the side it flies to (plus `drift`, a world [x, z]) onto the
 * top `top` m up. Plays at time scale 1 at most (the kick window is 0.15 s). Input only.
 * P3-039: it stands still first (the rat stopped, the page's frames timed) and plays at a time scale fitted to the frame
 * rate (about 2 fixed steps a frame); `from`: the spot it must stand on (within 6 cm) before the run in, or the step fails
 * (a `retry` around it walks back there).
 * P5-076: the game's chain needs only the jump button (a press in a chimney darts to a wall, a kick flies to the other
 * wall whatever the stick says, a press is kept 0.25 s): the stick held at the first wall is a player jumping at it,
 * and from the first touch on the bot only presses jump.
 */
export const wallKick = (toward: Target, o: { from?: Target; press: number; top: number; drift?: [number, number]; timeout?: number }): Step => ({ kind: 'wallKick', toward, ...o });

export const climb = (toward: Target, o: { timeout?: number } = {}): Step => ({ kind: 'climb', toward, ...o });

/**
 * P6-017: takes the pole at `toward` from the top (the stick into it; sneak first where a wrong step is a fall) and climbs down
 * it with the stick held back, until the rat stands at its foot. Input only.
 */
export const climbDown = (toward: Target, o: { timeout?: number } = {}): Step => ({ kind: 'climbDown', toward, ...o });

/** Turn the camera (with the look input) until it faces a target, an anchor or [x, z] seen from the rat, or a world yaw. Climbing and squeezing are camera relative. */
export const face = (toward: Target | { yaw: number }, o: { timeout?: number } = {}): Step => ({ kind: 'face', toward, ...o });

/** Turn the camera toward guard `id` as he stands now (a shot with him in it, a look at where he is going). Needs the guard to exist. */
export const faceGuard = (id: string, o: { timeout?: number } = {}): Step => ({ kind: 'faceGuard', id, ...o });

/** P2-030: turn the camera to the escort (Kobu), as a player looks back to check he is following. */
export const faceEscort = (o: { timeout?: number } = {}): Step => ({ kind: 'faceEscort', ...o });

/** P3-033: turn the camera to a Dobu-kai rival rat (M17: a look back at the two tailing him), as a player checks behind him. A look only: when the camera cannot get there in `timeout` the run goes on. */
export const faceRival = (id: string, o: { timeout?: number } = {}): Step => ({ kind: 'faceRival', id, ...o });

/** Play `steps`; if a step fails or `until` does not hold afterwards, play them again (up to `tries`, default 3). */
export const retry = (steps: Step[], until: (w: World) => boolean, o: { tries?: number; soft?: boolean } = {}): Step => ({ kind: 'retry', steps, until, ...o });

/** A detour that is allowed to fail (a hidden cheese): play `steps` once and carry on whatever happens, except when the mission ends. */
export const optionally = (steps: Step[]): Step => ({ kind: 'retry', steps, until: () => false, tries: 1, soft: true });

/**
 * P3-039: a branch: play `steps` once when `test` holds as the step starts, else skip them (no failure in the step log, as an
 * `optionally` with a short `waitUntil` gave). A failing step inside is logged and carried on from, as in `optionally`.
 */
export const when = (test: (w: World) => boolean, steps: Step[]): Step => ({ kind: 'retry', steps, until: (w) => !test(w), tries: 1, soft: true });

/** Ask the verification harness for a screenshot named `name` (does nothing outside verify). The game slows down for it. */
export const shot = (name: string): Step => ({ kind: 'shot', name });

/**
 * P2-032: let a cutscene play out (`skip: true`: hold confirm until it skips, like a player). Waits up to `start` sim
 * seconds (default 3) for one to begin; with none it does nothing. The runner also waits out any cutscene that is playing
 * when a step starts, so a solution only needs this step to skip. P2-033: `shots` asks for screenshots while it plays, each
 * once the cutscene's clock reaches `at` seconds (a mission's cutscene still, M09's wrapper).
 */
export const cutscene = (o: { skip?: boolean; start?: number; timeout?: number; shots?: CutsceneStill[] } = {}): Step => ({ kind: 'cutscene', ...o });

/**
 * P2-016: cook the dish on the open cooking minigame, aiming for `grade` (S, A, B or C), and close its final card. It reads
 * the minigame's state and presses through the action layer only (src/debug/autopilot/cook.ts). `waitOpen`: render frames
 * to wait for the minigame to open (default 240), so it can follow the interact that opens it.
 */
export const cook = (o: { grade: 'S' | 'A' | 'B' | 'C'; waitOpen?: number }): Step => ({ kind: 'cook', ...o });

/** Press squeak once (the lure: pulls guards that hear it to this spot). It waits out a cooldown by itself and never fires while the mouth is full. */
export const squeak = (): Step => ({ kind: 'squeak' });

/**
 * Walk to the hide spot `spot` (its id; the anchor of that name, or `at`, is where to stand), press interact when the Hide prompt shows,
 * stay tucked in (no input at all) until the predicate holds, then press interact again to come out. Input only: it never
 * sets the hidden flag, the game does. `timeout` is the wait for `until`, in simulated seconds (default 40); `promptTimeout` the wait for the Hide prompt (default 6: it stays
 * quiet while a story line is up and no guard is on the hunt).
 */
export const hideUntil = (spot: string, until: (w: World) => boolean, o: { at?: Target; timeout?: number; promptTimeout?: number; shot?: string; peekStills?: readonly number[] } = {}): Step => ({ kind: 'hideUntil', spot, until, ...o });

/**
 * P3-033: fights the Dobu-kai rivals of the region with the input only fight bot (`fightBot.ts`: face the rat, dodge its
 * telegraphed strike, lunge in the window after the roll, bite an open rat) until every rival is beaten. It plays at time
 * scale 1 (a dodge is timed to a tenth of a second). Fails when Haru is knocked out or after `timeout` sim seconds (default 60).
 */
export const fight = (o: { timeout?: number; until?: (w: World) => boolean; arena?: { min: [number, number]; max: [number, number] } } = {}): Step => ({ kind: 'fight', ...o });

/**
 * P3-035: follows the Dobu-kai thief `id` on his run (`chaseBot.ts`: the way he went from the read only rivals snapshot, a
 * sprint, a run round sharp corners) until he reached his goal or is gone (out of a door, into a drain). Fails after `timeout`
 * sim seconds (default 60) or when the mission restarts (he got away). `shots`: a still once the thief's arc on his run passes
 * `at` m, or he is inside `box` (x0, z0, x1, z1), with the follow camera behind Haru and the thief ahead within 3 m.
 */
/**
 * P5-033 Gonzo's boss fight (M40): the boss bot (`gonzoBot.ts`, input only: it reads `region('boss')` and the grunts as a
 * player sees them) plays on from the phase the brain is in, through the later phases (`toEnd`), until the fight is won, or
 * until the brain reaches `stopAt` (a still at a phase start, then another call). `profile` (default skilled; a function is
 * read when the step runs) is the bot's skill; `arena` the room as the bot reads it (`m40Routes.botArena`). Runs at time
 * scale 1. Fails when the fight is not won (or `stopAt` not reached) in `timeout` s (default 420) or `maxKnockouts` knock outs.
 */
export const bossFight = (o: { arena: BotArena; profile?: BotProfile | (() => BotProfile); stopAt?: 2 | 3; timeout?: number; maxKnockouts?: number | (() => number | undefined); seed?: number }): Step => ({ kind: 'bossFight', ...o });
/**
 * P6-036 Shiro's boss fight (M49): the Shiro boss bot (`shiroBot.ts`, input only: it reads `region('shiroFight')`, the roof's bolts
 * and the tail hold as a player sees them) plays the phase the brain is in and returns when the brain moves on to the next one (a
 * still at the next phase's start, then another call), or with `toEnd` plays on until the fight is won. `profile` (default skilled;
 * a function is read when the step runs) is the bot's skill. Runs at time scale 1. Fails when the phase is not cleared in
 * `timeout` s (default: the phase's own) or after `maxKnockouts` knock outs. `still` takes one picture the first frame the tail hold is in that phase.
 */
export const shiroFight = (o: { still?: { name: string; when: 'window' | 'hold' }; profile?: BotProfile | (() => BotProfile); toEnd?: boolean; timeout?: number; maxKnockouts?: number | (() => number | undefined); seed?: number } = {}): Step => ({ kind: 'shiroFight', ...o });
export const chase = (id: string, o: { timeout?: number; shots?: ChaseStill[] } = {}): Step => ({ kind: 'chase', id, ...o });

// ---- Read only predicates for `waitUntil` (a bot may look at the guards, as a player does) ----------------------------------

const wrapPi = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** The guard `id` is in one of these states (`patrol`, `suspicious`, `investigate`, `alert`, `search`, `return`, `idle`). False when there is no such guard. */
export const guardState = (id: string, ...states: AiState[]): ((w: World) => boolean) => (w) => {
  const g = w.guard(id);
  return !!g && states.includes(g.state);
};

/** The guard `id` sees the rat right now: in its central or peripheral cone, in range, in line of sight, light enough to count. */
export const guardSees = (id: string): ((w: World) => boolean) => (w) => w.guard(id)?.sees === true;

/**
 * The guard `id` looks away: the rat is outside even the peripheral cone (the angle between where the guard looks and the
 * direction to the rat is wider than the peripheral half angle). The moment to cross a lit gap.
 */
export const guardFacingAway = (id: string): ((w: World) => boolean) => (w) => {
  const g = w.guard(id);
  const p = w.pos();
  if (!g || !p) return false;
  const toRat = Math.atan2(p[0] - g.pos[0], p[2] - g.pos[2]);
  return Math.abs(wrapPi(toRat - g.yaw)) * (180 / Math.PI) > g.cone.periphHalf;
};

/**
 * P3-034: a Thread-Line hook swing (input only). Standing where the line aims at `hook` (the prompt is up), `gadget` throws
 * it; then `out`: `pump` works the swing with the stick along it, `climb` waits for the swing to settle and holds sprint up
 * the line; until `until` holds (a part taken) and at least `pumpFor` s went by. Then the release: `back` (default) sneaks
 * down the line to where it caught, pumps on the way back only while the swing would turn short of `land` (a box on the
 * floor plane, its floor at `y`), and at a turn over it lets go with `gadget` (straight down, a short drop); `jump` pumps on
 * and jumps off at the next far turn with the stick let go (route C's AC4 to AC5). Either way it must land in `land`. Runs at
 * time scale 1 at most, read every frame (a turn is a frame wide). `shot` is a still taken on the line as `out` is done.
 */
export const hookSwing = (hook: string, o: { out: 'pump' | 'climb'; until?: (w: World) => boolean; pumpFor?: number; release?: 'back' | 'jump'; land: { x0: number; x1: number; z0: number; z1: number; y: number }; timeout?: number; shot?: string }): Step => ({ kind: 'hookSwing', hook, ...o });

/** P3-034: rides the zip line `line` from under its high end (input only): `gadget` when the prompt names it, then down to its end and the landing. */
export const zipRide = (line: string, o: { timeout?: number } = {}): Step => ({ kind: 'zipRide', line, ...o });

/**
 * P4-027: the crow guard: while on, every control tick of every step watches the crows (read only `region('crows')`) and
 * presses `dodge` once a crow's dive aimed at the rat is `at` of the way in (default 0.45: the shadow has grown, as a player
 * reacts to the telegraph), on the floor only (no dodge on a line, a pole or in the air), and only while `when` holds. The
 * roll goes along the stick: `toward` (a point, or null for the stick as it is) turns it there for the press.
 */
export const crowGuard = (on: boolean, o: { at?: number; toward?: (w: World) => [number, number] | null; when?: (w: World) => boolean } = {}): Step => ({ kind: 'crowGuard', on, ...o });
