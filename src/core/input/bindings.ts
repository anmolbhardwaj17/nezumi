import {
  ACTION_DEFS,
  AXIS_ACTIONS,
  BUTTON_ACTIONS,
  isActionId,
  type ActionId,
  type AxisActionId,
  type ButtonActionId,
  type Vec2,
} from './actions';

/**
 * Binding data model and pure resolution. Devices publish a flat "source frame":
 * SourceId -> number (buttons 0 or 1, analog buttons 0..1, axes -1..1, mouse deltas in pixels).
 * Source ids: `key:<KeyboardEvent.code>`, `mouse:<button>`, `mouse:dx|dy`, `pad:b<n>`, `pad:ls:x|y`,
 * `pad:rs:x|y`, `act:<action>[:x|:y]` (injected by the debug API / autopilot), `touch:...` (P7-007, `touchSources`).
 */
export type SourceId = string;
export type SourceFrame = Map<SourceId, number>;

export interface ButtonBinding {
  type: 'button';
  source: SourceId;
  /** Value at or above which the source counts as pressed. Default 0.5. */
  threshold?: number;
}

export interface KeysAxisBinding {
  type: 'keys';
  up: SourceId;
  down: SourceId;
  left: SourceId;
  right: SourceId;
}

export interface AxesBinding {
  type: 'axes';
  x: SourceId;
  y: SourceId;
  /** Radial deadzone 0..1 (sticks). Default 0. */
  deadzone?: number;
  /** Multiplier. Default 1. */
  scale?: number;
  invertX?: boolean;
  invertY?: boolean;
  /** When true the contribution is multiplied by dt (units per second), for sticks that turn the camera. */
  perSecond?: boolean;
}

export type AxisBinding = KeysAxisBinding | AxesBinding;
export type Binding = ButtonBinding | AxisBinding;

export type BindingMap = { [A in ButtonActionId]: ButtonBinding[] } & { [A in AxisActionId]: AxisBinding[] };

const key = (code: string, threshold?: number): ButtonBinding =>
  threshold === undefined ? { type: 'button', source: `key:${code}` } : { type: 'button', source: `key:${code}`, threshold };
const pad = (n: number, threshold?: number): ButtonBinding =>
  threshold === undefined ? { type: 'button', source: `pad:b${n}` } : { type: 'button', source: `pad:b${n}`, threshold };
const mouse = (n: number): ButtonBinding => ({ type: 'button', source: `mouse:${n}` });

export const MOUSE_LOOK_SCALE = 0.0022; // radians per pixel
export const STICK_LOOK_RATE = 2.8; // radians per second at full deflection

