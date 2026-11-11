import type { Vec3Tuple } from '../../core/events';
import type { GuardInfo } from '../../actors/ai/guard';
import { ROOF_HOOK_SPOTS, ROOF_HOOKS, ROOF_PARTS, type RoofPartId } from '../../world/regions/shotengai/layout';
import { LAMP_STOP, WORKER_STOPS } from './data';

/**
 * P7-172 (Anmol 2026-11-10 playtest: stuck on the roof hooks, no idea what came next): the parts step told one step at a
 * time, in the order of the M18 solution's route. Pure: the script feeds it what the rat and the worker are doing and sets
 * the step's hint (`host.setHint`), the HUD marker and the hook halo from the answer.
 *
 * The route: hide under the vent by the ladder top while the worker walks; once he stands at the lamp by the ladder with
 * his head up (his headlamp off the walkway), sneak east to the spring's hook (the second hook), stand under it facing out
 * over the arcade, press the gadget at the Hook prompt, pump out to the box (a part is taken by the body passing within
 * `PART_REACH` of it), swing back over the walkway and let go. East past his round: the wire coil lies on the walkway grating.
 * At the walkway's east end wait for him to look up at a lamp, then the last hook by the hatch: climb the line to the LED
 * bead, back down, swing back and let go.
 */

/** The order the solution takes the parts in (the guide always points at the first one left). */
export const ROUTE: readonly RoofPartId[] = ['spring', 'coil', 'led'];

/** Within this flat distance (m) of a hook's throw spot the marker lifts from the deck spot to the hook itself. */
export const AT_SPOT = 0.45;
/** Seconds of his lamp check left for the guide to still say go (a sneak to the hook and a swing take about this long). */
export const GO_LEFT = { spring: 7, led: 5 } as const;
/** His first 1.5 s at a lamp he turns to it: his eyes still sweep the walkway. */
const TURN_IN = 1.5;

/** Every hint the guide gives (each at most 90 characters, starting with a verb or a button: `stepLint`). */
export const ROOF_HINTS = {
  calm: 'Hide under the vent by the ladder top and wait for the worker to calm down',
  springWait: 'Hide under the vent by the ladder. Go when the worker stops at the lamp there and looks up',
  springGo: 'Go now, he is looking up: sneak east to the marked hook and stand on the walkway under it',
  springAim: 'Face the spring’s box out over the arcade, then press {gadget} when the Hook prompt shows',
  springLine: 'Swing out with {move} toward the box. Pass close to the spring and you take it',
  coil: 'Walk east past the worker’s lamp. The wire coil lies on the walkway: walk over it',
  ledWait: 'Wait at the walkway’s east end. Go when the worker stops at a lamp and looks up',
  ledGo: 'Go now, he is looking up: stand on the walkway under the last hook, by the hatch',
  ledAim: 'Face the LED bead’s box by the hook, then press {gadget} when the Hook prompt shows',
  ledLine: 'Hold {sprint} to climb the line up to the LED bead beside the hook',
  back: 'Hold {sneak} to go down, pump {move} back over the walkway, then {jump} to let go',
} as const;

export type RoofHintId = keyof typeof ROOF_HINTS;

export interface RoofGuideIn {
  /** Parts taken so far. */
  taken: ReadonlySet<RoofPartId>;
  /** Feet (world m). */
  feet: Vec3Tuple;
  /** The roof hook whose line holds the rat now (`hook_roof_*`), or null. */
  line: string | null;
  /** The worker as the guards snapshot has him, or null (not spawned). */
  worker: Pick<GuardInfo, 'pos' | 'state' | 'work'> | null;
}

export interface RoofGuideOut {
  hint: RoofHintId;
  /** The part the guide points at next, or null with all three in. */
  next: RoofPartId | null;
  /** Where the HUD marker goes (world m), or null for the objective's own. */
  marker: Vec3Tuple | null;
  /** The hook the halo marks (the next part's hook while it is not in hand), or null. */
  halo: string | null;
}

const flat = (a: Vec3Tuple, b: readonly number[]): number => Math.hypot(a[0] - (b[0] ?? 0), a[2] - (b[2] ?? 0));

/** The worker stands at his lamp stop `x` with his head up at it, calm, with at least `left` s of the check to go. */
export function lookingUp(w: RoofGuideIn['worker'], x: number, left: number): boolean {
  if (!w || (w.state !== 'idle' && w.state !== 'patrol')) return false;
  const k = w.work;
  return !!k && k.kind === 'lamp' && Math.abs(w.pos[0] - x) < 0.4 && k.t >= TURN_IN && k.t < LAMP_STOP - left;
}

/** The hook point of a roof hook id. */
export function hookPoint(id: string): Vec3Tuple | null {
  const h = ROOF_HOOKS.find((x) => x.id === id);
  return h ? [h.point[0], h.point[1], h.point[2]] : null;
}

/** The part a roof hook serves (the coil's hook at x 28 serves none since P4-056: its coil fell onto the walkway). */
export function partOfHook(id: string): RoofPartId | null {
  for (const k of ['spring', 'led'] as const) if (ROOF_PARTS[k].hook === id) return k;
  return null;
}

/**
 * The step now: the hint, the marker and the halo. `partAt` gives where a part lies (the coil on the grating, the others on
 * their boxes).
 */
export function roofGuide(s: RoofGuideIn, partAt: (k: RoofPartId) => Vec3Tuple): RoofGuideOut {
  const next = ROUTE.find((k) => !s.taken.has(k)) ?? null;
  const [west, east] = WORKER_STOPS;
  // On a roof hook's line: take its part if it is still there, else back to the walkway.
  if (s.line) {
    const k = partOfHook(s.line);
    if (k && !s.taken.has(k)) return { hint: k === 'spring' ? 'springLine' : 'ledLine', next, marker: partAt(k), halo: null };
    // The way back: the marker on the deck spot the line was thrown from (where to let go over).
    const from = (Object.keys(ROOF_PARTS) as RoofPartId[]).find((p) => ROOF_PARTS[p].hook === s.line);
    const spot = from ? ROOF_HOOK_SPOTS[from] : null;
    return { hint: 'back', next, marker: spot ? [spot[0], spot[1], spot[2]] : null, halo: null };
  }
  if (!next) return { hint: 'back', next, marker: null, halo: null };
  const w = s.worker;
  const calm = !w || w.state === 'idle' || w.state === 'patrol';
  if (next === 'coil') return { hint: calm ? 'coil' : 'calm', next, marker: partAt('coil'), halo: null };
  const hook = ROOF_PARTS[next].hook;
  const spot = ROOF_HOOK_SPOTS[next];
  const at = flat(s.feet, spot) < AT_SPOT;
  const marker: Vec3Tuple = at ? (hookPoint(hook) ?? [spot[0], spot[1], spot[2]]) : [spot[0], spot[1], spot[2]];
  if (!calm) return { hint: 'calm', next, marker, halo: hook };
  if (at) return { hint: next === 'spring' ? 'springAim' : 'ledAim', next, marker, halo: hook };
  // The spring's hook is by his east lamp: only while he looks up at the west one. The LED bead's is past his round: either.
  const go = next === 'spring' ? lookingUp(w, west, GO_LEFT.spring) : lookingUp(w, east, GO_LEFT.led) || lookingUp(w, west, GO_LEFT.led);
  const hint: RoofHintId = next === 'spring' ? (go ? 'springGo' : 'springWait') : go ? 'ledGo' : 'ledWait';
  return { hint, next, marker, halo: hook };
}
