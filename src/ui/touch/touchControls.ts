import type { ButtonActionId, TouchDevice } from '../../core/input';
import { el } from '../menu/dom';
import { touchIconSvg } from '../glyphs/draw';
import type { TouchIcon } from '../glyphs/spec';
import { contextButtons, type HudTouchContext, type TouchButtonSpec, type TouchPlayerFacts, type TouchSlot } from './contextButtons';
import { MOVE } from '../../actors/player/moveTuning';
import { stickBegin, stickMove, stickOutput, stickTravel, touchGait, type StickState } from './touchStick';

/**
 * P7-007: the on screen touch controls. A floating move stick on the left half, a camera drag on the right half, the
 * context buttons (contextButtons.ts) in a cluster at the bottom right, and a pause button at the top right. Everything
 * feeds the TouchDevice, so gameplay sees only actions. The overlay shows while touch is the device in use and play (or a
 * cutscene: then only Skip) is on screen; a key or a pad press hides it (the InputManager switches the prompt device).
 *
 * Sizes: the button unit `--u` is clamp(52px, 7.4vmin, 70px), so the smallest button (0.9 u = 47 px) stays over the 44 px
 * hit target on a phone and the cluster grows a little on a tablet. Every edge keeps the safe area insets.
 */

/** P7-359: the cutscene skip's hit area stays this far (px) below the screen's top edge. */
export const SKIP_TOP_MARGIN = 10;

export interface TouchFrame {
  /** Touch is the device in use and nothing (a menu, the rotate card) covers play. */
  show: boolean;
  /** play: every control; cutscene: only the Skip button (a hold of confirm). */
  mode: 'play' | 'cutscene';
  hud: HudTouchContext;
  player: TouchPlayerFacts | null;
}

export interface TouchControls {
  readonly element: HTMLElement;
  readonly visible: boolean;
  update(f: TouchFrame): void;
  describe(): Record<string, unknown>;
  dispose(): void;
}

export interface TouchControlsOptions {
  device: TouchDevice;
  /** The Toggle sneak setting: a tap on Sneak then sends one press (the game toggles) instead of holding it. */
  toggleSneak(): boolean;
}

/** Centre of each slot from the bottom right corner, and its diameter, in button units (see the file comment). */
const SLOTS: Record<TouchSlot, [number, number, number]> = {
  jump: [1.3, 1.3, 1.45],
  context: [2.8, 2.35, 1.2],
  sneak: [3.05, 0.8, 1.0],
  squeak: [1.05, 3.0, 1.0],
  rear: [4.3, 0.8, 1.0],
  gadget: [2.35, 3.8, 1.0],
  throw: [1.05, 4.25, 1.0],
  attack: [4.1, 2.1, 1.1],
  dodge: [3.65, 3.5, 1.0],
  block: [4.95, 3.35, 1.0],
  ally_hold: [5.55, 0.8, 1.0],
  ally_distract: [5.4, 2.05, 1.0],
};

const ICON: Record<string, TouchIcon> = {
  jump: 'jump', interact: 'interact', gnaw: 'gnaw', gadget: 'gadget', attack: 'attack', sneak: 'sneak', squeak: 'squeak',
  rear: 'rear', throw: 'throw', dodge: 'dodge', block: 'block', ally_hold: 'ally_hold', ally_distract: 'ally_distract',
};

/** The button unit in px for a window (the CSS `--u`). */
/**
 * P7-295: how far from the right edge (before the safe area) the subtitle box must end so it clears every button in the bottom
 * band (a button whose lower edge sits under 2.2 units, the top of a three line subtitle), with a 0.45 unit gap. The cluster is
 * 0.3 units in from the edge. Never less than the old fixed 5.3 units, so the box does not jump about between spots.
 */
export const SUB_BAND_U = 2.2;
export const SUB_GAP_U = 0.45;
export function subtitleClearRight(slots: readonly TouchSlot[], unit: number): number {
  let left = 0;
  for (const slot of slots) {
    const [x, y, d] = SLOTS[slot];
    if (0.3 + y - d / 2 >= SUB_BAND_U) continue;
    left = Math.max(left, 0.3 + x + d / 2);
  }
  return Math.max(5.3, left + SUB_GAP_U) * unit;
}

export function touchUnit(w: number, h: number): number {
  return Math.max(52, Math.min(70, 0.074 * Math.min(w, h)));
}