export function defaultBindings(): BindingMap {
  return {
    move: [
      { type: 'keys', up: 'key:KeyW', down: 'key:KeyS', left: 'key:KeyA', right: 'key:KeyD' },
      { type: 'axes', x: 'pad:ls:x', y: 'pad:ls:y', deadzone: 0.2, invertY: true },
    ],
    look: [
      { type: 'axes', x: 'mouse:dx', y: 'mouse:dy', scale: MOUSE_LOOK_SCALE },
      { type: 'axes', x: 'pad:rs:x', y: 'pad:rs:y', deadzone: 0.2, scale: STICK_LOOK_RATE, perSecond: true },
    ],
    // Pad: sprint on the left trigger, the left stick press is rear up (TECH.md Input, P2-056).
    sprint: [key('ShiftLeft'), key('ShiftRight'), pad(6, 0.4)],
    sneak: [key('KeyC'), key('ControlLeft'), pad(11)],
    jump: [key('Space'), pad(0)],
    rear: [key('KeyR'), pad(10)],
    interact: [key('KeyE'), pad(2)],
    gnaw: [key('KeyF'), pad(3)],
    // P5-012: squeak moved from Q to V (Q is the shield's block).
    squeak: [key('KeyV'), pad(1)],
    // P5-072: the gadget button is G, the mouse's forward side button (Mouse 5) and the pad's D-pad right, one press like the
    // throw on the D-pad up. It shared the right mouse button and LB with block until P5-072 (every verb has its own button).
    gadget: [key('KeyG'), mouse(4), pad(15)],
    // P4-007: the throw on T, the middle mouse button and the pad's D-pad up (one press; in play the D-pad has no other use).
    throw: [key('KeyT'), mouse(1), pad(12)],
    // P3-013: every combat verb on a key, a mouse button and a pad button (one action per button, GAME.md input rule):
    // dodge on X, the mouse's back side button and RB; attack on the left mouse button, B (for bite) and RT.
    dodge: [key('KeyX'), mouse(3), pad(5)],
    attack: [mouse(0), key('KeyB'), pad(7, 0.4)],
    // P5-012: block (hold) on Q, the right mouse button and LB, the left hand's shoulder for a hold in a fight. LT stays sprint
    // (GAME.md asked for LT: a held LT could then never sprint with the shield). No other gameplay action shares them (P5-072).
    block: [key('KeyQ'), mouse(2), pad(4)],
    // P5-023: Ginko's two commands, each its own button (GAME.md input rule): Wait here / Follow on 1 and the D-pad left,
    // distract on 2 and the D-pad down (in play the D-pad has no other use). No mouse button: the mouse has none free.
    ally_hold: [key('Digit1'), pad(14)],
    ally_distract: [key('Digit2'), pad(13)],
    pause: [key('Escape'), key('KeyP'), pad(9)],
    ui_up: [key('ArrowUp'), pad(12)],
    ui_down: [key('ArrowDown'), pad(13)],
    ui_left: [key('ArrowLeft'), pad(14)],
    ui_right: [key('ArrowRight'), pad(15)],
    ui_confirm: [key('Enter'), key('NumpadEnter'), key('Space'), pad(0)],
    ui_cancel: [key('Escape'), key('Backspace'), pad(1)],
    // F (in play F is Gnaw, so menus only) and the pad's View / Create button (P2-075).
    ui_fullscreen: [key('KeyF'), pad(8)],
  };
}

/** Source ids the injected device (debug API) publishes for an action. Always bound, never rebindable. */
export function injectedSources(action: ActionId): { button: SourceId; x: SourceId; y: SourceId } {
  return { button: `act:${action}`, x: `act:${action}:x`, y: `act:${action}:y` };
}

/** Injected bindings are appended to every action so debug.input uses exactly the same resolution as a real device. */
export function injectedBinding(action: ButtonActionId): ButtonBinding;
export function injectedBinding(action: AxisActionId): AxisBinding;
export function injectedBinding(action: ActionId): Binding {
  const s = injectedSources(action);
  if (ACTION_DEFS[action].kind === 'button') return { type: 'button', source: s.button };
  const accumulate = ACTION_DEFS[action as AxisActionId].mode === 'accumulate';
  // Injected look is a rate (radians per second), like a stick, so it does not depend on how often it is set.
  return accumulate ? { type: 'axes', x: s.x, y: s.y, perSecond: true } : { type: 'axes', x: s.x, y: s.y };
}

/**
 * P7-007: radians of look per CSS pixel of a touch drag on the right half of the screen. Larger than the mouse's, since a
 * phone is narrow. P7-336 (Anmol: too fast on a phone): 0.003, a 300 px drag turns about 52 degrees, and the drag eases
 * out over TOUCH_LOOK_SMOOTH_S (touch.ts). The Camera sensitivity setting scales it like the mouse.
 */
export const TOUCH_LOOK_SCALE = 0.003;

/**
 * P7-007: source ids the touch device (src/core/input/touch.ts) publishes for an action: one on screen button per button
 * action (`touch:b:<action>`), the floating stick (`touch:move:x|y`, y +1 forward) and the drag (`touch:look:x|y`, CSS px).
 */
export function touchSources(action: ActionId): { button: SourceId; x: SourceId; y: SourceId } {
  if (action === 'move') return { button: 'touch:b:move', x: 'touch:move:x', y: 'touch:move:y' };
  if (action === 'look') return { button: 'touch:b:look', x: 'touch:look:x', y: 'touch:look:y' };
  return { button: `touch:b:${action}`, x: `touch:b:${action}:x`, y: `touch:b:${action}:y` };
}

