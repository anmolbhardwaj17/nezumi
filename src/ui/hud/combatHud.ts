import type * as THREE from 'three';
import { el } from '../menu/dom';
import { renderPromptText } from '../glyphs/draw';
import type { GlyphSource } from '../glyphs/context';
import { promptTextLabel } from '../glyphs/promptText';
import { projectToScreen, ratOverlaps, type HudItemRect, type Rect } from './layout';
import { FIGHT_ROWS, SHIELD_ROWS, type FightHud, type FightRowId, type FightRowTexts } from './fightState';

/**
 * P4-067 the HUD's fight layer (Anmol 2026-10-27: "no controls were shown, I did not know how to attack"):
 *
 * - The control strip, bottom right (the hide peek's HUD table keeps that corner free, and the strip is off in a hide):
 *   the fight's three verbs with the device's real glyphs ("{dodge} Dodge when he flashes red", "{attack} Bite: tap three
 *   times to combo", "Hold {attack} Lunge: costs stamina"), up while a fight is on or a rival hunting Haru stands near. A
 *   lesson row (M17's Ginko, bus `combat:lesson`) lights up; the counter window after a perfect dodge says "Counter now";
 *   without the stamina for a lunge its row dims and says so.
 * - Health pips over each rival fighting Haru (solid for health left, hollow for lost, so never colour alone), a "Stunned"
 *   tag in the finisher window and a red warning mark through a telegraph. Kept off the rat's screen box.
 * - A short pop over the rat: "Perfect dodge" and "Finisher".
 * - P5-012: with the bottle-cap shield in the gadget slot a Block row ("Hold {block} Block"), lit while the guard is up; pops
 *   "Perfect block" and "Guard down" (the stamina ran out).
 */
export interface CombatHudFrame {
  camera: THREE.Camera;
  w: number;
  h: number;
  ratRect: Rect | null;
  /** P5-029: the boss's screen box (Gonzo): the strip fades away off him and no rival's pips are drawn over him. */
  bossRect?: Rect | null;
  /** P5-098: HUD panels a rival's pips never cover (the status chips, the boss bar): the pips drop under the panel. */
  panels?: readonly Rect[];
  /** The rat is tucked into a hide spot: the strip is off (the hide peek's view uses that corner of the frame). */
  hidden: boolean;
  /** The lesson row lit now (M17), or null. */
  lesson: FightRowId | null;
  /** The pops' clock now, in ms (P5-038: sim ms when the HUD has a sim clock, else wall ms). */
  now: number;
}

export interface CombatHud {
  readonly root: HTMLElement;
  update(f: FightHud | null, fr: CombatHudFrame): void;
  /** A short pop over the rat ("Perfect dodge", "Finisher") for `ms` ms of the pops' clock (`CombatHudFrame.now`). */
  pop(text: string, ms: number, now: number): void;
  hide(): void;
  rects(): HudItemRect[];
  describe(): Record<string, unknown>;
  destroy(): void;
}

/** Pips over a rival's head: the point (m over its feet) they sit over, and the box (px) the rat must stay clear of. */
/** P4-082: 0.115 (was 0.16: the pips floated a head's height over the ears). */
const HEAD_LIFT = 0.115;
const RAT_GAP = 8;

