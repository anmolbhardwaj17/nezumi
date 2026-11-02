/**
 * Action definitions. Gameplay code reads actions only (never keys or pads), so touch or any
 * other device can be added later as one more InputDevice without touching gameplay.
 *
 * Axis conventions: move.y +1 = forward; move.x +1 = right; look.x +1 = look right,
 * look.y +1 = look down (screen delta convention, same as mouse dy).
 */
export type AxisMode = 'level' | 'accumulate';

export interface ButtonActionDef {
  kind: 'button';
}
export interface AxisActionDef {
  kind: 'axis2';
  /** level: value is the current stick/key state, length clamped to 1. accumulate: summed deltas until endStep. */
  mode: AxisMode;
}
export type ActionDef = ButtonActionDef | AxisActionDef;

export const ACTION_DEFS = {
  move: { kind: 'axis2', mode: 'level' },
  look: { kind: 'axis2', mode: 'accumulate' },
  sprint: { kind: 'button' },
  sneak: { kind: 'button' },
  jump: { kind: 'button' },
  /** Rear up on the hind legs (P2-056): hold, or tap to stay up until the rat moves. */
  rear: { kind: 'button' },
  interact: { kind: 'button' },
  gnaw: { kind: 'button' },
  squeak: { kind: 'button' },
  gadget: { kind: 'button' },
  /** P4-007: lob the ready throwable (pepper pellet, firecracker) to the floor under the screen centre. One press, no hold. */
  throw: { kind: 'button' },
  dodge: { kind: 'button' },
  attack: { kind: 'button' },
  /** P5-012: hold to raise the bottle-cap shield (when it is the gadget in the slot). One button, no combo. */
  block: { kind: 'button' },
  /** P5-023: Ginko, the ally escort: toggle Wait here and Follow. One press, its own button. */
  ally_hold: { kind: 'button' },
  /** P5-023: send Ginko to the marker under the screen centre to rattle something (a distraction). One press, its own button. */
  ally_distract: { kind: 'button' },
  pause: { kind: 'button' },
  ui_up: { kind: 'button' },
  ui_down: { kind: 'button' },
  ui_left: { kind: 'button' },
  ui_right: { kind: 'button' },
  ui_confirm: { kind: 'button' },
  ui_cancel: { kind: 'button' },
  /** Fullscreen on and off (P2-075). Only acted on while a menu is open: in play F is Gnaw. */
  ui_fullscreen: { kind: 'button' },
} as const satisfies Record<string, ActionDef>;

export type ActionId = keyof typeof ACTION_DEFS;
export const ACTION_IDS = Object.keys(ACTION_DEFS) as ActionId[];

export type ButtonActionId = {
  [K in ActionId]: (typeof ACTION_DEFS)[K] extends ButtonActionDef ? K : never;
}[ActionId];
export type AxisActionId = Exclude<ActionId, ButtonActionId>;

export const BUTTON_ACTIONS = ACTION_IDS.filter((a): a is ButtonActionId => ACTION_DEFS[a].kind === 'button');
export const AXIS_ACTIONS = ACTION_IDS.filter((a): a is AxisActionId => ACTION_DEFS[a].kind === 'axis2');

export function isActionId(s: string): s is ActionId {
  return Object.prototype.hasOwnProperty.call(ACTION_DEFS, s);
}
export function isButtonAction(a: ActionId): a is ButtonActionId {
  return ACTION_DEFS[a].kind === 'button';
}

export interface Vec2 {
  x: number;
  y: number;
}
