import type { ActionId } from './actions';
import { BINDINGS_VERSION, cloneBindings, findConflicts, parseBindings, parseOverrides, serializeBindings, type BindingMap, type ButtonBinding, type SourceId } from './bindings';
import { actionName, isPadSource, sourceLabel } from './labels';

/**
 * P5-068: upgrades stored control overrides (localStorage `nezumi.bindings`, `{v, overrides}`) to `BINDINGS_VERSION`, in
 * the same shape as the save's `SAVE_VERSION` / `MIGRATIONS`. A step may leave a line for the Key bindings screen (shown
 * once, `takeBindingNotice`) when it had to unbind something.
 */

/** What a step returns: the upgraded map and the lines it leaves for the player. */
export interface BindingStep {
  map: BindingMap;
  notice: string[];
}

export interface BindingMigration {
  /** The upgraded file to store (version `BINDINGS_VERSION`). */
  json: string;
  /** The version it was. */
  from: number;
  /** The one time notice for the Key bindings screen, or ''. */
  notice: string;
}

const Q = 'key:KeyQ';
const V = 'key:KeyV';
const btn = (source: SourceId): ButtonBinding => ({ type: 'button', source });

/** Version 1 defaults that version 2 changed (P5-012): squeak was Q and the pad's B; block did not exist. */
const V1_SQUEAK: ButtonBinding[] = [btn(Q), btn('pad:b1')];

/** Gameplay actions other than `except` that use `source` (the menu actions share keys with play by design). */
const playUsers = (m: BindingMap, source: SourceId, except: readonly ActionId[]): ActionId[] =>
  findConflicts(m, source).filter((a) => !except.includes(a) && !a.startsWith('ui_'));

const hasKey = (list: readonly ButtonBinding[]): boolean => list.some((b) => !isPadSource(b.source));
const hasPad = (list: readonly ButtonBinding[]): boolean => list.some((b) => isPadSource(b.source));

/**
 * 1 to 2 (P5-012 put block on Q, the right mouse button and LB, and moved squeak from Q to V). A squeak still on Q (a
 * version 1 file that changed squeak's other binding, or never changed it) moves to V when no other gameplay action has V;
 * when one has (the player put a verb on V), squeak loses Q and is left without a key. Block is new: a source the player
 * gave another action stays there and block lets go of it (the gadget button shared block's sources in version 2; the 2 to
 * 3 step parts them). Either loss of a key leaves a notice line.
 */
export function bindingsV1ToV2(overrides: string): BindingStep {
  const custom = parseOverrides(overrides) ?? {};
  const m = cloneBindings(parseBindings(overrides));
  if (!custom.squeak) m.squeak = V1_SQUEAK.map((b) => ({ ...b }));
  const notice: string[] = [];

  if (m.squeak.some((b) => b.source === Q)) {
    const onV = playUsers(m, V, ['squeak']);
    if (onV.length === 0) {
      const hadV = m.squeak.some((b) => b.source === V);
      m.squeak = hadV ? m.squeak.filter((b) => b.source !== Q) : m.squeak.map((b) => (b.source === Q ? { ...b, source: V } : b));
    } else {
      m.squeak = m.squeak.filter((b) => b.source !== Q);
      if (!hasKey(m.squeak)) notice.push(`Q is Block now and V is on ${actionName(onV[0] as ActionId)}, so Squeak has no key. Pick one below.`);
    }
  }

  const kept: ButtonBinding[] = [];
  const lost: { source: SourceId; holder: ActionId }[] = [];
  for (const b of m.block) {
    const holder = playUsers(m, b.source, ['block', 'gadget'])[0];
    if (holder) lost.push({ source: b.source, holder });
    else kept.push(b);
  }
  m.block = kept;
  const say = (device: 'key' | 'pad button', has: (l: readonly ButtonBinding[]) => boolean): void => {
    if (has(m.block)) return;
    const l = lost.find((x) => isPadSource(x.source) === (device === 'pad button'));
    if (l) notice.push(`Block has no ${device}: ${sourceLabel(l.source)} stays on ${actionName(l.holder)}. Pick one below.`);
  };
  say('key', hasKey);
  say('pad button', hasPad);
  return { map: m, notice };
}

/** P5-072: the gadget button's new default per device (key, mouse, pad). */
const GADGET_NEW: Record<'key' | 'mouse' | 'pad', SourceId> = { key: 'key:KeyG', mouse: 'mouse:4', pad: 'pad:b15' };
const deviceOf = (s: SourceId): 'key' | 'mouse' | 'pad' => (isPadSource(s) ? 'pad' : s.startsWith('mouse:') ? 'mouse' : 'key');