export function createCombatHud(parent: HTMLElement, glyphs: GlyphSource): CombatHud {
  const root = el('div', 'hud-fight-layer');
  const strip = el('div', 'hud-fight');
  strip.hidden = true;
  const kicker = el('div', 'hud-fight-kicker', 'Fight');
  strip.append(kicker);
  const rows = FIGHT_ROWS.map((r) => {
    const row = el('div', 'hud-fight-row');
    row.dataset['row'] = r.id;
    const key = el('div', 'hud-fight-key');
    const sub = el('div', 'hud-fight-sub', r.sub);
    row.append(key, sub);
    strip.append(row);
    return { id: r.id, text: r.text, sub: r.sub, row, key, subEl: sub, label: '' };
  });
  const foesLayer = el('div', 'hud-foes');
  const popEl = el('div', 'hud-fight-pop');
  popEl.hidden = true;
  root.append(foesLayer, strip, popEl);
  parent.append(root);

  let keyDrawn = '';
  let stripAway = false;
  let stripLifted = false;
  let popUntil = 0;
  let popText = '';
  const foeEls = new Map<string, { box: HTMLElement; pips: HTMLElement; tag: HTMLElement; n: number }>();
  let shown: Array<{ id: string; x: number; y: number; health: number; max: number; stunned: boolean; windup: string | null; locked: boolean; lifted: boolean; blocked: boolean }> = [];
  let last: FightHud | null = null;
  let lessonShown: FightRowId | null = null;

  /** P5-095: the guard row's text now (a boss hint replaces it). */
  let hintText: string | null = null;
  /** P6-060: a fight's own row texts now. */
  let rowTexts: FightRowTexts | null = null;

  function drawKeys(): void {
    const key = `${glyphs.promptKey}|${hintText ?? ''}|${rowTexts ? JSON.stringify(rowTexts) : ''}`;
    if (keyDrawn === key) return;
    keyDrawn = key;
    const b = glyphs.getBindings();
    for (const r of rows) {
      const text = rowTexts?.[r.id]?.text ?? (r.id === 'guard' && hintText ? hintText : r.text);
      renderPromptText(r.key, text, b, glyphs.promptDevice, glyphs.padFamily, 26);
      r.label = promptTextLabel(text, b, glyphs.promptDevice, glyphs.padFamily);
    }
  }

  function foeEl(id: string, max: number): { box: HTMLElement; pips: HTMLElement; tag: HTMLElement; n: number } {
    let e = foeEls.get(id);
    if (!e || e.n !== max) {
      e?.box.remove();
      const box = el('div', 'hud-foe');
      const tag = el('div', 'hud-foe-tag');
      const pips = el('div', 'hud-foe-pips');
      for (let i = 0; i < max; i++) pips.append(el('i', 'hud-foe-pip'));
      box.append(tag, pips);
      foesLayer.append(box);
      e = { box, pips, tag, n: max };
      foeEls.set(id, e);
    }
    return e;
  }

  const boxOf = (e: HTMLElement): Rect => {
    const r = e.getBoundingClientRect();
    return { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom };
  };

  function update(f: FightHud | null, fr: CombatHudFrame): void {
    last = f;
    lessonShown = fr.lesson;
    // ---- The control strip.
    const stripOn = !fr.hidden && ((f?.on ?? false) || fr.lesson !== null);
    strip.hidden = !stripOn;
    if (stripOn) {
      hintText = f?.hint?.text ?? null;
      rowTexts = f?.rows ?? null;
      drawKeys();
      const counter = f?.counter ?? false;
      strip.classList.toggle('counter', counter);
      kicker.textContent = counter ? 'Counter now' : fr.lesson ? 'Lesson' : 'Fight';
      for (const r of rows) {
        // P5-012: the Block row only with the shield in the gadget slot; lit while the guard is up.
        const own = rowTexts?.[r.id];
        r.row.hidden = own === null || (SHIELD_ROWS.includes(r.id) && f?.shield !== true);
        r.row.classList.toggle('lit', fr.lesson === r.id || (counter && r.id === 'lunge') || (r.id === 'block' && f?.guard === true));
        const tired = r.id === 'lunge' && f !== null && !f.lungeReady && !counter;
        r.row.classList.toggle('tired', tired);
        r.subEl.textContent = own ? own.sub : tired ? 'too tired: get your breath back' : r.id === 'bite' && (f?.chain ?? 0) >= 2 ? 'next one finishes' : r.id === 'guard' && f?.hint ? f.hint.sub : r.sub;
        r.row.classList.toggle('boss-hint', r.id === 'guard' && !!f?.hint);
      }
      // Never on a subtitle: with a line up whose box reaches the strip's corner, the strip sits above the box.
      strip.style.bottom = '';
      const sub = document.querySelector('.subtitle-box') as HTMLElement | null;
      // P7-342: in touch mode the strip sits at the top (the subtitle at the bottom): never lifted, which sent it down over the
      // button cluster on a phone.
      const topStrip = document.body.classList.contains('touch-mode');
      if (!topStrip && sub && !sub.hidden && sub.offsetParent !== null) {
        const q = sub.getBoundingClientRect();
        const r = boxOf(strip);
        if (q.width > 0 && r.x0 < q.right + 8 && r.x1 > q.left - 8 && r.y1 > q.top - 8) strip.style.bottom = `${Math.round(fr.h - q.top + 10)}px`;
      }
      stripLifted = strip.style.bottom !== '';
      // Never on the rat: a rat down in the corner sends the strip away (faded out) until it moves.
      // P5-029: nor on the boss (Gonzo under the strip sends it away too).
      stripAway = [fr.ratRect, fr.bossRect ?? null].some((q) => q !== null && ratOverlaps(q, [{ name: 'fight', rect: boxOf(strip) }]).length > 0);
      strip.classList.toggle('away', stripAway);
    } else stripAway = false;
    // ---- Pips over the rivals.
    const seen = new Set<string>();
    shown = [];
    for (const foe of f?.foes ?? []) {
      const p = projectToScreen(fr.camera, [foe.pos[0], foe.pos[1] + HEAD_LIFT, foe.pos[2]], fr.w, fr.h);
      if (!p.onScreen) continue;
      seen.add(foe.id);
      const e = foeEl(foe.id, foe.max);
      Array.from(e.pips.children).forEach((pip, i) => pip.classList.toggle('on', i < foe.health));
      e.box.classList.toggle('stunned', foe.stunned);
      e.box.classList.toggle('windup', foe.windup !== null);
      e.box.classList.toggle('locked', foe.locked);
      e.tag.textContent = foe.stunned ? 'Stunned' : foe.windup ? '!' : foe.blocked ? 'Blocked' : '';
      e.box.classList.toggle('blocked', !foe.stunned && !foe.windup && foe.blocked === true);
      e.tag.hidden = e.tag.textContent === '';
      e.box.setAttribute('aria-label', `Rival health ${foe.health} of ${foe.max}${foe.stunned ? ', stunned' : ''}`);
      let x = p.x;
      let y = p.y;
      e.box.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      let lifted = false;
      if (fr.ratRect && ratOverlaps(fr.ratRect, [{ name: 'foe', rect: boxOf(e.box) }]).length > 0) {
        // Over the rat (a rival right in front of him): lifted above the rat's box.
        y = fr.ratRect.y0 - RAT_GAP;
        lifted = true;
        e.box.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      }
      // P5-029: on the boss (a grunt in front of Gonzo): lifted above his box, as over the rat (its warning stays readable).
      if (fr.bossRect && ratOverlaps(fr.bossRect, [{ name: 'foe', rect: boxOf(e.box) }]).length > 0) {
        y = Math.min(y, fr.bossRect.y0 - RAT_GAP);
        lifted = true;
        e.box.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      }
      // P5-098: never on a HUD panel's text (a grunt high in the frame put its pips over the gadget chip): just under it.
      for (const q of fr.panels ?? []) {
        const b = boxOf(e.box);
        if (b.x1 <= b.x0 || !(b.x0 < q.x1 && b.x1 > q.x0 && b.y0 < q.y1 && b.y1 > q.y0)) continue;
        y = q.y1 + (b.y1 - b.y0) + 4;
        lifted = true;
        e.box.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      }
      x = Math.round(x);
      y = Math.round(y);
      shown.push({ id: foe.id, x, y, health: foe.health, max: foe.max, stunned: foe.stunned, windup: foe.windup, locked: foe.locked, lifted, blocked: foe.blocked === true });
    }
    for (const [id, e] of foeEls) {
      if (seen.has(id)) continue;
      e.box.remove();
      foeEls.delete(id);
    }
    // ---- The pop over the rat.
    const popOn = fr.now < popUntil && fr.ratRect !== null;
    popEl.hidden = !popOn;
    if (popOn && fr.ratRect) {
      const x = (fr.ratRect.x0 + fr.ratRect.x1) / 2;
      let y = Math.max(40, fr.ratRect.y0 - RAT_GAP - 36);
      popEl.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      // P4-082: never on a rival's pips (a rival right in front has its pips lifted over the rat, where the pop goes): above them.
      for (let i = 0; i < 3; i++) {
        const pr = boxOf(popEl);
        // P5-029: nor on the boss (Gonzo right behind the rat): above him too.
        const over = [...[...foeEls.values()].map((e) => boxOf(e.box)), ...(fr.bossRect ? [fr.bossRect] : [])].filter((b) => b.x1 > b.x0 && pr.x0 < b.x1 + 4 && pr.x1 > b.x0 - 4 && pr.y0 < b.y1 + 4 && pr.y1 > b.y0 - 4);
        if (over.length === 0) break;
        y = Math.max(24, Math.min(...over.map((b) => b.y0)) - 6);
        popEl.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      }
    }
  }

  return {
    root,
    update,
    pop(text, ms, now) {
      popText = text;
      popEl.textContent = text;
      popUntil = now + ms;
      popEl.style.animation = 'none';
      void popEl.offsetWidth;
      popEl.style.animation = '';
    },
    hide() {
      strip.hidden = true;
      popEl.hidden = true;
      for (const e of foeEls.values()) e.box.remove();
      foeEls.clear();
      shown = [];
      last = null;
    },
    rects() {
      const out: HudItemRect[] = [];
      if (!strip.hidden && !stripAway) out.push({ name: 'fight', rect: boxOf(strip) });
      for (const [id, e] of foeEls) out.push({ name: `foe:${id}`, rect: boxOf(e.box) });
      if (!popEl.hidden) out.push({ name: 'fightPop', rect: boxOf(popEl) });
      return out;
    },
    describe() {
      return {
        strip: strip.hidden ? null : { kicker: kicker.textContent, away: stripAway, lifted: stripLifted, rows: rows.filter((r) => !r.row.hidden).map((r) => ({ id: r.id, label: r.label, sub: r.subEl.textContent, lit: r.row.classList.contains('lit'), tired: r.row.classList.contains('tired') })) },
        foes: shown.map((s) => ({ ...s })),
        pop: popEl.hidden ? null : popText,
        lesson: lessonShown,
        on: last?.on ?? false,
        lock: last?.lock?.id ?? null,
        counter: last?.counter ?? false,
      };
    },
    destroy() {
      root.remove();
    },
  };
}