/** P7-007: touch bindings are fixed (never rebindable, never saved), appended to every action like the injected one. */
export function touchBinding(action: ButtonActionId): ButtonBinding;
export function touchBinding(action: AxisActionId): AxisBinding;
export function touchBinding(action: ActionId): Binding {
  const s = touchSources(action);
  if (ACTION_DEFS[action].kind === 'button') return { type: 'button', source: s.button };
  if (action === 'look') return { type: 'axes', x: s.x, y: s.y, scale: TOUCH_LOOK_SCALE };
  return { type: 'axes', x: s.x, y: s.y };
}

const val = (f: SourceFrame, s: SourceId): number => f.get(s) ?? 0;

/** Analog strength 0..1 of a button action (max over its bindings), used with threshold for `down`. */
export function resolveButton(bindings: readonly ButtonBinding[], frame: SourceFrame): { down: boolean; value: number } {
  let value = 0;
  let down = false;
  for (const b of bindings) {
    const v = Math.abs(val(frame, b.source));
    if (v > value) value = v;
    if (v >= (b.threshold ?? 0.5)) down = true;
  }
  return { down, value: Math.min(1, value) };
}

function radialDeadzone(x: number, y: number, dz: number): Vec2 {
  const len = Math.hypot(x, y);
  if (len <= dz || len === 0) return { x: 0, y: 0 };
  const k = (Math.min(1, len) - dz) / (1 - dz) / len;
  return { x: x * k, y: y * k };
}

function resolveOneAxis(b: AxisBinding, frame: SourceFrame, dt: number): Vec2 {
  if (b.type === 'keys') {
    const down = (s: SourceId): number => (val(frame, s) >= 0.5 ? 1 : 0);
    return { x: down(b.right) - down(b.left), y: down(b.up) - down(b.down) };
  }
  let { x, y } = { x: val(frame, b.x), y: val(frame, b.y) };
  if (b.deadzone) ({ x, y } = radialDeadzone(x, y, b.deadzone));
  const k = (b.scale ?? 1) * (b.perSecond ? dt : 1);
  return { x: x * k * (b.invertX ? -1 : 1), y: y * k * (b.invertY ? -1 : 1) };
}

/**
 * Sums every binding's contribution. `clampLength` (used for level axes like move) limits the
 * result to unit length so diagonals are not faster and keyboard + stick together do not exceed 1.
 */
export function resolveAxis2(bindings: readonly AxisBinding[], frame: SourceFrame, dt: number, clampLength: boolean): Vec2 {
  let x = 0;
  let y = 0;
  for (const b of bindings) {
    const c = resolveOneAxis(b, frame, dt);
    x += c.x;
    y += c.y;
  }
  if (clampLength) {
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
  }
  return { x: x + 0, y: y + 0 }; // + 0 turns -0 into 0
}

// ---- Rebinding data model -------------------------------------------------------------------

export function cloneBindings(m: BindingMap): BindingMap {
  return JSON.parse(JSON.stringify(m)) as BindingMap;
}

/** Sources used by a binding (for conflict checks and UI labels). */
export function bindingSources(b: Binding): SourceId[] {
  if (b.type === 'button') return [b.source];
  if (b.type === 'keys') return [b.up, b.down, b.left, b.right];
  return [b.x, b.y];
}

/** Actions (other than `except`) that already use `source`. Used to warn or swap during rebinding. */
export function findConflicts(m: BindingMap, source: SourceId, except?: ActionId): ActionId[] {
  const out: ActionId[] = [];
  for (const a of [...BUTTON_ACTIONS, ...AXIS_ACTIONS]) {
    if (a === except) continue;
    if ((m[a] as Binding[]).some((b) => bindingSources(b).includes(source))) out.push(a);
  }
  return out;
}

/** Returns a new map where button action `action`'s `slot` is replaced (or appended when slot is past the end). */
export function rebindButton(m: BindingMap, action: ButtonActionId, slot: number, source: SourceId): BindingMap {
  const next = cloneBindings(m);
  const list = next[action];
  const nb: ButtonBinding = { type: 'button', source };
  if (slot >= 0 && slot < list.length) list[slot] = nb;
  else list.push(nb);
  return next;
}

