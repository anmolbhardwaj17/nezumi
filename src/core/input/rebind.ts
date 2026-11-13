import type { ButtonActionId } from './actions';
import { cloneBindings, findConflicts, type ButtonBinding, type BindingMap, type SourceId } from './bindings';
import { isPadSource, isSlotted, type RebindableAction, REBINDABLE_ACTIONS, actionName } from './labels';

export interface RebindResult {
  ok: boolean;
  map: BindingMap;
  /** Another action that had the source and received this action's old one (a swap). */
  swapped: ButtonActionId | null;
  /** Why it was refused (ok is false), in words for the player. */
  reason?: string;
}

const sameDevice = (a: SourceId, b: SourceId): boolean => isPadSource(a) === isPadSource(b);
const sourceKind = (s: SourceId): string => s.split(':')[0] ?? '';
const slotOf = (list: readonly ButtonBinding[], source: SourceId, perSlot: boolean): number =>
  list.findIndex((b) => (perSlot ? sourceKind(b.source) === sourceKind(source) : sameDevice(b.source, source)));
const LMB: SourceId = 'mouse:0';

/**
 * Binds `source` (a key, mouse button or pad button) to `action` in place of the action's first binding on the same
 * device (a slotted action like Bite: the binding of the same kind, so a key never replaces its mouse button). A source another gameplay action already uses is swapped over to this action's old one. Sources used by
 * movement, camera or pause are refused. Pure: returns a new map.
 */
export function applyRebind(map: BindingMap, action: RebindableAction, source: SourceId): RebindResult {
  // P7-126: the left mouse button is Bite's; no other verb may take it (a click is also how menus and the pointer lock work).
  if (source === LMB && action !== 'attack') return { ok: false, map, swapped: null, reason: `Left mouse button is ${actionName('attack')}` };
  // Bite keeps the left mouse button: another mouse button would free it (a swap could hand it to another verb).
  if (action === 'attack' && source.startsWith('mouse:') && source !== LMB) return { ok: false, map, swapped: null, reason: 'Bite stays on the left mouse button' };
  const next = cloneBindings(map);
  const blockers = findConflicts(next, source, action).filter((a) => !(REBINDABLE_ACTIONS as readonly string[]).includes(a) && !a.startsWith('ui_'));
  if (blockers.length > 0) {
    const b = blockers[0];
    return { ok: false, map, swapped: null, reason: `Already used by ${b ? actionName(b) : 'another control'}` };
  }
  const mine = next[action];
  const slot = slotOf(mine, source, isSlotted(action));
  const oldSource = slot >= 0 ? mine[slot]?.source : undefined;
  if (oldSource === source) return { ok: true, map, swapped: null };
  let swapped: ButtonActionId | null = null;
  for (const other of REBINDABLE_ACTIONS) {
    if (other === action) continue;
    const list = next[other];
    const i = list.findIndex((b) => b.source === source);
    if (i < 0) continue;
    swapped = other;
    if (oldSource) list[i] = { type: 'button', source: oldSource };
    else if (list.length > 1) list.splice(i, 1);
  }
  const nb: ButtonBinding = { type: 'button', source };
  if (slot >= 0) mine[slot] = nb;
  else mine.push(nb);
  return { ok: true, map: next, swapped };
}
