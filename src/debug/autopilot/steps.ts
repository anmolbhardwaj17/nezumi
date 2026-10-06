import type { MoveMode, Step, Target, World } from './types';

/** Solution script DSL (VERIFY.md). Steps are plain data; `runner.ts` plays them through the real input actions. */

/** Walk to an anchor or [x, z], optionally through waypoints (until the navmesh lands). Stops early if a region link carries the rat away. */
export const goto = (target: Target, o: { via?: Target[]; mode?: MoveMode; tol?: number; timeout?: number } = {}): Step => ({ kind: 'goto', target, ...o });

/** Wait (without input) until the predicate holds. `timeout` is in simulated seconds. */
export const waitUntil = (label: string, test: (w: World) => boolean, o: { timeout?: number } = {}): Step => ({ kind: 'waitUntil', label, test, ...o });

export const wait = (seconds: number): Step => ({ kind: 'wait', seconds });

/** Press interact once the focused interactable is `focus` (any if omitted). */
export const interact = (o: { focus?: string; timeout?: number } = {}): Step => ({ kind: 'interact', ...o });

/** Hold an action for some seconds or until the predicate holds. */
export const hold = (action: string, o: { seconds?: number; until?: (w: World) => boolean; timeout?: number } = {}): Step => ({ kind: 'hold', action, ...o });

/** Hold gnaw until the gnawable (`id`, any if omitted) is chewed through. */
export const gnaw = (id?: string, o: { timeout?: number } = {}): Step => ({ kind: 'gnaw', ...(id ? { id } : {}), ...o });

/** Sneak on or off for the goto steps that follow. */
export const sneak = (on = true): Step => ({ kind: 'sneak', on });

/** Press jump while holding move toward a target (straight ahead of the camera if omitted), then wait to land. */
export const jump = (o: { toward?: Target; sprint?: boolean } = {}): Step => ({ kind: 'jump', ...o });

/** Push toward a wall until the rat climbs it, and keep going until it stands on top. */
export const climb = (toward: Target, o: { timeout?: number } = {}): Step => ({ kind: 'climb', toward, ...o });