export function resetAction(m: BindingMap, action: ActionId): BindingMap {
  const next = cloneBindings(m);
  (next as Record<ActionId, Binding[]>)[action] = defaultBindings()[action] as Binding[];
  return next;
}

const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function parseBinding(raw: unknown): Binding | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (r.type === 'button' && isStr(r.source)) {
    return isNum(r.threshold) ? { type: 'button', source: r.source, threshold: r.threshold } : { type: 'button', source: r.source };
  }
  if (r.type === 'keys' && isStr(r.up) && isStr(r.down) && isStr(r.left) && isStr(r.right)) {
    return { type: 'keys', up: r.up, down: r.down, left: r.left, right: r.right };
  }
  if (r.type === 'axes' && isStr(r.x) && isStr(r.y)) {
    const b: AxesBinding = { type: 'axes', x: r.x, y: r.y };
    if (isNum(r.deadzone)) b.deadzone = r.deadzone;
    if (isNum(r.scale)) b.scale = r.scale;
    if (r.invertX === true) b.invertX = true;
    if (r.invertY === true) b.invertY = true;
    if (r.perSecond === true) b.perSecond = true;
    return b;
  }
  return null;
}

/**
 * Version of the stored overrides (`{v, overrides}`). P5-068: 2 since block took Q and squeak moved to V (P5-012); 3 since
 * the gadget button left the right mouse button and LB to block (P5-072); 4 since Ginko's commands took 1, 2 and the D-pad's
 * left and down (P5-023). An older file is upgraded by `migrateBindings`
 * (bindingMigrate.ts) when it loads.
 */
export const BINDINGS_VERSION = 4;

/** Overrides persist as JSON: only actions the user changed. */
export function serializeBindings(m: BindingMap): string {
  const def = defaultBindings();
  const out: Record<string, Binding[]> = {};
  for (const a of [...BUTTON_ACTIONS, ...AXIS_ACTIONS]) {
    if (JSON.stringify(m[a]) !== JSON.stringify(def[a])) out[a] = m[a] as Binding[];
  }
  return JSON.stringify({ v: BINDINGS_VERSION, overrides: out });
}

/**
 * P5-068: a gameplay button action may be stored with no binding at all (`[]`: unbound, the bindings migration leaves
 * squeak so when its new key is taken). Movement, the camera, pause and the menu actions never: an empty list keeps them.
 */
const mayBeUnbound = (a: ActionId): boolean => ACTION_DEFS[a].kind === 'button' && a !== 'pause' && !a.startsWith('ui_');

/**
 * The valid overrides in stored JSON (only the actions it names with at least one usable binding, or an empty list where
 * `mayBeUnbound`), or null when it is not an overrides file. Never throws.
 */
export function parseOverrides(json: string | null | undefined): Partial<Record<ActionId, Binding[]>> | null {
  if (!json) return null;
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return null;
  }
  const overrides = (data as { overrides?: unknown } | null)?.overrides;
  if (typeof overrides !== 'object' || overrides === null) return null;
  const out: Partial<Record<ActionId, Binding[]>> = {};
  for (const [name, list] of Object.entries(overrides)) {
    if (!isActionId(name) || !Array.isArray(list)) continue;
    const wantButton = ACTION_DEFS[name].kind === 'button';
    const ok = list
      .map(parseBinding)
      .filter((b): b is Binding => b !== null && (b.type === 'button') === wantButton);
    if (ok.length > 0 || (list.length === 0 && mayBeUnbound(name))) out[name] = ok;
  }
  return out;
}

/**
 * Parses saved overrides on top of defaults. Never throws: unknown actions, wrong-kind bindings
 * and malformed entries are dropped, and an action left with no valid bindings keeps its defaults (a stored empty list
 * unbinds a gameplay button action, see `parseOverrides`). The version is not checked here: `loadBindings` migrates.
 */
export function parseBindings(json: string | null | undefined): BindingMap {
  const m = defaultBindings();
  const overrides = parseOverrides(json);
  if (overrides) for (const [name, list] of Object.entries(overrides)) (m as Record<string, Binding[]>)[name] = list;
  return m;
}