/**
 * 2 to 3 (P5-072: the gadget button left the right mouse button and LB, which it shared with block, for Mouse 5 and the
 * D-pad right). Every gadget source another gameplay action also holds (block's right mouse button and LB in a file that
 * changed gadget's key, or a verb the player put on Mouse 5 or the D-pad right) goes to the gadget's new default for that
 * device when it is free; when it is not, the other action keeps it and gadget lets go. A gadget left with no key or no pad
 * button leaves a notice line.
 */
export function bindingsV2ToV3(overrides: string): BindingStep {
  const m = cloneBindings(parseBindings(overrides));
  const kept: ButtonBinding[] = [];
  const lost: { source: SourceId; holder: ActionId }[] = [];
  for (const b of m.gadget) {
    if (playUsers(m, b.source, ['gadget']).length === 0) {
      if (!kept.some((k) => k.source === b.source)) kept.push(b);
      continue;
    }
    const to = GADGET_NEW[deviceOf(b.source)];
    const holder = playUsers(m, to, ['gadget'])[0];
    if (holder) lost.push({ source: to, holder });
    else if (!kept.some((k) => k.source === to)) kept.push({ type: 'button', source: to });
  }
  m.gadget = kept;
  const notice: string[] = [];
  const say = (device: 'key' | 'pad button', has: (l: readonly ButtonBinding[]) => boolean): void => {
    if (has(m.gadget)) return;
    const l = lost.find((x) => isPadSource(x.source) === (device === 'pad button'));
    if (l) notice.push(`Gadget has no ${device}: ${sourceLabel(l.source)} stays on ${actionName(l.holder)}. Pick one below.`);
  };
  say('key', hasKey);
  say('pad button', hasPad);
  return { map: m, notice };
}

/**
 * 3 to 4 (P5-023: Ginko's commands are new actions, `ally_hold` on 1 and the D-pad left, `ally_distract` on 2 and the D-pad
 * down). A version 3 file has no line for them, so they get those defaults; a source the player gave another gameplay verb
 * stays with that verb and the ally command lets go of it (as block did in 1 to 2), with a notice when one is left with no
 * key or no pad button.
 */
export function bindingsV3ToV4(overrides: string): BindingStep {
  const m = cloneBindings(parseBindings(overrides));
  const notice: string[] = [];
  for (const a of ['ally_hold', 'ally_distract'] as const) {
    const kept: ButtonBinding[] = [];
    const lost: { source: SourceId; holder: ActionId }[] = [];
    for (const b of m[a]) {
      const holder = playUsers(m, b.source, [a])[0];
      if (holder) lost.push({ source: b.source, holder });
      else kept.push(b);
    }
    m[a] = kept;
    for (const [device, has] of [['key', hasKey], ['pad button', hasPad]] as const) {
      if (has(m[a])) continue;
      const l = lost.find((x) => isPadSource(x.source) === (device === 'pad button'));
      if (l) notice.push(`${actionName(a)} has no ${device}: ${sourceLabel(l.source)} stays on ${actionName(l.holder)}. Pick one below.`);
    }
  }
  return { map: m, notice };
}

/** `BINDING_MIGRATIONS[n]` upgrades a version n overrides file (its JSON) to n+1. */
export const BINDING_MIGRATIONS: Record<number, (overrides: string) => BindingStep> = { 1: bindingsV1ToV2, 2: bindingsV2ToV3, 3: bindingsV3ToV4 };

/**
 * Upgrades a stored overrides file, or null when there is nothing to do (no file, not JSON, already current, or newer:
 * a newer file is read as it is). A file without a version is version 1 (the first format already wrote `v: 1`).
 */
export function migrateBindings(json: string | null | undefined): BindingMigration | null {
  if (!json || parseOverrides(json) === null) return null;
  const raw = JSON.parse(json) as { v?: unknown };
  const from = typeof raw.v === 'number' && Number.isInteger(raw.v) && raw.v >= 1 ? raw.v : 1;
  if (from >= BINDINGS_VERSION) return null;
  let cur = json;
  const notice: string[] = [];
  for (let v = from; v < BINDINGS_VERSION; v++) {
    const step = BINDING_MIGRATIONS[v];
    if (!step) break;
    const r = step(cur);
    notice.push(...r.notice);
    cur = serializeBindings(r.map);
  }
  return { json: cur, from, notice: notice.join(' ') };
}