/** The stick base's diameter in button units (the CSS `.touch-stick` size): its centre sits on the first touch. */
export const STICK_BASE_U = 2.03;

/**
 * P7-336: what a touch on the play area becomes: the left half drives the stick (one at a time; a second thumb there is
 * ignored), the right half drags the look. Also used for a finger the overlay never saw go down (it went down on a chapter
 * card, a menu or a cutscene, or before the overlay showed): it takes its role on its first move from where it is then.
 */
export function touchRole(x: number, width: number, stickHeld: boolean): 'stick' | 'look' | null {
  if (x < width / 2) return stickHeld ? null : 'stick';
  return 'look';
}

type Grab = { role: 'stick'; s: StickState } | { role: 'look'; x: number; y: number } | { role: 'button'; action: ButtonActionId; node: HTMLElement };

export function createTouchControls(parent: HTMLElement, opts: TouchControlsOptions): TouchControls {
  const dev = opts.device;
  const root = el('div', 'touch-controls');
  root.hidden = true;
  const left = el('div', 'touch-zone touch-zone-left');
  const right = el('div', 'touch-zone touch-zone-right');
  const stickBase = el('div', 'touch-stick');
  const knob = el('div', 'touch-stick-knob');
  stickBase.append(knob);
  const cluster = el('div', 'touch-cluster');
  const pause = el('button', 'touch-btn touch-pause');
  pause.type = 'button';
  pause.setAttribute('aria-label', 'Pause');
  pause.dataset['action'] = 'pause';
  pause.append(touchIconSvg('pause', 30));
  const skip = el('button', 'touch-btn touch-skip');
  skip.type = 'button';
  skip.dataset['action'] = 'ui_confirm';
  skip.setAttribute('aria-label', 'Hold to skip');
  // The cutscene draws its own "Hold [glyph] to skip" prompt with the fill ring; this button is a clear hit area laid over
  // it (padded to 48 px or more), so the words and the ring the player sees are what the finger holds.
  root.append(left, right, stickBase, cluster, pause, skip);
  parent.append(root);

  let shown = false;
  let mode: TouchFrame['mode'] = 'play';
  let specs: TouchButtonSpec[] = [];
  let specKey = '';
  let unit = touchUnit(window.innerWidth, window.innerHeight);
  const grabs = new Map<number, Grab>();
  let sneakHeld = false;
  let stickOut = { x: 0, y: 0, sprint: false, depth: 0, creep: false };
  /** P7-336: the stick's low band holds Sneak (`touchGait`). */
  let stickCreep = false;
  /** The last frame's player and fight facts (the stick's gait reads them). */
  const facts: { player: TouchPlayerFacts | null; fight: boolean } = { player: null, fight: false };

  // P7-336: the knob travel is a thumb's 50 to 60 px (`stickTravel`), not a share of the screen.
  const radius = (): number => stickTravel(unit);
  const fingers = new Set<number>();
  /** Where each finger on the glass went down (client px). */
  const downAt = new Map<number, [number, number]>();
  /** Fingers that went down on a touch button: they never turn into a stick or look drag (a wiggle on Sneak is not a look). */
  const onButton = new Set<number>();

  const isTouch = (e: PointerEvent): boolean => e.pointerType === 'touch' || e.pointerType === 'pen';
  // Any touch on the page marks touch as the device in use (a tap on the title menu too), and counts the fingers so the
  // browser's compatibility mouse events after a tap are not taken for a real mouse.
  const onAnyDown = (e: PointerEvent): void => {
    if (!isTouch(e)) return;
    // P7-336: a finger id the browser reuses while an old grab under it never heard its lift: that grab goes first.
    if (grabs.has(e.pointerId)) release(e.pointerId);
    fingers.add(e.pointerId);
    downAt.set(e.pointerId, [e.clientX, e.clientY]);
    dev.setFingers(fingers.size);
    dev.noteTouch();
  };
  // P7-336: moves and lifts are heard on the window, whatever element the finger went down on or is over now (no pointer
  // capture: a capture moved off the zone fired lostpointercapture on some browsers and dropped the stick mid drag, and a
  // lift that landed on another layer left a stale stick that ate every later thumb on the left half).
  const onAnyUp = (e: PointerEvent): void => {
    if (!isTouch(e)) return;
    fingers.delete(e.pointerId);
    downAt.delete(e.pointerId);
    onButton.delete(e.pointerId);
    dev.setFingers(fingers.size);
    if (grabs.has(e.pointerId)) release(e.pointerId);
  };
  window.addEventListener('pointerdown', onAnyDown, true);
  window.addEventListener('pointerup', onAnyUp, true);
  window.addEventListener('pointercancel', onAnyUp, true);

  const drawStick = (s: StickState | null): void => {
    const r = radius();
    if (!s) {
      stickBase.classList.remove('active');
      stickBase.style.removeProperty('transform');
      knob.style.transform = 'translate(-50%, -50%)';
      return;
    }
    const o = stickOutput(s, r);
    // The base's own half size (its CSS box), not the deflection radius, so its centre is exactly on the first touch.
    const half = (STICK_BASE_U * unit) / 2;
    stickBase.classList.add('active');
    stickBase.classList.toggle('sprint', o.sprint);
    stickBase.style.transform = `translate(${(s.ox - half).toFixed(1)}px, ${(s.oy - half).toFixed(1)}px)`;
    knob.style.transform = `translate(calc(-50% + ${o.kx.toFixed(1)}px), calc(-50% + ${o.ky.toFixed(1)}px))`;
  };

  const applyStick = (s: StickState | null): void => {
    const o = s ? stickOutput(s, radius()) : { x: 0, y: 0, sprint: false };
    // P7-336: the push's depth maps onto the keyboard gaits (`touchGait`): a small push sneaks, a deeper one walks, a thumb
    // past the rim runs. The low band holds Sneak only on open ground with the hold sneak setting and no fight.
    const depth = Math.hypot(o.x, o.y);
    const toggle = opts.toggleSneak();
    const g = o.sprint
      ? { mag: 1, creep: false }
      : touchGait(depth, {
          sneakFrac: MOVE.speed.sneak / MOVE.speed.walk,
          canCreep: !toggle && (facts.player?.mode ?? 'ground') === 'ground' && !facts.fight,
          sneakOn: toggle ? facts.player?.sneaking === true : sneakHeld,
        });
    const k = depth > 0 ? g.mag / depth : 0;
    stickOut = { x: o.x * k, y: o.y * k, sprint: o.sprint, depth, creep: g.creep };
    dev.setStick(stickOut.x, stickOut.y);
    dev.setButton('sprint', o.sprint);
    if (g.creep !== stickCreep) {
      stickCreep = g.creep;
      dev.setButton('sneak', sneakHeld || stickCreep);
    }
    drawStick(s);
  };

  const press = (action: ButtonActionId, node: HTMLElement, pointerId: number, spec?: TouchButtonSpec): void => {
    if (spec?.kind === 'toggle') {
      if (opts.toggleSneak()) {
        // The game toggles on each press: one press, let go before the next poll (the device latch keeps it).
        dev.setButton(action, true);
        dev.setButton(action, false);
      } else {
        sneakHeld = !sneakHeld;
        dev.setButton(action, sneakHeld || stickCreep);
      }
      node.classList.add('pressed');
      setTimeout(() => node.classList.remove('pressed'), 120);
      return;
    }
    grabs.set(pointerId, { role: 'button', action, node });
    node.classList.add('pressed');
    dev.setButton(action, true);
  };

  const release = (pointerId: number): void => {
    const g = grabs.get(pointerId);
    if (!g) return;
    grabs.delete(pointerId);
    if (g.role === 'stick') applyStick(null);
    else if (g.role === 'button') {
      g.node.classList.remove('pressed');
      // Another finger may still hold the same action.
      if (![...grabs.values()].some((o) => o.role === 'button' && o.action === g.action)) dev.setButton(g.action, false);
    }
  };

  const stickHeld = (): boolean => {
    for (const [id, g] of grabs) {
      if (g.role !== 'stick') continue;
      // A stick whose finger is no longer on the glass is stale: it lets go so this thumb can take it.
      if (fingers.has(id)) return true;
      release(id);
    }
    return false;
  };
  /** A play area touch at (x, y) takes the stick or the look (`touchRole`). */
  const begin = (id: number, x: number, y: number): void => {
    const role = touchRole(x, window.innerWidth, stickHeld());
    if (role === 'stick') {
      const s = stickBegin(x, y);
      grabs.set(id, { role: 'stick', s });
      applyStick(s);
    } else if (role === 'look') grabs.set(id, { role: 'look', x, y });
  };

  const onDown = (e: PointerEvent): void => {
    if (!isTouch(e) || !shown) return;
    e.preventDefault();
    const target = e.target as HTMLElement;
    const btn = target.closest<HTMLElement>('.touch-btn');
    if (btn) {
      onButton.add(e.pointerId);
      const action = btn.dataset['action'] as ButtonActionId | undefined;
      if (!action) return;
      press(action, btn, e.pointerId, specs.find((s) => s.action === action));
      return;
    }
    if (mode !== 'play') return;
    if (target === left || target === right || target === root) begin(e.pointerId, e.clientX, e.clientY);
  };
  const onMove = (e: PointerEvent): void => {
    if (!isTouch(e)) return;
    const g = grabs.get(e.pointerId);
    if (!g) {
      // P7-336: a finger that went down where the overlay could not hear it (a chapter card, a caption tap, a menu, a cutscene,
      // the rotate card) and is still on the glass takes the stick or the look on its first move in play, from where it is.
      // The stick's base goes where that finger landed (the base follows a thumb that went far), the look starts here.
      if (!shown || mode !== 'play' || !fingers.has(e.pointerId) || onButton.has(e.pointerId)) return;
      const at = downAt.get(e.pointerId);
      if (at && touchRole(e.clientX, window.innerWidth, stickHeld()) === 'stick' && at[0] < window.innerWidth / 2) {
        begin(e.pointerId, at[0], at[1]);
        const a = grabs.get(e.pointerId);
        if (a?.role === 'stick') {
          a.s = stickMove(a.s, e.clientX, e.clientY, radius());
          applyStick(a.s);
        }
      } else begin(e.pointerId, e.clientX, e.clientY);
      return;
    }
    if (e.cancelable) e.preventDefault();
    if (g.role === 'stick') {
      g.s = stickMove(g.s, e.clientX, e.clientY, radius());
      applyStick(g.s);
    } else if (g.role === 'look') {
      dev.addLook(e.clientX - g.x, e.clientY - g.y);
      g.x = e.clientX;
      g.y = e.clientY;
    }
  };
  root.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove, true);
  // No long press menu, no text selection, no double tap zoom over the controls.
  const stop = (e: Event): void => e.preventDefault();
  root.addEventListener('contextmenu', stop);
  // P7-336: the page going to the background or losing focus mid drag: no lift will come, so every finger lets go.
  const onAway = (): void => {
    if (document.visibilityState === 'visible' && document.hasFocus()) return;
    fingers.clear();
    dev.setFingers(0);
    releaseAll();
  };
  window.addEventListener('blur', onAway);
  document.addEventListener('visibilitychange', onAway);

  const releaseAll = (): void => {
    for (const id of [...grabs.keys()]) release(id);
    if (sneakHeld) {
      sneakHeld = false;
      dev.setButton('sneak', false);
    }
    dev.releaseAll();
    applyStick(null);
  };

  const buildButtons = (): void => {
    cluster.replaceChildren(
      ...specs.map((s) => {
        const [, , d] = SLOTS[s.slot];
        const b = el('button', `touch-btn touch-btn-${s.slot}`);
        b.type = 'button';
        b.dataset['action'] = s.action;
        b.dataset['slot'] = s.slot;
        b.setAttribute('aria-label', s.label);
        b.style.setProperty('--d', String(d));
        b.append(touchIconSvg(ICON[s.action] ?? 'interact', Math.round(unit * d * 0.46)), el('span', 'touch-btn-label', s.label));
        return b;
      }),
    );
  };

  const placeButtons = (): void => {
    for (const b of cluster.children) {
      const slot = (b as HTMLElement).dataset['slot'] as TouchSlot | undefined;
      if (!slot) continue;
      const [x, y, d] = SLOTS[slot];
      const h = b as HTMLElement;
      h.style.right = `${((x - d / 2) * unit).toFixed(1)}px`;
      h.style.bottom = `${((y - d / 2) * unit).toFixed(1)}px`;
      h.style.width = h.style.height = `${(d * unit).toFixed(1)}px`;
    }
  };

  const setShown = (on: boolean): void => {
    if (on === shown) return;
    shown = on;
    root.hidden = !on;
    if (!on) {
      releaseAll();
      document.body.classList.remove('touch-mode');
    }
  };

  return {
    element: root,
    get visible() {
      return shown;
    },
    update(f) {
      setShown(f.show);
      if (!shown) return;
      facts.player = f.player;
      facts.fight = !!f.hud.fight;
      const u = touchUnit(window.innerWidth, window.innerHeight);
      const unitChanged = Math.abs(u - unit) > 0.5;
      unit = u;
      root.style.setProperty('--u', `${u.toFixed(1)}px`);
      document.body.style.setProperty('--touch-u', `${u.toFixed(1)}px`);
      if (f.mode !== mode) {
        mode = f.mode;
        root.dataset['mode'] = mode;
        releaseAll();
      }
      root.dataset['mode'] = mode;
      if (mode === 'cutscene') {
        const c = document.querySelector('.cut-skip')?.getBoundingClientRect();
        if (c && c.width > 0) {
          const pad = Math.max(8, (48 - c.height) / 2);
          // P7-359: the hit area keeps SKIP_TOP_MARGIN px off the screen's top edge (a phone's prompt sits 10 px down, so
          // the padded box rose to y -1); it grows down instead, still 48 px or more tall.
          const top = Math.max(SKIP_TOP_MARGIN, c.top - pad);
          const bottom = Math.max(c.bottom + pad, top + 48);
          skip.style.left = `${(c.left - pad).toFixed(1)}px`;
          skip.style.top = `${top.toFixed(1)}px`;
          skip.style.width = `${(c.width + pad * 2).toFixed(1)}px`;
          skip.style.height = `${(bottom - top).toFixed(1)}px`;
        }
      }
      // The HUD moves aside (status chips under the pause button, subtitles left of the cluster) only while the play
      // controls show; a cutscene keeps its own layout.
      document.body.classList.toggle('touch-mode', mode === 'play');
      const next = mode === 'play' ? contextButtons(f.hud, f.player) : [];
      const key = next.map((s) => `${s.action}:${s.slot}:${s.label}:${s.on ? 1 : 0}`).join('|');
      if (key !== specKey) {
        const held = new Set([...grabs.values()].flatMap((g) => (g.role === 'button' ? [g.action] : [])));
        specs = next;
        specKey = key;
        buildButtons();
        // A held button that is still there stays pressed; one that went away lets go.
        for (const [id, g] of [...grabs]) {
          if (g.role !== 'button' || g.action === 'pause' || g.action === 'ui_confirm') continue;
          const node = cluster.querySelector<HTMLElement>(`[data-action="${g.action}"]`);
          if (node && held.has(g.action)) {
            g.node = node;
            node.classList.add('pressed');
          } else release(id);
        }
        placeButtons();
        document.body.style.setProperty('--touch-sub-right', `${subtitleClearRight(specs.map((x) => x.slot), unit).toFixed(1)}px`);
        for (const s of specs) if (s.kind === 'toggle') cluster.querySelector(`[data-action="${s.action}"]`)?.classList.toggle('on', s.on === true);
      } else if (unitChanged) {
        placeButtons();
        document.body.style.setProperty('--touch-sub-right', `${subtitleClearRight(specs.map((x) => x.slot), unit).toFixed(1)}px`);
      }
    },
    describe() {
      const r = (n: Element): number[] => {
        const b = n.getBoundingClientRect();
        return [b.left, b.top, b.right, b.bottom].map((v) => Math.round(v));
      };
      return {
        visible: shown,
        mode,
        unit: Math.round(unit * 10) / 10,
        buttons: shown ? specs.map((s) => {
          const n = cluster.querySelector(`[data-action="${s.action}"]`);
          return { action: s.action, slot: s.slot, label: s.label, on: s.on ?? null, rect: n ? r(n) : null };
        }) : [],
        pause: shown && mode === 'play' ? r(pause) : null,
        skip: shown && mode === 'cutscene' ? r(skip) : null,
        stick: { down: [...grabs.values()].some((g) => g.role === 'stick'), x: Math.round(stickOut.x * 100) / 100, y: Math.round(stickOut.y * 100) / 100, sprint: stickOut.sprint, depth: Math.round(stickOut.depth * 100) / 100, creep: stickOut.creep, r: Math.round(radius() * 10) / 10 },
        look: [...grabs.values()].some((g) => g.role === 'look'),
        fingers: fingers.size,
      };
    },
    dispose() {
      releaseAll();
      window.removeEventListener('pointerdown', onAnyDown, true);
      window.removeEventListener('pointerup', onAnyUp, true);
      window.removeEventListener('pointercancel', onAnyUp, true);
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('blur', onAway);
      document.removeEventListener('visibilitychange', onAway);
      root.remove();
    },
  };
}
