import type { ButtonActionId } from '../../core/input';

/**
 * P7-007: which on screen buttons the touch controls show now. Pure, so the rules are tested without a DOM. The facts come
 * from the same places the prompt pill and the HUD chips read (`Hud.touchContext()` and the player snapshot): a button
 * shows only when its action can do something now. Jump is always there; Sneak too (it is a toggle on touch).
 *
 * Climbing has no button: the rat climbs by pushing the stick into a climbable (GAME.md Climb). While it climbs, the
 * Jump button reads "Leap off".
 */

export type PromptAction = 'interact' | 'gnaw' | 'gadget' | 'jump' | 'attack';

/** What the HUD shows now (its prompt pill and chips). */
export interface HudTouchContext {
  /** The prompt pill: its button and verb ("Hide", "Drop", "Chew through the rope"), or null when none shows. */
  prompt: { action: PromptAction; verb: string } | null;
  /** The gadget chip's gadget (the Thread-Line's shows only where it can be used), or null. */
  gadget: string | null;
  /** Throws of the ready throwable left, or null when there is none. */
  throwLeft: number | null;
  /** Ginko's two commands are on (with the word the hold button gives now: Wait or Follow). */
  ally: { holdWord: string } | null;
  /** A fight is on (the strip shows), and whether the shield is the slot's gadget. */
  fight: { shield: boolean } | null;
}

/** Nothing on the HUD (a cutscene, or before the first update). */
export const NO_TOUCH_HUD: HudTouchContext = { prompt: null, gadget: null, throwLeft: null, ally: null, fight: null };

/** The player facts the buttons need (a subset of the player snapshot). */
export interface TouchPlayerFacts {
  mode?: string;
  carrying?: string | null;
  squeakCooldown?: number;
  sneaking?: boolean;
  hidden?: boolean;
  /** The teeth are on something: Chew stays while held. */
  chewing?: boolean;
  /** A hold to use under way (a valve): the interact button stays while held. */
  hold?: { id: string } | null;
}

/** Where a button sits in the right hand cluster (styles.css `.touch-btn[data-slot]`). */
export type TouchSlot = 'jump' | 'context' | 'sneak' | 'squeak' | 'rear' | 'throw' | 'gadget' | 'attack' | 'dodge' | 'block' | 'ally_hold' | 'ally_distract';

export interface TouchButtonSpec {
  action: ButtonActionId;
  slot: TouchSlot;
  /** The short word under the icon. */
  label: string;
  /** hold: down while the finger is on it; toggle: a tap turns it on or off (sneak). */
  kind: 'hold' | 'toggle';
  /** Toggle buttons: on now. */
  on?: boolean;
}

/** Modes where the rat stands and can squeak (the player squeaks on the ground and on a balance line). */
const SQUEAK_MODES = new Set(['ground', 'balance']);

/** A verb short enough for a button ("Hide", "Pick up"), else its first word ("Talk to Ginko" is "Talk"). */
export function shortVerb(verb: string, max = 9): string {
  const v = verb.trim();
  if (v.length <= max) return v;
  const first = v.split(/\s+/)[0] ?? v;
  return first.length <= max + 2 ? first : `${first.slice(0, max)}`;
}

export function contextButtons(hud: HudTouchContext, p: TouchPlayerFacts | null): TouchButtonSpec[] {
  const out: TouchButtonSpec[] = [];
  const mode = p?.mode ?? 'ground';
  const prompt = hud.prompt;
  const jumpWord = prompt?.action === 'jump' ? shortVerb(prompt.verb) : mode === 'climb' ? 'Leap off' : 'Jump';
  out.push({ action: 'jump', slot: 'jump', label: jumpWord, kind: 'hold' });

  // The one context button: whatever the prompt pill names (interact, chew, the gadget's hook, a takedown's bite).
  if (prompt && prompt.action !== 'jump') {
    const label = prompt.action === 'gnaw' ? 'Chew' : prompt.action === 'attack' ? shortVerb(prompt.verb) : shortVerb(prompt.verb);
    out.push({ action: prompt.action, slot: 'context', label, kind: 'hold' });
  } else if (p?.chewing) {
    out.push({ action: 'gnaw', slot: 'context', label: 'Chew', kind: 'hold' });
  } else if (p?.hidden || mode === 'hide') {
    // Tucked in a hide spot: the pill is off the hidden rat; interact (or any move) comes out.
    out.push({ action: 'interact', slot: 'context', label: 'Leave', kind: 'hold' });
  } else if (p?.hold) {
    out.push({ action: 'interact', slot: 'context', label: 'Turn', kind: 'hold' });
  }

  out.push({ action: 'sneak', slot: 'sneak', label: 'Sneak', kind: 'toggle', on: p?.sneaking === true });

  if (p && SQUEAK_MODES.has(mode) && !p.carrying && !p.hidden && (p.squeakCooldown ?? 0) <= 0) {
    out.push({ action: 'squeak', slot: 'squeak', label: 'Squeak', kind: 'hold' });
  }
  if (p && mode === 'ground' && !p.hidden && !hud.fight) out.push({ action: 'rear', slot: 'rear', label: 'Rear up', kind: 'hold' });

  // The Thread-Line's chip shows only where it can be used (P7-174); on a line its button lets go or reels.
  const line = mode === 'swing' || mode === 'zip';
  if (hud.gadget === 'thread_line' && prompt?.action !== 'gadget' && (line || hud.prompt === null)) {
    out.push({ action: 'gadget', slot: 'gadget', label: 'Line', kind: 'hold' });
  }
  if (hud.throwLeft !== null && hud.throwLeft > 0 && mode === 'ground') out.push({ action: 'throw', slot: 'throw', label: 'Throw', kind: 'hold' });

  if (hud.fight) {
    if (prompt?.action !== 'attack') out.push({ action: 'attack', slot: 'attack', label: 'Bite', kind: 'hold' });
    out.push({ action: 'dodge', slot: 'dodge', label: 'Dodge', kind: 'hold' });
    if (hud.fight.shield) out.push({ action: 'block', slot: 'block', label: 'Block', kind: 'hold' });
  }
  if (hud.ally) {
    out.push({ action: 'ally_hold', slot: 'ally_hold', label: hud.ally.holdWord, kind: 'hold' });
    out.push({ action: 'ally_distract', slot: 'ally_distract', label: 'Distract', kind: 'hold' });
  }
  return out;
}
