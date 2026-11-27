import { promptIconId } from './promptIcon';
import { createTailMeter, type TailHud } from './tailMeter';
import { createWatchMeter, type WatchHud } from './watchMeter';
import { createGasRing } from './gasRing';
import type { GasRingHud } from '../../systems/gasCycle';
import type * as THREE from 'three';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { PromptDevice } from '../../core/input';
import { renderPromptText } from '../glyphs/draw';
import type { GlyphSource } from '../glyphs/context';
import { holdVerb, parsePromptText, promptTextLabel } from '../glyphs/promptText';
import { actionGlyph, type Glyph } from '../glyphs/spec';
import type { SettingsStore } from '../../core/settings';
import type { MissionFacts } from '../../missions/runtime/mission';
import type { SaveStore } from '../../meta/save';
import { buffText, dishName } from '../../meta/kitchen';
import { el, iconImg } from '../menu/dom';
import { createEye, type EyeWidget } from './eyeView';
import { eyeAngle, eyeColor, eyeKind, eyeShape, nearbyEyes, ringPoint, spreadAngles, type EyeKind, type EyeSource } from './eyes';
import { carryIconId, carryName } from './carryName';
import { NoticeQueue } from './noticeQueue';
import { arcDash, awaySide, clearLeftOf, MARKER_HOLD_M, markerDistance, besideRat, clampToEdge, pipsBeside, decayNoise, formatClock, GEM_STEPS, gemColor, gemStep, hudScaleFor, saveMarkScale, toastPlace, rectsOverlap, isPhoneHud, markerOpacity, markerRect, pillClear, projectToScreen, pushClear, ratOverlaps, rectAt, slideAlongBorder, type HudItemRect, type RatSide, type Rect } from './layout';
import type { NoiseRingState } from './noiseRing3d';
import type { GoalRingState } from './goalRing3d';
import { createCombatHud } from './combatHud';
import type { HudTouchContext } from '../touch/contextButtons';
import { createLineHud } from './lineHud';
import { createBossBar, type BossHud } from './bossBar';
import { createTailHoldHud, pointsRect, TAIL_KEEP_PAD } from './tailHoldHud';
import type { TailHoldHud } from '../../actors/boss/tailHoldRun';
import { BOSS_POINTER, bossPointerAt } from './bossPointer';
import { GUST_ARROW, gustArrowAt } from './gustArrow';
import type { TyphoonCue } from '../../systems/gusts';
import { ratBoxCorners } from './ratBox';
import type { FightHud, FightRowId } from './fightState';
import { cssUrl, hudChip, promptPill } from './parts';
import { drawChewRing, type ChewRingState } from './gnawRing';
import { createSaveMark, SaveMarkQueue } from './saveMark';
import { glyphEl } from '../glyphs/draw';
import { equippedGadget } from '../../meta/save';
import { unlockName } from '../../meta/rewards';
import { NO_TOAST, toastExpired, toastShows, toastStart, type ToastClock } from './toastClock';

/** What the HUD reads each frame. Everything is injected so the HUD has no idea about regions or missions. */
export interface HudSource {
  bus: EventBus<GameEvents>;
  settings: SettingsStore;
  save: SaveStore;
  /** The playing camera (matrices current), or null when nothing is drawn. */
  camera(): THREE.Camera | null;
  /** The rat, or null in a region without a player (art bench, rat lab). */
  player(): HudPlayer | null;
  facts(): MissionFacts;
  /** Marker target in world space (mission objective), or null. */
  objectiveTarget(): Vec3Tuple | null;
  /** P4-057: the marker's spot and its radius (the ground ring's size), or null; without it the ring uses the target. */
  objectiveGoal?(): GoalRingState | null;
  /**
   * P5-015: more spots marked beside the main one (`MissionRuntime.objectiveMarks`): a choice of entrances, the other open
   * member of an either-order step pair. Each gets its own marker (up to `EXTRA_MARKERS`).
   */
  objectiveMarks?(): Vec3Tuple[];
  /**
   * P7-178: cover spots to tag for a few seconds (`MissionRuntime.coverMarks`: M22's taught crow dive shows where to hide). Each
   * on screen spot gets a small "Cover" tag (up to `COVER_TAGS`); one that would touch another HUD item stays hidden.
   */
  coverMarks?(): Vec3Tuple[];
  /** P4-057: draws the objective's ground ring on the floor at its spot (a depth tested ring in the world), null hides it. */
  goalRing?(s: GoalRingState | null): void;
  /**
   * P2-026: a marker target outside a mission (the den hub points at Ginko), shown without the objective tracker. Only
   * asked while no mission runs and no demo objective is set.
   */
  freeTarget?(): Vec3Tuple | null;
  /** Device, pad family and bindings for the button glyphs (the InputManager). */
  glyphs: GlyphSource;
  /** InputManager.pollSerial: the HUD records the poll a prompt was drawn on (the one frame switch check). */
  inputSerial?(): number;
  imageUrl(id: string): string | null;
  /** P4-010: the player is not Haru (young Tetsu in a flashback): no gadget chip and no throw chip. */
  loadoutLocked?(): boolean;
  /**
   * P5-067: the gadget in the player's slot now (`RegionRuntime.slotGadget`: a mission's lent gadget wins over the save),
   * null for none, undefined with no player (or no source): the chip then reads the save's equipped gadget.
   */
  gadget?(): string | null | undefined;
  /** P4-007: the ready throwable and the throws of it left on this job (of `max`), or null: the throw chip. */
  throwable?(): { id: string; left: number; max: number } | null;
  /** 0 dark to 1 lit: the player's 10 Hz light sample (`RegionRuntime.playerLight`). */
  lightLevel?(): number | null;
  /** P2-065: a cat has the rat in its sight now (cats see in the dark): the gem shows "Cat sees you". */
  catSees?(): boolean;
  /** The AI humans of the region (id, state, meter, position): one detection eye per one within 12 m. */
  ais?(): readonly EyeSource[];
  /**
   * P2-115: the rat's screen box in CSS px for the playing camera, from its skinned body (tail excluded), or null. Every
   * HUD element keeps off it.
   */
  ratBox?(): Rect | null;
  /** P2-115: draws the noise ring on the floor under the rat (a depth tested ring in the world), null hides it. */
  noiseRing?(s: NoiseRingState | null): void;
  /** Whether a knock out shows its own toast at once (free roam); in a mission the caught flow names it (P2-113). */
  knockoutToast?(): boolean;
  /** P4-013: the tail meter while Haru tails someone (`RegionRuntime.tailInfo`), or null. */
  tail?(): TailHud | null;
  /** P5-074: the watch meter while Haru is near a man counting money (M11's bagman: head down or up, and why), or null. */
  watch?(): WatchHud | null;
  /** P6-014: the gas cycle ring while Haru is within 3 m of a gas chamber (its phase, the cycle, the seconds), or null. */
  gas?(): GasRingHud | null;
  /**
   * P2-171: the context hint of the place the rat stands in (a region's `hints`: "{move} Push into the pipe to climb"), or
   * null. It replaces the objective's hint while it applies, and shows on its own (no objective text) outside a mission.
   */
  contextHint?(): string | null;
  /** P6-002: the step's hint rule (`StepHintDirector`). Without it the card shows every step's text and hint. */
  stepHint?: { hintUp(missionId: string | null): boolean; goal(missionId: string | null, text: string, hasHint: boolean): string };
  /** P4-067: the fight layer's state (the strip, the rivals' pips, the soft lock), or null outside a fight. */
  fight?(): FightHud | null;
  /** P4-067: draws the fight's target ring under the locked rat (a depth tested ring in the world), null hides it. */
  targetRing?(s: GoalRingState | null): void;
  /** P5-025: the boss bar's state (Gonzo in his fight: name, segments, ticks), or null outside a boss fight. */
  boss?(): BossHud | null;
  /** P6-030: the tail hold's card, or null. */
  tailHold?(): TailHoldHud | null;
  /** P6-023: the typhoon gust at the rat (the edge arrow with `icon_wind_gust`), or null. */
  gust?(): TyphoonCue | null;
  /** P3-016: the group escort's pups (with you, waiting, lost, of the total), or null when there is none: the pup chip. */
  pups?(): { with: number; waiting: number; lost: number; total: number } | null;
  /** P6-019: the mass escort: the rats in the line of the total, or null when there is none: the escort count chip. */
  prisoners?(): { line: number; lost: number; total: number } | null;
  /** P6-011: the current region is raided: the Raid chip (icon_raid_alert and the word). */
  raid?(): boolean;
  /**
   * P5-023: Ginko the ally (her state word, pips, whether her commands are on, her order), or null when she is not with
   * Haru: the Ginko chip with her portrait and the two command prompts.
   */
  ally?(): { state: string; pips: number; max: number; commands: boolean; order: string } | null;
  /**
   * P4-100: the game's sim clock (s). Game state shown as it changes (a lunge's stamina cost) runs on it, so a slow page or a
   * shot between frames never ends it early. Omitted: the frame's wall dt.
   */
  simTime?(): number;
  /** P4-100 negative control (`noCostArc=1`): false never draws a lunge's stamina cost (fight_feedback must fail). */
  costArc?: boolean;
  /** P5-038 negative control (`noFinisherPop=1`): false never pops "Finisher" (fight_feedback must fail). */
  finisherPop?: boolean;
  /** P5-053: plays a UI sound (the optional row's done chime and lost buzz). */
  sfx?(id: string, gain?: number): void;
}

export interface HudPlayer {
  pos: Vec3Tuple;
  stamina?: number;
  /** P2-017: the bar's size (a dish buff makes it bigger); the arc shows stamina as a share of it. */
  staminaMax?: number;
  exhausted?: boolean;
  carrying?: string | null;
  /** P5-041: the carried prop's items.json id; the carry chip shows its name (`carryName`). */
  carryingItem?: string | null;
  /** P2-172: false while a mission holds the carry in the mouth (no Drop prompt). */
  canDrop?: boolean;
  /** Tucked into a hide spot: the Hidden badge (icon_hide) shows. */
  hidden?: boolean;
  /** P3-006: health pips now, the max, and whether a fight is on (the pips stay up while one is, even when full). */
  health?: { pips: number; max: number; fight?: boolean };
  /** P4-004 slow gnaw: the delicate gnawable in reach or in the teeth (its progress and tear meter): two bars at its prompt. */
  gnawMeter?: { id: string; progress: number; tear: number; torn: boolean } | null;
  /** P6-051: the teeth are on something, or a rescue's release beat plays. */
  chewing?: boolean;
  /** P6-051: the plain gnawable in reach or in the teeth (the ring on the prompt's key). */
  gnawRing?: { id: string; progress: number; stage: number; word: string; held: boolean } | null;
  /** P5-028: a hold to use under way (a valve wheel): its interactable and progress (0..1): one bar on its prompt. */
  hold?: { id: string; k: number } | null;
  /** P7-172: the verb mode (`PlayerMode`): on a swing cord, a hook or a zip line the line strip shows its controls. */
  mode?: string;
  /** P7-174: the Thread-Line has a hook or zip line in reach (the Hook prompt could show) or its line is in flight. */
  threadReach?: boolean;
  /** P7-214: the flow of the current the rat swims in (m/s, x and z), or null: the current cue. */
  currentFlow?: [number, number] | null;
}

/** An objective shown without a mission (debug `ui('demoObjective')`, and review shots in regions that have no mission yet). */
export interface DemoObjective {
  title: string;
  text: string;
  step: number;
  total: number;
  /** World position of the marker. */
  target?: Vec3Tuple | null;
  progress?: { have: number; need: number };
  /** Tutorial hint with `{action}` glyph tokens ("Hold {sneak} to sneak"). */
  hint?: string;
}

export interface Hud {
  readonly root: HTMLElement;
  /** Per render frame, after the camera pose is set. */
  update(dt: number): void;
  /** Hidden while a menu or the title is up. */
  setActive(on: boolean): void;
  setDemo(d: DemoObjective | null): void;
  /** Overrides the light gem value 0..1 (debug `ui('light')`); null returns to the real light sample. */
  setLight(v: number | null): void;
  /** Overrides the gem's cat state (debug `ui('catSees')`); null returns to the real one. */
  setCatSees(v: boolean | null): void;
  /** Debug `ui('demoEyes')`: shows these AIs instead of the region's (a review shot of every eye state); null returns to the real ones. */
  setDemoAis(list: EyeSource[] | null): void;
  /** Snapshot for `debug.ui('state')`. */
  describe(): Record<string, unknown>;
  /** P2-115: screen rectangles of every HUD element drawn now (the overlap check). */
  items(): HudItemRect[];
  /** P2-115: the rat's screen box of the last update, or null. */
  ratRect(): Rect | null;
  /** P7-007: what the prompt pill and the chips show now, for the touch controls' context buttons. */
  touchContext(): HudTouchContext;
  /**
   * P2-113: a short message (the caught flow's reason) for `ms`. P4-057: with a smaller second line (`sub`: where the run goes
   * back to) and a drawn icon (`checkpoint`: a flag; `retry`: a turning arrow).
   */
  toast(text: string, ms?: number, opts?: ToastOpts): void;
  /**
   * Debug (shots, P7-097): `true` keeps a toast up once shown (the current one, or the next) until `false`, so a still meant
   * to show it is never late on a loaded page (the caught flow's `retryHold` is wall clock; P5-043: the toast lasts its time on
   * both the wall and the sim clock). P4-083: it holds
   * the checkpoint save mark the same way.
   */
  debugToastHold(on: boolean): void;
  /** P4-083: the checkpoint save mark (bottom right), as a save in play shows it; debug `ui('checkpointDemo')` for UI checks. */
  checkpointSaved(n: number | null, total: number | null): void;
  /** P7-335: brings a folded hint line back (a tap on the tracker on a phone). */
  peekHint(): void;
  /** P7-335: the tracker's screen box, or null while hidden. */
  trackerRect(): Rect | null;
  destroy(): void;
}

/** P4-057: a toast's second line and icon. */
export interface ToastOpts {
  sub?: string;
  icon?: 'checkpoint' | 'retry';
}

const SVG = 'http://www.w3.org/2000/svg';
const svgEl = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string> = {}): SVGElementTagNameMap[K] => {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

/** P3-017: how far from the screen's edge (px) an off screen hook's prompt is held (the pill sits above this point). */
const PROMPT_EDGE = 72;

/** Stamina gauge beside the rat (P2-115): arc radius and the box it takes on screen (px). */
const GAUGE_R = 17;
const GAUGE_BOX = 46;
const GAUGE_ICON = 24;
/** P3-006 health pips: one pip's size, the gap between pips and the row's padding (px). */
const PIP = 22;
const PIP_GAP = 5;
const PIPS_PAD: readonly [number, number] = [7, 5];
/** How long a pip just lost blinks (ms). */
const PIP_LOST_MS = 700;
/** Gap between the rat's box and anything placed beside or above it (px). */
const RAT_GAP = 10;
/** P5-075: under this height (px, a phone on its side) the watch meter sits on the right, under the status chips. */
const SHORT_HUD_H = 480;
const CHEESE_SHOW_MS = 3200;
/** Screen box of one detection eye with its pointer (px). */
const EYE_BOX: readonly [number, number] = [74, 70];
/** How long a short HUD message stays up (ms). */
const TOAST_MS = 2600;
/** P6-002: the hint line's fade, as in `.hud-hint.fading` (ms). */
const HINT_FADE_MS = 360;
/** P7-335: on a phone the step's hint line shows this long (sim s), then folds until it changes or a tap on the tracker. */
const PHONE_HINT_S = 6;
/** P4-057: how long a finished step stays in the tracker with its tick before the next step shows (ms). */
const STEP_DONE_MS = 1300;
/** P5-015: how many extra markers the HUD can draw beside the main one. */
const EXTRA_MARKERS = 2;
/** P7-178: at most this many cover tags at once. */
const COVER_TAGS = 3;
/** P7-178: a cover tag's box around its point (the pill sits over the point, its caret pointing down at it). */
const COVER_BOX: readonly [number, number] = [86, 34];

/** P2-029: how long the escort's squeak hint stays up (ms). */
const SQUEAK_MS = 2600;
/** P4-067: how long a lunge's stamina cost shows as a red share of the arc (sim ms, P4-100). */
const COST_MS = 800;
/** P4-067: how long a fight pop ("Finisher", "Guard broken", "Perfect dodge") shows, in ms of the pops' clock. */
const POP_MS = 900;
/** P4-067: the target ring's radius under a locked rat (m). */
const TARGET_RING_R = 0.13;
/** The light gem's label while a cat has the rat in sight (P2-065: cats see in the dark). */
const GEM_CAT_LABEL = 'Cat sees you';

/** P4-057: the toast's drawn icon: a flag on a pole (a checkpoint saved) or a turning arrow (back to a checkpoint). */
function toastIconSvg(kind: 'checkpoint' | 'retry'): SVGSVGElement {
  const svg = svgEl('svg', { viewBox: '0 0 24 24', class: `hud-toast-svg ${kind}`, 'aria-hidden': 'true' });
  if (kind === 'checkpoint') {
    svg.append(svgEl('path', { class: 'pole', d: 'M6.5 3v18M4 21h6' }), svgEl('path', { class: 'flag', d: 'M7.5 4.2L19 7.6L7.5 11.4Z' }));
  } else {
    svg.append(svgEl('path', { class: 'arc', d: 'M18.6 13.2A7 7 0 1 1 16.4 7' }), svgEl('path', { class: 'head', d: 'M17.6 2.8v5.2h-5.2' }));
  }
  return svg;
}

/**
 * P4-004 slow gnaw: the small two bar meter on top of a delicate gnawable's Gnaw prompt (the pill keeps off the rat; the bars
 * sit over it, never down on the rat): the top bar how far through the page the
 * teeth are, the bottom bar the tear meter (it turns hot near full). Lives inside the prompt pill (rebuilt with it). Returns
 * what it shows, or null.
 */
function drawGnawMeter(pill: HTMLElement | null, m: { progress: number; tear: number } | null, iconUrl: string | null = null): { progress: number; tear: number } | null {
  const old = pill?.querySelector<HTMLElement>('.hud-gnaw-meter') ?? null;
  if (!pill || !m) {
    old?.remove();
    return null;
  }
  let box = old;
  if (!box) {
    box = el('div', 'hud-gnaw-meter');
    // P7-214: the slow gnaw badge (icon_slow_gnaw) leads the two bars.
    const badge = iconImg(iconUrl, 26, '');
    if (badge) {
      badge.className = 'hud-gnaw-badge';
      box.classList.add('badged');
      box.append(badge);
    }
    for (const k of ['progress', 'tear']) {
      const row = el('div', `hud-gnaw-bar hud-gnaw-${k}`);
      row.append(el('div', 'hud-gnaw-fill'));
      box.append(row);
    }
    pill.append(box);
  }
  const pct = (v: number): string => `${Math.round(Math.min(1, Math.max(0, v)) * 1000) / 10}%`;
  const [pr, te] = Array.from(box.querySelectorAll<HTMLElement>('.hud-gnaw-fill'));
  if (pr) pr.style.width = pct(m.progress);
  if (te) te.style.width = pct(m.tear);
  box.classList.toggle('hot', m.tear >= 0.7);
  return { progress: Math.round(m.progress * 1000) / 1000, tear: Math.round(m.tear * 1000) / 1000 };
}

/**
 * P5-028: a hold to use's progress bar on its prompt pill (a valve's 3 s turn), filling left to right; null takes it off.
 * Returns what it shows (the HUD's describe).
 */
function drawHoldMeter(pill: HTMLElement | null, k: number | null): number | null {
  const old = pill?.querySelector<HTMLElement>('.hud-hold-meter') ?? null;
  if (!pill || k === null) {
    old?.remove();
    return null;
  }
  let box = old;
  if (!box) {
    box = el('div', 'hud-gnaw-meter hud-hold-meter');
    const row = el('div', 'hud-gnaw-bar hud-gnaw-progress');
    row.append(el('div', 'hud-gnaw-fill'));
    box.append(row);
    pill.append(box);
  }
  const fill = box.querySelector<HTMLElement>('.hud-gnaw-fill');
  if (fill) fill.style.width = `${Math.round(Math.min(1, Math.max(0, k)) * 1000) / 10}%`;
  return Math.round(k * 1000) / 1000;
}

export function createHud(parent: HTMLElement, src: HudSource): Hud {
  const root = el('div', 'hud hud-off');
  root.dataset['hud'] = 'root';
  // P7-335: a coarse primary pointer (a phone or tablet) puts the HUD on its tablet scale (`hudScaleFor`).
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

  // ---- Objective tracker, top left -------------------------------------------------------------
  const tracker = el('div', 'hud-tracker');
  tracker.hidden = true;
  const trackerIcon = iconImg(src.imageUrl('icon_objective'), 40, '');
  // P4-057: the step number on a badge over the objective icon; a tick in it once the step is done (the icon's own 40 px box,
  // so the card keeps the size the hide peek's HUD table measured).
  const stepBox = el('div', 'hud-step');
  const stepBadge = el('span', 'hud-step-n');
  const stepNum = el('span', 'hud-step-num');
  const stepTick = svgEl('svg', { class: 'hud-step-tick', viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  stepTick.append(svgEl('path', { d: 'M5 12.5l4.5 4.5L19 7.5' }));
  stepBadge.append(stepNum, stepTick);
  const trackerBody = el('div', 'hud-tracker-body');
  const trackerKick = el('div', 'hud-kicker');
  const trackerText = el('div', 'hud-objective');
  // P5-015: the second objective of an either-order step pair (both open), under the first.
  const trackerAlt = el('div', 'hud-objective hud-objective-alt');
  trackerAlt.hidden = true;
  const trackerSub = el('div', 'hud-sub');
  // Tutorial hint (P2-075): the objective's `hint`, its `{action}` tokens drawn as the device's button glyphs.
  const trackerHint = el('div', 'hud-hint');
  trackerHint.hidden = true;
  trackerBody.append(trackerKick, trackerText, trackerAlt, trackerSub, trackerHint);
  if (trackerIcon) stepBox.append(trackerIcon);
  stepBox.append(stepBadge);
  tracker.append(stepBox, trackerBody);

  // ---- Status chips, top right -----------------------------------------------------------------
  const status = el('div', 'hud-status');
  const cheeseChip = hudChip(src.imageUrl('icon_cheese'), '', { cls: 'hud-cheese', alt: 'Cheese' });
  cheeseChip.classList.add('fade');
  const carryChip = el('div', 'hud-carry');
  const buffChip = el('div', 'hud-buff');
  let buffKey = '';
  // P3-017: the gadget in Haru's slot (owned and equipped): its icon, its name and the button that uses it.
  const gadgetChip = el('div', 'hud-gadget');
  let gadgetKey = '';
  /** P7-007: the gadget the chip shows now (null when none), for the touch buttons. */
  let gadgetShown: string | null = null;
  /** P7-007: the prompt pill drawn by the last update (its button and verb), for the touch buttons. */
  let promptShown: { action: 'interact' | 'gnaw' | 'gadget' | 'jump' | 'attack'; verb: string } | null = null;
  let fightShown: { shield: boolean } | null = null;
  let threadUntil = 0;
  const THREAD_CARD_HOLD_MS = 500;
  // P3-016: the group escort's pup counter: the pup icon (the word Pups until the art exists), then with you, waiting and
  // lost, each a number and a word (never colour alone), and how many are in a nest while any are. Up while a group escort exists.
  const pupIcon = src.imageUrl('icon_pup');
  const pupChip = hudChip(pupIcon, pupIcon ? '' : 'Pups', { cls: 'hud-pups', alt: 'Pups' });
  pupChip.hidden = true;
  const pupParts = (['with you', 'waiting', 'lost', 'in a nest'] as const).map((word) => {
    const part = el('span', 'hud-pups-part');
    const n = el('b', 'hud-pups-n', '0');
    part.append(n, el('span', 'hud-pups-word', word));
    pupChip.append(part);
    return { part, n };
  });
  let pupKey = '';
  // P6-019: the mass escort's count: `icon_escort_count` and "6 of 8 with you". A rat sat in the line is still with you.
  const escortIcon = src.imageUrl('icon_escort_count');
  const escortChip = hudChip(escortIcon, ' ', { cls: 'hud-escort-count', alt: 'Prisoners' });
  escortChip.hidden = true;
  const escortText = escortChip.querySelector('.hud-chip-text') as HTMLElement;
  let escortKey = '';
  // P4-007: the throwable in the pouch (or lent by the job): its icon, its name, the throws left and the throw button.
  // P4-041: the slot is in the status column only while it holds a chip (never during a locked play_as loadout).
  const throwChip = el('div', 'hud-throw');
  let throwKey = '';
  let throwShown: { id: string; left: number; max: number } | null = null;
  // P6-011: the Raid chip, up while the current region is raided (the icon and the word, never colour alone).
  const raidChip = hudChip(src.imageUrl('icon_raid_alert'), 'Raid', { cls: 'hud-raid', alt: 'Raid' });
  raidChip.hidden = true;
  // P7-214: the hazard chip: the exterminator's gas (icon_gas_warning) or a grill's heat (icon_heat_warning) while the rat is in it.
  const hazardChip = hudChip(null, '', { cls: 'hud-hazard', alt: '' });
  hazardChip.hidden = true;
  const hazardIcons = { gas: iconImg(src.imageUrl('icon_gas_warning'), 30, ''), heat: iconImg(src.imageUrl('icon_heat_warning'), 30, '') };
  const hazardWord = el('span', 'hud-chip-text', '');
  hazardChip.append(...[hazardIcons.gas, hazardIcons.heat].filter((x): x is HTMLImageElement => !!x), hazardWord);
  const hazardIn = { gas: false, heat: false };
  status.append(raidChip, hazardChip, cheeseChip, carryChip, buffChip, gadgetChip, pupChip, escortChip);
  // P5-023: the Ginko chip (her portrait, her name and pips, her state word, the two command buttons while they work). In
  // the status column only while she is with Haru (the slot leaves the DOM, never hidden by :empty).
  const allyChip = el('div', 'hud-chip hud-ally');
  let allyKey = '';
  let allyShown: { state: string; pips: number; max: number; commands: boolean; order: string } | null = null;
  const ALLY_WORDS: Record<string, string> = { following: 'Following', waiting: 'Waiting', distracting: 'Distracting', stuck: 'Can\'t follow', hurt: 'Hurt', out: 'Out' };

  // ---- World layer: marker, prompt, rings ------------------------------------------------------
  const marker = el('div', 'hud-marker');
  marker.hidden = true;
  const markerImg = iconImg(src.imageUrl('icon_objective'), 36, '');
  /** P6-048: the marker icon shown (a step may name its own, `MissionFacts.objective.markerIcon`: M41's east exit). */
  let markerIcon = 'icon_objective';
  const markerArrow = el('span', 'hud-marker-arrow');
  const markerDist = el('span', 'hud-marker-dist');
  if (markerImg) marker.append(markerImg);
  marker.append(markerArrow, markerDist);
  // P5-015: markers for the other spots of the step (a choice of entrances, an either-order pair), drawn like the main one.
  const extraMarkers = Array.from({ length: EXTRA_MARKERS }, () => {
    const m = el('div', 'hud-marker hud-marker-extra');
    m.hidden = true;
    const img = iconImg(src.imageUrl('icon_objective'), 36, '');
    const arrow = el('span', 'hud-marker-arrow');
    const dist = el('span', 'hud-marker-dist');
    if (img) m.append(img);
    m.append(arrow, dist);
    return { el: m, arrow, dist, faded: false };
  });

  // P7-178: the cover tags (a pill with "Cover" and a caret down at the spot), hidden unless a mission marks cover.
  const coverTags = Array.from({ length: COVER_TAGS }, () => {
    const t = el('div', 'hud-cover-tag');
    t.hidden = true;
    t.append(el('span', 'hud-cover-word', 'Cover'));
    return t;
  });

  const prompt = el('div', 'hud-prompt-slot');
  prompt.hidden = true;

  // P2-029: a squeak from the escort (Kobu left behind, or stuck in a trap) points at where it came from for a moment.
  const squeak = el('div', 'hud-squeak');
  squeak.hidden = true;
  const squeakArrow = el('span', 'hud-marker-arrow');
  squeak.append(squeakArrow, el('span', 'hud-squeak-text', 'Squeak!'));

  // P5-098: the boss's off screen pointer (Gonzo out of the frame in his fight): a lantern red arrow on the edge toward him.
  const bossPointer = el('div', 'hud-boss-pointer');
  bossPointer.hidden = true;
  const bossPointerArrow = el('span', 'hud-boss-pointer-arrow');
  const bossPointerName = el('span', 'hud-boss-pointer-name');
  bossPointer.append(bossPointerArrow, bossPointerName);
  let bossPointerShown: { x: number; y: number; angle: number; behind: boolean } | null = null;

  // P6-023: the typhoon gust's warning: on the screen edge the wind comes from, `icon_wind_gust` and an arrow along the wind.
  const gustArrow = el('div', 'hud-gust-arrow');
  gustArrow.hidden = true;
  const gustArrowHead = el('span', 'hud-gust-arrow-head');
  const gustArrowIcon = iconImg(src.imageUrl('icon_wind_gust'), GUST_ARROW.icon, '');
  gustArrow.append(gustArrowHead);
  if (gustArrowIcon) gustArrow.append(gustArrowIcon);
  // P7-214: the current cue (icon_current_arrow turned along the flow, as the camera sees it) on the left while the rat swims in a current.
  const currentCue = el('div', 'hud-current');
  currentCue.hidden = true;
  const currentIcon = iconImg(src.imageUrl('icon_current_arrow'), 54, '');
  if (currentIcon) currentIcon.className = 'hud-current-arrow';
  currentCue.append(...(currentIcon ? [currentIcon] : []), el('span', 'hud-current-word', 'Current'));
  currentCue.setAttribute('aria-label', 'Current');
  let currentShown: { angle: number } | null = null;
  let gustArrowShown: { x: number; y: number; angle: number; phase: string; sheltered: boolean } | null = null;

  // The noise ring is drawn in the world (src.noiseRing, a depth tested ring on the floor); this layer keeps the stamina gauge.
  const world = svgEl('svg', { class: 'hud-rings', width: '100%', height: '100%' });
  const staminaGroup = svgEl('g', { class: 'hud-stamina' });
  const staminaBack = svgEl('circle', { class: 'back', r: String(GAUGE_R + 5), cx: '0', cy: '0' });
  const staminaTrack = svgEl('circle', { class: 'track', r: String(GAUGE_R), cx: '0', cy: '0' });
  const staminaArc = svgEl('circle', { class: 'arc', r: String(GAUGE_R), cx: '0', cy: '0', transform: 'rotate(-90)' });
  // P4-067: what a lunge just cost, a red share of the arc that drains away (`costGhost`).
  const staminaCost = svgEl('circle', { class: 'cost', r: String(GAUGE_R), cx: '0', cy: '0', transform: 'rotate(-90)' });
  staminaGroup.append(staminaBack, staminaTrack, staminaCost, staminaArc);
  world.append(staminaGroup);
  const staminaUrl = src.imageUrl('icon_stamina');
  const swimIconUrl = src.imageUrl('icon_swim_stamina');
  let staminaSwim = false;
  const staminaIcon = iconImg(staminaUrl, GAUGE_ICON, '');
  if (staminaIcon) {
    staminaIcon.className = 'hud-stamina-icon';
    staminaIcon.hidden = true;
  }
  // P3-006: health pips beside the stamina gauge (under its slot), shown while not full or in a fight. Full pips are solid,
  // lost pips hollow rings with a slash, so the count never depends on colour (colourblind safe).
  const healthRow = el('div', 'hud-health');
  healthRow.setAttribute('role', 'img');
  healthRow.hidden = true;
  // P7-214: the delivered paw pips (icon_health_pip_full and _empty) replace the drawn rings; without both files the rings stay.
  const pipOn = src.imageUrl('icon_health_pip_full');
  const pipOff = src.imageUrl('icon_health_pip_empty');
  if (pipOn && pipOff) {
    healthRow.classList.add('art');
    healthRow.style.setProperty('--pip-on', cssUrl(pipOn));
    healthRow.style.setProperty('--pip-off', cssUrl(pipOff));
  }
  let pipEls: HTMLElement[] = [];

  // ---- Light gem, bottom left ------------------------------------------------------------------
  const gem = el('div', 'hud-gem');
  gem.setAttribute('aria-label', 'Light level');
  const gemShape = el('span', 'hud-gem-shape');
  const gemLabel = el('span', 'hud-gem-label', 'Dark');
  // Four pips under the shape show the step (1 to 4 lit), so the state never depends on colour alone.
  const gemPips = el('span', 'hud-gem-pips');
  const pips = [0, 1, 2, 3].map(() => gemPips.appendChild(el('i')));
  gem.append(gemShape, gemLabel, gemPips);

  // Hiding badge above the light gem (P7-295: the gem's darkest step reads Dark, never Hidden, so a rat climbing in shadow is not told it is hidden) while the rat is tucked into a hide spot (icon_hide, the label keeps it readable without art).
  const hideChip = hudChip(src.imageUrl('icon_hide'), 'Hiding', { cls: 'hud-hidden', alt: 'Hiding', size: 44 });
  hideChip.hidden = true;

  const eyesLayer = el('div', 'hud-eyes');
  // P4-083: the checkpoint save mark, bottom right (a lantern, "Checkpoint", "n of m"); never a box over the play area.
  const saveMark = createSaveMark();
  // Short message in the upper middle (P2-058: knocked out, back to the checkpoint; P2-113 the caught flow's reason).
  const toast = el('div', 'hud-toast');
  toast.hidden = true;
  // P4-057: an icon, the message, and a smaller second line (the checkpoint's number, where a retry goes back to).
  const toastIcon = el('span', 'hud-toast-icon');
  const toastText = el('span', 'hud-toast-text');
  const toastSub = el('span', 'hud-toast-sub');
  toast.append(toastIcon, toastText, toastSub);
  let toastShown: { text: string; sub: string | null; icon: string | null } | null = null;
  // P5-053: the optional goal, a small second row under the tracker: a ring while open, a green tick once done, a grey dash
  // (the text struck through) once lost. Its own box (not in the tracker card, so the card keeps the size PEEK.hud measured).
  const optRow = el('div', 'hud-optional');
  optRow.hidden = true;
  const optMark = svgEl('svg', { class: 'hud-optional-mark', viewBox: '0 0 16 16', 'aria-hidden': 'true' });
  optMark.append(svgEl('circle', { class: 'ring', cx: '8', cy: '8', r: '6' }), svgEl('path', { class: 'tick', d: 'M4.2 8.4l2.5 2.5L11.9 5.4' }), svgEl('path', { class: 'dash', d: 'M4.5 8h7' }));
  const optLabel = el('span', 'hud-optional-label', 'Extra');
  const optText = el('span', 'hud-optional-text');
  optRow.append(optMark, optLabel, optText);
  /** The row on screen: which run's goal and its state (a change in play plays its sound once). */
  let optShown: { key: string; state: string } | null = null;
  // P4-013: the tail meter, under the objective tracker (top left when there is none).
  const tailMeter = createTailMeter(src.imageUrl('icon_tail_meter'));
  // P5-074: the watch meter (a counting man's eyes), in the same slot (under the tail meter if both show).
  const watchMeter = createWatchMeter(src.imageUrl('icon_eye_detect'));
  // P6-014: the gas cycle ring, in the same left slot (under the watch meter or the tail meter if they show).
  const gasRing = createGasRing(src.imageUrl('icon_gas_cycle_timer'));
  root.append(world, eyesLayer, tracker, optRow, tailMeter.el, watchMeter.el, gasRing.el, status, marker, ...extraMarkers.map((x) => x.el), ...coverTags, squeak, bossPointer, gustArrow, currentCue, prompt, gem, hideChip, healthRow, toast, saveMark.el);
  // P4-067: the fight layer (control strip, rival pips, pops).
  const combat = createCombatHud(root, src.glyphs);
  // P7-172: the line strip (Pump, Up, Down, Let go) while Haru hangs on a cord, a hook or a zip line.
  const lineStrip = createLineHud(root, src.glyphs);
  // P5-025: the boss bar (top middle, only in a boss fight).
  const bossBar = createBossBar(root);
  // P6-030: the tail hold's card (the band and needle, the stamina, the real glyphs).
  const tailCard = createTailHoldHud(root, src.glyphs, (id) => src.imageUrl(id));
  if (staminaIcon) root.append(staminaIcon);
  parent.append(root);

  // ---- State -----------------------------------------------------------------------------------
  let active = false;
  let squeakAt: Vec3Tuple | null = null;
  let squeakUntil = 0;
  let squeakEdge = false;
  let demo: DemoObjective | null = null;
  let lightOverride: number | null = null;
  let catOverride: boolean | null = null;
  let demoAis: EyeSource[] | null = null;
  let gemStepNow = 1;
  let noiseLevel = 0;
  let noiseEmit: number | null = null;
  let noiseShown: { ring: boolean; level: number; pulse: number | null } = { ring: false, level: 0, pulse: null };
  /** The rat's screen box this frame (P2-115) and the side the stamina gauge sits on. */
  let ratRect: Rect | null = null;
  /** P5-029: the boss's (Gonzo's) screen box this frame, or null: the widgets beside the rat keep off it too. */
  let bossBox: Rect | null = null;
  /** P7-178: the objective marker's box this frame (on screen and not faded), which the eyes keep clear of. */
  let markerBox: Rect | null = null;
  /** P7-178: the cover tags shown this frame (for the probe). */
  let coverShown: Array<{ at: Vec3Tuple; x: number; y: number }> = [];
  let gaugeSide: RatSide = 'right';
  let gaugeAt: { x: number; y: number; side: RatSide | 'above' | 'below' } | null = null;
  let promptLifted = false;
  /** P4-004: the slow gnaw meter drawn now (progress and tear), or null. */
  let gnawMeterShown: { progress: number; tear: number } | null = null;
  let holdMeterShown: number | null = null;
  let chewRingShown: ChewRingState | null = null;
  let toastLowered = false;
  let pulse = { r: 0, age: 9 };
  let focus: { id: string; verb: string; pos: Vec3Tuple; action: 'interact' | 'gnaw' | 'gadget' | 'jump' | 'attack' } | null = null;
  let cheeseUntil = 0;
  /** P5-043: the toast's end on the wall and the sim clock (`toastClock.ts`): it ends when both ran out. */
  let toastClock: ToastClock = NO_TOAST;
  let toastHold = false;
  /** P3-006: what the pips row shows now, and when the last pip was lost (wall ms, for its blink). */
  let healthShown: { pips: number; max: number; at: { x: number; y: number } | null } | null = null;
  let pipLostAt = -1e9;
  let pipLostIndex = -1;
  let cheeseText = '';
  /** P7-086: how many times the cheese chip popped (the probe). */
  let cheesePops = 0;
  let frame = 0;
  let panelRects: Rect[] | null = null;
  let markerFaded = false;
  let markerSlid = false;
  /** P4-057: the goal ring asked for this frame (spot and radius), or null. */
  let goalShown: GoalRingState | null = null;
  /** P5-015: the extra markers drawn this frame (world spot, screen px, on the edge, faded). */
  let extrasShown: Array<{ at: Vec3Tuple; x: number; y: number; edge: boolean; faded: boolean }> = [];
  /** Detection eyes: one widget per AI id, and what each shows now (for `describe`). */
  const eyeWidgets = new Map<string, EyeWidget>();
  let eyeState: Array<{ id: string; source?: 'camera' | 'rat' | 'crow'; kind: EyeKind; fill: number; state: string; dist: number; shown: boolean; angle: number; shape: string; color: string | null; x: number; y: number; pulse?: number }> = [];
  /** P7-007: the boxes of the touch controls' buttons while the overlay shows (it lives in #ui-root, not in the HUD). */
  const touchButtonRects = (): Rect[] => {
    const out: Rect[] = [];
    for (const b of Array.from(document.querySelectorAll('.touch-controls:not([hidden]) .touch-btn'))) {
      const r = b.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) out.push({ x0: r.left, y0: r.top, x1: r.right, y1: r.bottom });
    }
    return out;
  };
  /** Screen rectangles of the HUD panels the world marker must keep off: objective panel, status chips, subtitle box. */
  const hudPanelRects = (): Rect[] => {
    const out: Rect[] = [];
    const add = (e: Element | null): void => {
      if (!e || (e as HTMLElement).hidden) return;
      const r = e.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) out.push({ x0: r.left, y0: r.top, x1: r.right, y1: r.bottom });
    };
    add(tracker);
    add(optRow);
    add(tailMeter.el);
    add(watchMeter.el);
    add(gasRing.el);
    for (const c of Array.from(status.children)) add(c);
    add(gem);
    add(hideChip);
    if (!saveMark.el.hidden) add(saveMark.el);
    add(document.querySelector('.subtitle-box'));
    // P2-026: the den hub's rank corner sits where the tracker does in a mission.
    add(document.querySelector('.den-hud'));
    // P7-172: the line strip (an edge marker slides past it; the strip itself only keeps off the rat and the card).
    for (const it of lineStrip.rects()) out.push(it.rect);
    // P7-007: the on screen touch buttons (markers and prompts keep off them).
    out.push(...touchButtonRects());
    return out;
  };
  let facts: MissionFacts | null = null;
  let wantedHint = '';
  /** P6-002: the end of the hint's fade (wall ms), 0 when it is not fading. */
  let hintFadeEnd = 0;
  let lastObjectiveText = '';
  /** P4-057: the step the tracker shows (for its done tick) and a finished step held with its tick until `until` (wall ms). */
  let stepShown: { id: string; text: string; step: number; total: number; title: string } | null = null;
  let stepDone: { id: string; text: string; step: number; total: number; title: string; until: number } | null = null;
  let stamina = 1;
  let exhaustedFlash = 0;
  /** P4-067: the arc share a lunge just cost (drawn red under the arc) and how long it still shows (s). */
  let costGhost = 0;
  let costT = 0;
  let costShown: number | null = null;
  /** P4-100: the sim time of the last update (the cost arc's clock), or null before the first. */
  let costSimLast: number | null = null;
  /**
   * P5-038: the fight pops mark a sim event (a hit, a perfect dodge), so they run on the sim clock (ms) like the cost arc:
   * a script holding the sim or a slow shot under load never ends one early. Without a sim clock: wall ms.
   */
  const popNow = (): number => (src.simTime ? src.simTime() * 1000 : performance.now());
  /** P4-067: the lesson row the strip lights and until when (wall ms); the target ring drawn now. */
  let lesson: { row: FightRowId; until: number } | null = null;
  let targetShown: { pos: Vec3Tuple; radius: number } | null = null;
  /** What the prompt and the hint were last drawn for (redrawn the same frame the device or the text changes). */
  let promptKeyDrawn = '';
  let promptLabel = '';
  let promptDevice: PromptDevice | null = null;
  let promptSerial = -1;
  let promptGlyph: Glyph | null = null;
  let hintText = '';
  /** P7-342: the method hint of the step now, unruled, and the button actions it names (cached by text). */
  let touchHint = '';
  let touchHintParsed: { text: string; actions: string[] } = { text: '', actions: [] };
  const touchHintActions = (): string[] => {
    if (touchHintParsed.text !== touchHint) {
      const actions = parsePromptText(touchHint).flatMap((p) => ('action' in p ? [p.action] : []));
      touchHintParsed = { text: touchHint, actions: [...new Set(actions)] };
    }
    return touchHintParsed.actions;
  };
  let hintKeyDrawn = '';
  let hintVerb = holdVerb();
  let hintLabel = '';
  let hintGlyphs: Glyph[] = [];
  let hintSerial = -1;

  const glyphs = src.glyphs;
  /** Draws the hint when its text or the device changed. Runs every frame, so a device switch shows on the frame it happens. */
  function drawHint(text: string): void {
    trackerHint.hidden = text === '';
    if (text === '') {
      hintKeyDrawn = glyphs.promptKey;
      hintText = '';
      hintLabel = '';
      hintGlyphs = [];
      return;
    }
    if (text === hintText && hintKeyDrawn === glyphs.promptKey && hintVerb === holdVerb()) return;
    hintText = text;
    hintKeyDrawn = glyphs.promptKey;
    hintVerb = holdVerb();
    const b = glyphs.getBindings();
    hintGlyphs = renderPromptText(trackerHint, text, b, glyphs.promptDevice, glyphs.padFamily, 28);
    hintLabel = promptTextLabel(text, b, glyphs.promptDevice, glyphs.padFamily);
    hintSerial = src.inputSerial?.() ?? -1;
  }

  const offs = [
    src.bus.on('interact:focus', (e) => {
      focus = e.id && e.prompt && e.pos ? { id: e.id, verb: e.prompt, pos: e.pos, action: e.action ?? 'interact' } : null;
    }),
    // A new region has a new player with no focus, and the player only emits a focus change: the old region's prompt
    // (the den hub's "Talk to Ginko") would otherwise stay up. The load emits this before the new player's first step.
    src.bus.on('region:loaded', () => {
      focus = null;
      hazardIn.gas = false;
      hazardIn.heat = false;
    }),
    src.bus.on('hazard:zone', (e) => {
      if (e.kind === 'gas' || e.kind === 'heat') hazardIn[e.kind] = e.phase === 'enter';
    }),
    src.bus.on('noise:emit', (e) => {
      if (e.source !== 'player') return;
      noiseEmit = Math.max(noiseEmit ?? 0, e.radius);
      if (e.radius >= 1) pulse = { r: e.radius, age: 0 };
    }),
    src.bus.on('cheese:collect', (e) => {
      cheeseText = `${e.found} / ${e.total}`;
      cheeseUntil = performance.now() + CHEESE_SHOW_MS;
      // P7-086 (in P5-055): the chip's icon pops (the CSS keyframe; reduced motion keeps the plain change).
      cheeseChip.classList.remove('pop');
      void cheeseChip.offsetWidth;
      cheeseChip.classList.add('pop');
      cheesePops++;
    }),
    src.bus.on('player:knockout', () => {
      if (src.knockoutToast && !src.knockoutToast()) return;
      showToast('Knocked out. Back to the last checkpoint.', TOAST_MS);
    }),
    src.bus.on('player:hurt', (e) => {
      pipLostAt = performance.now();
      pipLostIndex = e.pips;
    }),
    // P4-067: the fight layer's events: a lesson row, a lunge's stamina cost, the perfect dodge and finisher pops.
    src.bus.on('combat:lesson', (e) => {
      lesson = e.row ? { row: e.row, until: performance.now() + (e.ms ?? 6000) } : null;
    }),
    src.bus.on('player:combat', (e) => {
      if (e.phase === 'start' && e.act === 'lunge' && (e.cost ?? 0) > 0 && src.costArc !== false) {
        costGhost = Math.max(costGhost > 0 && costT > 0 ? costGhost : 0, stamina);
        costT = COST_MS / 1000;
      }
      if (e.phase === 'perfect') combat.pop('Perfect dodge', POP_MS, popNow());
    }),
    // P5-012: the shield's perfect block and a guard dropped for want of stamina.
    src.bus.on('player:shield', (e) => {
      if (e.phase === 'perfect') combat.pop('Perfect block', POP_MS, popNow());
      else if (e.phase === 'drop') combat.pop('Guard down', POP_MS, popNow());
    }),
    src.bus.on('fight:hit', (e) => {
      if (e.by === 'haru' && e.landed && e.finisher) {
        if (src.finisherPop !== false) combat.pop('Finisher', POP_MS, popNow());
      } else if (e.by === 'haru' && e.landed && e.guardBreak) combat.pop('Guard broken', POP_MS, popNow());
    }),
    // P6-030: Haru let the line go: the phase starts again.
    src.bus.on('tail_hold:event', (e) => {
      if (e.type === 'let_go') showToast('Let go', TOAST_MS);
    }),
    src.bus.on('stamina:exhausted', (e) => {
      if (e.exhausted) exhaustedFlash = 1;
    }),
    src.bus.on('mission:event', (e) => {
      if (e.type === 'objective_complete') {
        flashTracker();
        // P4-057: the finished step stays a moment with a tick in its badge, then the next step shows.
        const id = (e.data as { id?: string } | undefined)?.id;
        if (stepShown && id === stepShown.id && !demo) {
          stepDone = { ...stepShown, until: performance.now() + STEP_DONE_MS };
          facts = null;
        }
      }
      // P4-056 (Anmol 2026-10-27): a checkpoint reached in play says so (a start or restart at one emits nothing). P4-057: with
      // its number. P4-083: as the small save mark in the bottom right corner, not a box in the upper middle.
      const cp = e.data as { source?: string; n?: number; total?: number; markAfter?: string } | undefined;
      if (e.type === 'checkpoint' && cp?.source === 'mission') {
        // P4-082: a checkpoint whose lines start right there (M17's fight lesson) shows its mark when they end.
        const show = saveQueue.checkpoint(cp.n ?? null, cp.total ?? null, cp.markAfter, performance.now());
        if (show) checkpointSaved(show.n, show.total);
      }
      // A fail, a restart or a new mission makes a save just shown old news: the mark goes at once.
      if (e.type === 'fail' || e.type === 'restart' || e.type === 'start' || e.type === 'complete') {
        saveMark.hide();
        saveQueue.drop();
        notices.remove('save');
      }
    }),
    src.bus.on('dialogue:end', (e) => {
      const show = saveQueue.dialogueEnd(e.id);
      if (show) checkpointSaved(show.n, show.total);
    }),
    src.bus.on('escort:squeak', (e) => {
      squeakAt = [e.pos[0], e.pos[1], e.pos[2]];
      squeakUntil = performance.now() + SQUEAK_MS;
    }),
  ];

  /** P4-082: a checkpoint's save mark waiting for a dialogue's end (`CheckpointDef.markAfter`). */
  const saveQueue = new SaveMarkQueue();
  /** P7-335: notices waiting their turn on a phone. */
  const notices = new NoticeQueue<{ kind: 'toast'; text: string; ms: number; opts: ToastOpts } | { kind: 'save'; n: number | null; total: number | null }>();
  /** P7-335: the phone hint fold: the hint (with its goal) last shown and since when (sim s or wall s). */
  let foldKey = '';
  let foldSince = 0;
  const foldNow = (): number => (src.simTime ? src.simTime() : performance.now() / 1000);
  /** P7-335: on a phone the hint line folds PHONE_HINT_S after it came; a new hint or goal (or `peekHint`) brings it back. */
  function foldHint(): void {
    const on = isPhoneHud(window.innerWidth, window.innerHeight) && wantedHint !== '' && !trackerHint.hidden;
    if (!on) {
      foldKey = '';
      trackerHint.classList.remove('folded');
      return;
    }
    const key = `${trackerText.textContent ?? ''}|${wantedHint}`;
    const now = foldNow();
    if (key !== foldKey) {
      foldKey = key;
      foldSince = now;
    }
    trackerHint.classList.toggle('folded', now - foldSince > PHONE_HINT_S);
  }

  function checkpointSaved(n: number | null, total: number | null): void {
    if (isPhoneHud(window.innerWidth, window.innerHeight) && (noticeUp() || notices.length > 0)) {
      notices.push('save', { kind: 'save', n, total });
      return;
    }
    drawSave(n, total);
  }

  function drawSave(n: number | null, total: number | null): void {
    saveMark.show(n, total);
    // Scripts wait for this (the mark runs on the wall clock, like the toast).
    src.bus.emit('hud:save', { n, total });
  }

  /** P7-335: whether a toast or the save mark is up now (on a phone a new notice waits for it). */
  function noticeUp(): boolean {
    return toastShows(toastClock, performance.now(), src.simTime ? src.simTime() : null, toastHold) || !saveMark.el.hidden;
  }
  /** P7-335: a toast; on a phone it waits while another notice is up (one box at a time). */
  function showToast(text: string, ms: number, opts: ToastOpts = {}): void {
    if (isPhoneHud(window.innerWidth, window.innerHeight) && (noticeUp() || notices.length > 0)) {
      notices.push(`toast:${text}`, { kind: 'toast', text, ms, opts });
      return;
    }
    drawToast(text, ms, opts);
  }

  function drawToast(text: string, ms: number, opts: ToastOpts = {}): void {
    toastText.textContent = text;
    toastSub.textContent = opts.sub ?? '';
    toastSub.hidden = !opts.sub;
    toastIcon.replaceChildren();
    toastIcon.hidden = !opts.icon;
    if (opts.icon) toastIcon.append(toastIconSvg(opts.icon));
    toast.dataset['icon'] = opts.icon ?? '';
    toastShown = { text, sub: opts.sub ?? null, icon: opts.icon ?? null };
    toastClock = toastStart(ms, performance.now(), src.simTime ? src.simTime() : null);
    // Restart the drop in animation for a new message.
    toast.hidden = false;
    toast.style.animation = 'none';
    void toast.offsetWidth;
    toast.style.animation = '';
    // P2B-106: scripts wait for this. P5-043: the toast now lasts its time on both the wall and the sim clock, so a loaded
    // page or a held sim no longer ends it early; the event still marks when it came.
    src.bus.emit('hud:toast', { text, ms, ...(opts.sub ? { sub: opts.sub } : {}), ...(opts.icon ? { icon: opts.icon } : {}) });
  }

  function flashTracker(): void {
    tracker.classList.remove('flash');
    void tracker.offsetWidth; // restart the CSS animation
    tracker.classList.add('flash');
  }

  /** `scaled`: the part also grows with the HUD scale, in the same transform (see the P7-251 note in styles.css). */
  const place = (e: HTMLElement | SVGElement, x: number, y: number, scaled = false): void => {
    (e as HTMLElement).style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)${scaled ? ' scale(var(--hud-k))' : ''}`;
  };

  /** P7-214: the clock icon of the tracker's sub line now (a url), or null. */
  let subIcon: string | null = null;
  function renderTracker(f: MissionFacts): void {
    const d = demo;
    let kicker = '';
    let text = '';
    let sub = '';
    let hint = '';
    /** P7-342: the step's method hint before the Hints rule takes it down (the touch buttons read it). */
    let rawHint = '';
    let alt = '';
    let step = 0;
    let hintRuled = false;
    subIcon = null;
    const held = stepDone && performance.now() < stepDone.until && !d && (f.status === 'running' || f.status === 'starting') ? stepDone : null;
    if (!held) stepDone = null;
    if (d) {
      step = d.step;
      kicker = `${d.title}  ·  Step ${d.step} of ${d.total}`;
      text = d.text;
      hint = d.hint ?? '';
      rawHint = hint;
      if (d.progress) sub = `${d.progress.have} / ${d.progress.need}`;
    } else if (held) {
      // P4-057: the step just finished, with its tick (no hint: the next step's comes with it).
      step = held.step;
      kicker = `Step ${held.step} of ${held.total}  ·  Done`;
      text = held.text;
    } else if (f.objective && (f.status === 'running' || f.status === 'starting')) {
      step = Math.min(f.counts.total, f.counts.done + 1);
      kicker = `${f.title ?? f.id ?? ''}  ·  Step ${step} of ${f.counts.total}`;
      const hasHint = !!f.objective.hint;
      text = src.stepHint?.goal(f.id, f.objective.text, hasHint) ?? f.objective.text;
      stepShown = { id: f.objective.id, text, step, total: f.counts.total, title: f.title ?? f.id ?? '' };
      // P6-002: the method comes and goes by the rule; the step number, the goal and the marker never do.
      hintRuled = hasHint && src.stepHint?.hintUp(f.id) === false;
      hint = hintRuled ? '' : (f.objective.hint ?? '');
      rawHint = f.objective.hint ?? '';
      // P5-015: an either-order pair shows both open steps, one line each, with the "Do either first" hint.
      const open = f.anyOf ? f.anyOf.members.filter((m) => !m.done) : [];
      if (f.anyOf && open.length >= 2) {
        const last = Math.min(f.counts.total, step + open.length - 1);
        kicker = `${f.title ?? f.id ?? ''}  ·  Steps ${step} and ${last} of ${f.counts.total}`;
        text = open[0]?.text ?? text;
        alt = open.slice(1).map((m) => m.text).join('  /  ');
        hint = f.anyOf.hint;
        rawHint = hint;
        hintRuled = false;
      }
      if (f.objective.progress) sub = `${f.objective.progress.have} / ${f.objective.progress.need}`;
      // P4-032: a running clock (M28's flood) shows beside the progress of the objective it runs under.
      if (f.objective.timerLeft !== undefined) {
        sub = sub ? `${sub}  ·  ${formatClock(f.objective.timerLeft)}` : formatClock(f.objective.timerLeft);
        if (f.objective.timerIcon) subIcon = src.imageUrl(f.objective.timerIcon);
      }
    }
    tracker.classList.toggle('done', held !== null);
    stepNum.textContent = step > 0 ? String(step) : '';
    stepBadge.hidden = step <= 0;
    // P2-171: a context hint for the place wins over the objective's hint, and shows alone when there is no objective.
    const place = held ? null : (src.contextHint?.() ?? null);
    if (place) hint = place;
    // P7-342: the touch buttons the method names (the hint as written, before the Hints setting folds it away).
    touchHint = place ?? (text === '' ? '' : rawHint);
    const hintOnly = text === '' && place !== null;
    tracker.hidden = text === '' && !hintOnly;
    trackerKick.hidden = hintOnly;
    trackerText.hidden = hintOnly;
    wantedHint = text === '' && !hintOnly ? '' : hint;
    // P6-002: a hint the rule took down fades and folds away; every other change is at once.
    if (hintRuled && wantedHint === '' && hintText !== '' && !trackerHint.hidden) {
      if (hintFadeEnd === 0) {
        hintFadeEnd = performance.now() + HINT_FADE_MS;
        trackerHint.classList.add('fading');
      }
      if (performance.now() < hintFadeEnd) return renderTrackerText(text, kicker, alt, sub);
    }
    if (hintFadeEnd !== 0) {
      hintFadeEnd = 0;
      trackerHint.classList.remove('fading');
    }
    drawHint(wantedHint);
    if (text === '') {
      trackerSub.hidden = true;
      trackerAlt.hidden = true;
      return;
    }
    renderTrackerText(text, kicker, alt, sub);
  }

  function renderTrackerText(text: string, kicker: string, alt: string, sub: string): void {
    trackerKick.textContent = kicker;
    trackerText.textContent = text;
    trackerAlt.textContent = alt;
    trackerAlt.hidden = alt === '';
    trackerSub.textContent = sub;
    trackerSub.hidden = sub === '';
    // P7-214: a clock's own icon (the flood, the boat's departure) sits before the time.
    trackerSub.classList.toggle('with-icon', subIcon !== null);
    if (subIcon) trackerSub.style.setProperty('--sub-icon', cssUrl(subIcon));
    if (text !== lastObjectiveText) {
      if (lastObjectiveText !== '') flashTracker();
      lastObjectiveText = text;
    }
  }

  /**
   * P5-053: the optional row. Up with a mission objective in the tracker (not a demo, not a hint alone), hidden while the rat
   * is tucked in a hide spot (the hide peek keeps the threat off the card's measured box only). A change in play (status
   * running) from open plays the done chime or the soft lost buzz once and emits `hud:optional`; a run that starts (or comes
   * back from a catch) with the goal already lost shows it silently.
   */
  function renderOptional(f: MissionFacts, p: HudPlayer | null): void {
    const o = f.optional ?? null;
    const on = !!o && !demo && !tracker.hidden && !trackerText.hidden && (f.status === 'running' || f.status === 'starting') && p?.hidden !== true;
    optRow.hidden = !on;
    if (!o || !on) return;
    const key = `${f.id ?? ''}:${o.id}`;
    if (optText.textContent !== o.text) optText.textContent = o.text;
    optRow.dataset['state'] = o.state;
    const was = optShown && optShown.key === key ? optShown.state : null;
    optShown = { key, state: o.state };
    if (was === null || was === o.state || f.status !== 'running') return;
    if (was === 'open' && o.state === 'done') src.sfx?.('sfx_ui_optional_done', 0.8);
    else if (was === 'open' && o.state === 'lost') src.sfx?.('sfx_ui_optional_lost', 0.45);
    src.bus.emit('hud:optional', { id: o.id, state: o.state, text: o.text });
  }

  function renderStatus(p: HudPlayer | null): void {
    const raided = src.raid?.() === true;
    if (raidChip.hidden === raided) raidChip.hidden = !raided;
    const haz = hazardIn.gas ? 'gas' : hazardIn.heat ? 'heat' : null;
    if ((hazardChip.dataset['kind'] ?? '') !== (haz ?? '')) {
      hazardChip.dataset['kind'] = haz ?? '';
      hazardChip.hidden = haz === null;
      hazardWord.textContent = haz === 'gas' ? 'Gas' : haz === 'heat' ? 'Heat' : '';
      if (hazardIcons.gas) hazardIcons.gas.hidden = haz !== 'gas';
      if (hazardIcons.heat) hazardIcons.heat.hidden = haz !== 'heat';
      hazardChip.setAttribute('aria-label', haz === 'gas' ? 'In gas: hold breath, get out' : haz === 'heat' ? 'In heat: get out' : '');
    }
    const pc = src.pups?.() ?? null;
    const pk = pc ? `${pc.with}:${pc.waiting}:${pc.lost}:${pc.total}` : '';
    if (pk !== pupKey) {
      pupKey = pk;
      pupChip.hidden = !pc;
      if (pc) {
        const home = Math.max(0, pc.total - pc.with - pc.waiting - pc.lost);
        const vals = [pc.with, pc.waiting, pc.lost, home];
        pupParts.forEach((x, i) => {
          const v = vals[i] ?? 0;
          x.n.textContent = String(v);
          x.part.classList.toggle('zero', v === 0);
        });
        pupParts[2]?.part.classList.toggle('bad', pc.lost > 0);
        if (pupParts[3]) pupParts[3].part.hidden = home === 0;
        pupChip.setAttribute('aria-label', `Pups: ${pc.with} with you, ${pc.waiting} waiting, ${pc.lost} lost, ${home} in a nest`);
      }
    }
    const ec = src.prisoners?.() ?? null;
    const ek = ec ? `${ec.line} of ${ec.total} with you` : '';
    if (ek !== escortKey) {
      escortKey = ek;
      escortChip.hidden = !ec;
      escortText.textContent = ek;
      escortChip.setAttribute('aria-label', `Prisoners: ${ek}`);
    }
    const carrying = p?.carrying ?? null;
    carryChip.replaceChildren();
    if (carrying) {
      const capsule = /capsule/.test(carrying);
      // P4-012: a pup held by the scruff (`pupCarry`, M28) shows the pup icon.
      const pup = /^pup_carry/.test(carrying);
      // P6-011: the oath scroll shows its own icon.
      const scroll = p?.carryingItem === 'oath_scroll';
      const carryArt = carryIconId(carrying, p?.carryingItem);
      carryChip.append(hudChip(carryArt ? src.imageUrl(carryArt) : capsule ? src.imageUrl('icon_capsule') : pup ? src.imageUrl('icon_pup_carry') : scroll ? src.imageUrl('icon_oath_scroll') : null, capsule ? 'Capsule' : pup ? 'Pup' : carryName(carrying, p?.carryingItem), { cls: 'hud-carry-chip', alt: 'Carrying' }));
    }
    // P2-017: the dish buff waiting for (or used by) the next mission: the dish icon, its name and the grade.
    const buff = src.save.get().buff;
    const key = buff ? `${buff.dish}:${buff.grade}` : '';
    if (key !== buffKey) {
      buffKey = key;
      buffChip.replaceChildren();
      buffChip.title = buff ? buffText(buff.dish) : '';
      if (buff) buffChip.append(hudChip(src.imageUrl(`icon_dish_${buff.dish}`) ?? src.imageUrl('icon_buff'), `${dishName(buff.dish)} ${buff.grade}`, { cls: 'hud-buff-chip', alt: 'Dish buff' }));
    }
    // P5-067: the slot's gadget from the player (a mission's lent shield or Thread-Line), the save's only with no player.
    const live = src.gadget?.();
    const slot = src.loadoutLocked?.() ? null : live !== undefined ? live : equippedGadget(src.save.get().gadgets);
    // P7-174 (Anmol 2026-11-10): the Thread-Line's card shows only where it can be used: a hook or zip line in reach (the
    // Hook prompt), its line in flight, the rat on a line, or a tail hold's window. A short wall hold keeps it from flickering at the range edge.
    const onLine = p?.mode === 'swing' || p?.mode === 'zip';
    const nowMs = performance.now();
    if (p?.threadReach || onLine || src.tailHold?.()) threadUntil = nowMs + THREAD_CARD_HOLD_MS;
    const gadget = slot === 'thread_line' && nowMs > threadUntil ? null : slot;
    gadgetShown = gadget ?? null;
    const gk = gadget ? `${gadget}:${glyphs.promptKey}` : '';
    if (gk !== gadgetKey) {
      gadgetKey = gk;
      gadgetChip.replaceChildren();
      if (gadget) {
        const chip = hudChip(src.imageUrl(`icon_${gadget}`), unlockName(gadget), { cls: 'hud-gadget-chip', alt: 'Gadget' });
        // P5-012: the shield is held up with block (Q, LB), not pressed with the gadget button.
        chip.append(glyphEl(actionGlyph(glyphs.getBindings(), gadget === 'bottlecap_shield' ? 'block' : 'gadget', glyphs.promptDevice, glyphs.padFamily), 24));
        gadgetChip.append(chip);
      }
    }
    renderAlly();
    const th = src.loadoutLocked?.() ? null : (src.throwable?.() ?? null);
    const tk = th ? `${th.id}:${th.left}:${th.max}:${glyphs.promptKey}` : '';
    if (tk !== throwKey) {
      throwKey = tk;
      throwShown = th ? { ...th } : null;
      throwChip.replaceChildren();
      if (th) {
        const chip = hudChip(src.imageUrl(`icon_${th.id}`), unlockName(th.id), { cls: 'hud-throw-chip', alt: 'Throwable' });
        const n = el('b', 'hud-throw-n', `${th.left}`);
        n.setAttribute('aria-label', `${th.left} of ${th.max} left`);
        chip.append(n, glyphEl(actionGlyph(glyphs.getBindings(), 'throw', glyphs.promptDevice, glyphs.padFamily), 24));
        chip.classList.toggle('spent', th.left <= 0);
        throwChip.append(chip);
        if (!throwChip.isConnected) status.insertBefore(throwChip, pupChip);
      } else {
        throwChip.remove();
      }
    }
  }

  /** P5-023: the Ginko chip: rebuilt when her state, pips, commands or the prompt device change. */
  function renderAlly(): void {
    const a = src.ally?.() ?? null;
    const k = a ? `${a.state}:${a.pips}:${a.max}:${a.commands}:${a.order}:${glyphs.promptKey}` : '';
    if (k === allyKey) return;
    allyKey = k;
    allyShown = a ? { ...a } : null;
    if (!a) {
      allyChip.remove();
      return;
    }
    allyChip.replaceChildren();
    allyChip.dataset['state'] = a.state;
    const face = iconImg(src.imageUrl('portrait_ginko'), 44, 'Ginko');
    if (face) {
      face.classList.add('hud-ally-face');
      allyChip.append(face);
    }
    const body = el('div', 'hud-ally-body');
    const top = el('div', 'hud-ally-top');
    const pips = el('span', 'hud-ally-pips');
    pips.setAttribute('aria-label', `${a.pips} of ${a.max}`);
    for (let i = 0; i < a.max; i++) pips.append(el('i', i < a.pips ? 'on' : 'off'));
    top.append(el('span', 'hud-ally-name', 'Ginko'), pips);
    body.append(top, el('div', 'hud-ally-state', ALLY_WORDS[a.state] ?? a.state));
    if (a.commands) {
      const cmds = el('div', 'hud-ally-cmds');
      const cmd = (action: 'ally_hold' | 'ally_distract', word: string): HTMLElement => {
        const c = el('span', `hud-ally-cmd hud-ally-${action === 'ally_hold' ? 'hold' : 'distract'}`);
        c.append(glyphEl(actionGlyph(glyphs.getBindings(), action, glyphs.promptDevice, glyphs.padFamily), 22));
        // P7-214: the order the key gives, drawn (icon_ally_wait, icon_ally_follow); the word stays beside it.
        const art = action === 'ally_hold' ? iconImg(src.imageUrl(word === 'Follow' ? 'icon_ally_follow' : 'icon_ally_wait'), 22, '') : null;
        if (art) {
          art.classList.add('hud-ally-cmd-icon');
          c.append(art);
        }
        c.append(el('span', 'hud-ally-cmd-word', word));
        return c;
      };
      cmds.append(cmd('ally_hold', a.order === 'wait' ? 'Follow' : 'Wait'), cmd('ally_distract', 'Distract'));
      body.append(cmds);
    }
    allyChip.append(body);
    allyChip.setAttribute('aria-label', `Ginko: ${ALLY_WORDS[a.state] ?? a.state}, ${a.pips} of ${a.max}`);
    if (!allyChip.isConnected) status.append(allyChip);
  }

  /** One eye per AI within 12 m, on an ellipse around the screen centre at the direction of that AI. */
  function updateEyes(camera: THREE.Camera, feet: Vec3Tuple, w: number, h: number, skip: ReadonlySet<string> = new Set()): void {
    const cb = src.settings.access.colorblind;
    // P4-067: a rival fighting Haru shows its health pips over its head instead of a detection eye (one mark per rat).
    const near = nearbyEyes((demoAis ?? src.ais?.() ?? []).filter((a) => !skip.has(a.id)), feet);
    const lift = (k: EyeSource['kind']): number => (k === 'camera' || k === 'crow' ? 0 : k === 'rat' ? 0.1 : 1.0);
    const raw = near.map(({ ai }) => eyeAngle(projectToScreen(camera, [ai.pos[0], ai.pos[1] + lift(ai.kind), ai.pos[2]], w, h), w, h));
    const angles = spreadAngles(raw);
    const seen = new Set<string>();
    eyeState = near.map(({ ai, dist }, i) => {
      seen.add(ai.id);
      let widget = eyeWidgets.get(ai.id);
      if (!widget) {
        widget = createEye(ai.id, ai.kind === 'camera' ? { camera: true, cameraIcon: src.imageUrl('icon_cctv_eye') } : ai.kind === 'crow' ? { crow: true } : {});
        eyeWidgets.set(ai.id, widget);
        eyesLayer.append(widget.root);
      }
      const kind = eyeKind(ai.state, ai.meter);
      const angle = angles[i] ?? raw[i] ?? 0;
      const at = ringPoint(angle, w, h);
      // P2-115: an eye that would sit on the rat moves out along its direction from the screen centre until it is clear.
      if (ratRect) {
        const d = pushClear(rectAt(at.x, at.y, EYE_BOX[0], EYE_BOX[1]), ratRect, { x: Math.cos(angle), y: Math.sin(angle) });
        at.x = Math.min(w - EYE_BOX[0] / 2, Math.max(EYE_BOX[0] / 2, at.x + d.dx));
        at.y = Math.min(h - EYE_BOX[1] / 2, Math.max(EYE_BOX[1] / 2, at.y + d.dy));
      }
      // P5-029: nor on the boss (Gonzo). P7-178: nor on the objective marker (a crow's eye sat on M22's canopy marker).
      // The marker gets a small gap too, so a crow badge never sits on the lantern's top.
      const markerGap = markerBox ? { x0: markerBox.x0 - 8, y0: markerBox.y0 - 10, x1: markerBox.x1 + 8, y1: markerBox.y1 + 6 } : null;
      for (const box of [bossBox, markerGap]) {
        if (!box) continue;
        const d = pushClear(rectAt(at.x, at.y, EYE_BOX[0], EYE_BOX[1]), box, { x: Math.cos(angle), y: Math.sin(angle) });
        at.x = Math.min(w - EYE_BOX[0] / 2, Math.max(EYE_BOX[0] / 2, at.x + d.dx));
        at.y = Math.min(h - EYE_BOX[1] / 2, Math.max(EYE_BOX[1] / 2, at.y + d.dy));
      }
      // P7-437: nor on its own crow: a crow lined up in front of the lens (and diving) is in the picture, near the top of the
      // ring; the eye moves out along its direction, or in toward the centre when the edge stops it, until the bird is clear.
      if (ai.kind === 'crow') {
        const sp = projectToScreen(camera, ai.pos, w, h);
        if (sp.onScreen) {
          const up = projectToScreen(camera, [ai.pos[0], ai.pos[1] + 0.45, ai.pos[2]], w, h);
          const half = Math.max(18, Math.min(h * 0.3, Math.abs(up.y - sp.y)));
          const bird = { x0: sp.x - half * 1.2, y0: sp.y - half * 0.8, x1: sp.x + half * 1.2, y1: sp.y + half * 0.8 };
          // Out along its direction first, then to either side, then in; the first place clear of the bird and the rat wins.
          const c0 = Math.cos(angle);
          const s0 = Math.sin(angle);
          for (const dir of [{ x: c0, y: s0 }, { x: -s0, y: c0 }, { x: s0, y: -c0 }, { x: -c0, y: -s0 }]) {
            if (!rectsOverlap(rectAt(at.x, at.y, EYE_BOX[0], EYE_BOX[1]), bird)) break;
            const d = pushClear(rectAt(at.x, at.y, EYE_BOX[0], EYE_BOX[1]), bird, dir);
            const nx = Math.min(w - EYE_BOX[0] / 2, Math.max(EYE_BOX[0] / 2, at.x + d.dx));
            const ny = Math.min(h - EYE_BOX[1] / 2, Math.max(EYE_BOX[1] / 2, at.y + d.dy));
            const r = rectAt(nx, ny, EYE_BOX[0], EYE_BOX[1]);
            if (!rectsOverlap(r, bird) && !(ratRect && rectsOverlap(r, ratRect))) {
              at.x = nx;
              at.y = ny;
              break;
            }
          }
        }
      }
      const shown = kind !== 'unaware';
      const pulse = Math.min(1, Math.max(0, ai.pulse ?? 0));
      widget.set({ x: at.x, y: at.y, angle, kind, fill: ai.meter, colorblind: cb, shown, pulse });
      return { id: ai.id, ...(ai.kind ? { source: ai.kind } : {}), ...(pulse > 0 ? { pulse: Number(pulse.toFixed(2)) } : {}), kind, fill: Number(ai.meter.toFixed(2)), state: ai.state, dist: Number(dist.toFixed(1)), shown, angle: Number(angle.toFixed(2)), shape: eyeShape(kind, cb), color: eyeColor(kind, cb), x: Math.round(at.x), y: Math.round(at.y) };
    });
    for (const [id, widget] of eyeWidgets) {
      if (seen.has(id)) continue;
      widget.destroy();
      eyeWidgets.delete(id);
    }
  }

  /**
   * P7-178: the cover tags at the spots a mission marks (M22's taught crow dive). Only on screen spots in front of the camera;
   * a tag that would touch a panel, the rat, the marker, an eye or another tag stays hidden this frame.
   */
  function drawCoverTags(camera: THREE.Camera, w: number, h: number, on: boolean): void {
    const hk = hudScaleFor(w, h, coarse);
    const spots = on && src.settings.access.objectiveMarker ? (src.coverMarks?.() ?? []) : [];
    coverShown = [];
    if (spots.length > 0 && panelRects === null) panelRects = hudPanelRects();
    const taken: Rect[] = [...(spots.length > 0 ? (panelRects ?? []) : [])];
    if (ratRect) taken.push(ratRect);
    if (markerBox) taken.push(markerBox);
    for (const e of eyeState) if (e.shown) taken.push(rectAt(e.x, e.y, EYE_BOX[0], EYE_BOX[1]));
    for (let i = 0; i < coverTags.length; i++) {
      const t = coverTags[i];
      if (!t) continue;
      const spot = spots[i];
      const sp = spot ? projectToScreen(camera, [spot[0], spot[1] + 0.05, spot[2]], w, h) : null;
      const box = sp && !sp.behind ? rectAt(sp.x, sp.y - (COVER_BOX[1] / 2 + 4) * hk, COVER_BOX[0] * hk, COVER_BOX[1] * hk) : null;
      const inView = !!box && box.x0 >= 8 && box.x1 <= w - 8 && box.y0 >= 8 && box.y1 <= h - 8;
      if (!spot || !sp || !box || !inView || markerOpacity(box, taken, 4) === 0) {
        t.hidden = true;
        continue;
      }
      t.hidden = false;
      place(t, sp.x, sp.y, true);
      taken.push(box);
      coverShown.push({ at: [Number(spot[0].toFixed(2)), Number(spot[1].toFixed(2)), Number(spot[2].toFixed(2))], x: Math.round(sp.x), y: Math.round(sp.y) });
    }
  }

  /**
   * Screen rectangles of every HUD element that is drawn right now (P2-115 overlap rule): panels, chips, the light gem,
   * the prompt pill, the marker (not while faded), the stamina gauge and icon, the eyes and the toast.
   */
  function itemRects(): HudItemRect[] {
    const out: HudItemRect[] = [];
    const add = (name: string, e: Element | null | undefined): void => {
      if (!e || !e.isConnected) return;
      const he = e as HTMLElement;
      if (he.hidden || he.closest('[hidden]')) return;
      const cs = getComputedStyle(he);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return;
      const r = e.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) out.push({ name, rect: { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom } });
    };
    if (!active || root.classList.contains('hud-off') || root.closest('#hud-root.hud-hidden')) return out;
    add('tracker', tracker);
    add('optional', optRow);
    add('tail', tailMeter.el);
    add('watch', watchMeter.el);
    add('gas', gasRing.el);
    for (const c of status.classList.contains('away') ? [] : Array.from(status.children)) {
      if (c.classList.contains('fade') && !c.classList.contains('show')) continue;
      for (const chip of c.classList.contains('hud-chip') ? [c] : Array.from(c.children)) add(`chip:${chip.className}`, chip);
    }
    add('gem', gem);
    add('hiding', hideChip);
    add('toast', toast);
    add('save', saveMark.el);
    if (!prompt.hidden) add('prompt', prompt.firstElementChild);
    if (!marker.hidden && !markerFaded) add('marker', marker);
    if (!squeak.hidden) add('squeak', squeak);
    if (!bossPointer.hidden) add('bossPointer', bossPointer);
    if (!gustArrow.hidden) add('gustArrow', gustArrow);
    if (staminaGroup.style.display !== 'none') add('stamina', staminaGroup);
    if (staminaIcon && !staminaIcon.hidden) add('staminaIcon', staminaIcon);
    if (!healthRow.hidden) add('health', healthRow);
    coverTags.forEach((t, i) => {
      if (!t.hidden) add(`cover:${i}`, t);
    });
    out.push(...combat.rects());
    out.push(...lineStrip.rects());
    out.push(...bossBar.rects());
    for (const [id, wd] of eyeWidgets) if (eyeState.find((e) => e.id === id)?.shown) add(`eye:${id}`, wd.root);
    return out;
  }

  /** P7-347: the shift (CSS px, the `translate` property: never scaled) the touch layout gives the status chips. */
  let statusShift = { x: 0, y: 0 };
  function placeStatusTouch(w: number, h: number): void {
    const on = isPhoneHud(w, h) && document.body.classList.contains('touch-mode') && status.children.length > 0;
    const r = status.getBoundingClientRect();
    if (!on || r.width <= 0 || r.height <= 0) {
      if (statusShift.x !== 0 || statusShift.y !== 0) {
        statusShift = { x: 0, y: 0 };
        status.style.translate = '';
      }
      return;
    }
    const nat: Rect = { x0: r.left - statusShift.x, y0: r.top - statusShift.y, x1: r.right - statusShift.x, y1: r.bottom - statusShift.y };
    const strip = (combat.rects().find((q) => q.name === 'fight') ?? lineStrip.rects()[0])?.rect ?? null;
    const dy = 0;
    const moved: Rect = strip ? { x0: nat.x0 + (strip.x0 - 8 - nat.x1), y0: nat.y0, x1: strip.x0 - 8, y1: nat.y1 } : nat;
    const blockers: Rect[] = [];
    document.querySelectorAll<HTMLElement>('.touch-btn, .touch-pause').forEach((b) => {
      const q = b.getBoundingClientRect();
      if (q.width > 0 && q.height > 0) blockers.push({ x0: q.left, y0: q.top, x1: q.right, y1: q.bottom });
    });
    const dx = Math.round(moved.x1 - nat.x1 + clearLeftOf(moved, blockers, 8, 0));
    if (dx !== statusShift.x || dy !== statusShift.y) {
      statusShift = { x: dx, y: dy };
      status.style.translate = `${dx}px ${dy}px`;
    }
  }

  /** P4-083: what the save mark keeps clear of. */
  function saveAvoid(): Rect[] {
    const out: Rect[] = [];
    const box = (e: Element | null | undefined): void => {
      if (!e || !e.isConnected || (e as HTMLElement).hidden || (e as HTMLElement).closest('[hidden]')) return;
      const r = e.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) out.push({ x0: r.left, y0: r.top, x1: r.right, y1: r.bottom });
    };
    box(document.querySelector('.subtitle-box'));
    if (!prompt.hidden) box(prompt.firstElementChild);
    if (!healthRow.hidden) box(healthRow);
    for (const it of combat.rects()) out.push(it.rect);
    for (const it of lineStrip.rects()) out.push(it.rect);
    // P7-007: the touch buttons at the bottom right: the mark goes up above the cluster.
    out.push(...touchButtonRects());
    if (ratRect) out.push(ratRect);
    return out;
  }

  /** P3-006: the pips row under the stamina gauge's slot beside the rat (the slot is used even while the gauge is hidden). */
  function updateHealth(hp: { pips: number; max: number; fight?: boolean } | null, w: number, h: number): void {
    const show = !!hp && !!ratRect && hp.max > 0 && (hp.pips < hp.max || hp.fight === true);
    healthRow.hidden = !show;
    if (!show || !hp || !ratRect) {
      healthShown = null;
      return;
    }
    if (pipEls.length !== hp.max) {
      healthRow.replaceChildren();
      pipEls = Array.from({ length: hp.max }, () => healthRow.appendChild(el('i', 'hud-pip')));
    }
    const now = performance.now();
    const blink = now - pipLostAt < PIP_LOST_MS;
    pipEls.forEach((e, i) => {
      e.classList.toggle('on', i < hp.pips);
      e.classList.toggle('lost', blink && i === pipLostIndex);
    });
    healthRow.classList.toggle('empty', hp.pips <= 0);
    healthRow.classList.toggle('cb', src.settings.access.colorblind);
    healthRow.setAttribute('aria-label', `Health ${hp.pips} of ${hp.max}`);
    healthRow.dataset['pips'] = String(hp.pips);
    const pw = hp.max * PIP + (hp.max - 1) * PIP_GAP + PIPS_PAD[0] * 2;
    const ph = PIP + PIPS_PAD[1] * 2;
    const slot = gaugeAt ?? besideRat(ratRect, GAUGE_BOX, GAUGE_BOX, w, h, (gaugeSide = awaySide(ratRect, w, gaugeSide)), RAT_GAP);
    let at = pipsBeside(ratRect, slot, GAUGE_BOX, pw, ph, w, h);
    // P5-029: never on the boss: with Gonzo where the pips (or the stamina gauge over them) would go, the slot goes round
    // the rat (the other side, above, below) to the first place clear of him, the gauge with it.
    const boss = bossBox;
    const onBoss = (q: Rect): boolean => boss !== null && ratOverlaps(boss, [{ name: 'p', rect: q }]).length > 0;
    if (boss && (onBoss(rectAt(at.x, at.y, pw, ph)) || (gaugeAt !== null && onBoss(rectAt(gaugeAt.x, gaugeAt.y, GAUGE_BOX, GAUGE_BOX))))) {
      const r = ratRect;
      const cx = (r.x0 + r.x1) / 2;
      const half = GAUGE_BOX / 2 + RAT_GAP;
      // Last: out past Gonzo's box on the side of the rat away from him.
      const away: RatSide = (boss.x0 + boss.x1) / 2 > cx ? 'left' : 'right';
      const far = { x: away === 'left' ? Math.min(r.x0, boss.x0) - RAT_GAP - GAUGE_BOX / 2 : Math.max(r.x1, boss.x1) + RAT_GAP + GAUGE_BOX / 2, y: besideRat(r, GAUGE_BOX, GAUGE_BOX, w, h, away, RAT_GAP).y, side: away };
      const cands = [besideRat(r, GAUGE_BOX, GAUGE_BOX, w, h, 'left', RAT_GAP), besideRat(r, GAUGE_BOX, GAUGE_BOX, w, h, 'right', RAT_GAP), { x: cx, y: r.y0 - half, side: 'above' as const }, { x: cx, y: r.y1 + half, side: 'below' as const }, ...(far.x - GAUGE_BOX / 2 >= 12 && far.x + GAUGE_BOX / 2 <= w - 12 ? [far] : [])];
      for (const c of cands) {
        if (c.y - GAUGE_BOX / 2 < 12 || c.y + GAUGE_BOX / 2 > h - 12) continue;
        const a2 = pipsBeside(r, c, GAUGE_BOX, pw, ph, w, h);
        if (onBoss(rectAt(a2.x, a2.y, pw, ph)) || (gaugeAt !== null && onBoss(rectAt(c.x, c.y, GAUGE_BOX, GAUGE_BOX)))) continue;
        at = a2;
        if (gaugeAt !== null) {
          gaugeAt = c;
          if (c.side === 'left' || c.side === 'right') gaugeSide = c.side;
          staminaGroup.setAttribute('transform', `translate(${c.x.toFixed(1)} ${c.y.toFixed(1)})`);
          if (staminaIcon) place(staminaIcon, c.x - GAUGE_ICON / 2, c.y - GAUGE_ICON / 2);
        }
        break;
      }
    }
    place(healthRow, at.x - pw / 2, at.y - ph / 2);
    healthShown = { pips: hp.pips, max: hp.max, at: { x: Math.round(at.x), y: Math.round(at.y) } };
  }

  function update(dt: number): void {
    frame++;
    toast.hidden = !toastShows(toastClock, performance.now(), src.simTime ? src.simTime() : null, toastHold);
    // The floor noise ring lives in the world: it goes with the HUD (menus, results, debug.hud(false) for sequences).
    const hudHidden = !!root.closest('#hud-root.hud-hidden');
    if (!active || hudHidden) {
      src.noiseRing?.(null);
      src.goalRing?.(null);
      src.targetRing?.(null);
      targetShown = null;
      combat.hide();
      lineStrip.hide();
      bossBar.update(null, { w: 0, h: 0, ratRect: null, card: null, status: null, dt: 0 });
      tailCard.update(null, { w: 0, h: 0, keepOff: [], bottom: null });
      noiseShown = { ring: false, level: 0, pulse: null };
      if (!active) return;
    }
    const cam = src.camera();
    const p = src.player();
    const w = root.clientWidth || window.innerWidth;
    const h = root.clientHeight || window.innerHeight;
    // P7-251: the HUD scale (`--hud-k`): the world parts' boxes grow with their CSS `scale`.
    const hk = hudScaleFor(w, h, coarse);
    // P4-083: the save mark in the bottom right corner, moved up out of the way of the subtitle box, the fight strip, the
    // prompt pill, the health pips and the rat (last frame's boxes).
    const held = saveQueue.tick(performance.now());
    if (held) checkpointSaved(held.n, held.total);
    // P7-335: on a phone the next waiting notice shows once nothing is up.
    if (notices.length > 0) {
      const nx = notices.next(noticeUp());
      if (nx?.kind === 'toast') drawToast(nx.text, nx.ms, nx.opts);
      else if (nx) drawSave(nx.n, nx.total);
    }
    // P7-335: the scaled save mark keeps its corner (its box is offsetWidth x the HUD scale on a phone or tablet).
    // P7-196: the text size grows it everywhere (`saveMarkScale`).
    if (!saveMark.el.hidden) saveMark.update({ w, h, k: saveMarkScale(w, h, coarse) }, saveAvoid(), toastHold);
    const key = glyphs.promptKey;
    if (frame % 6 === 0 || facts === null) {
      facts = src.facts();
      renderTracker(facts);
      renderOptional(facts, p);
      renderStatus(p);
    } else if (key !== hintKeyDrawn) drawHint(wantedHint);
    foldHint();
    // P5-053: the optional row sits 6 px under the tracker. P4-013: the tail meter sits 10 px under them (in the tracker's
    // place when the tracker is hidden).
    if (!optRow.hidden) {
      const top = tracker.getBoundingClientRect().bottom - root.getBoundingClientRect().top + 6;
      if (optRow.style.top !== `${top}px`) optRow.style.top = `${top}px`;
    }
    {
      const t = p ? (src.tail?.() ?? null) : null;
      let top = 16;
      if (t && !optRow.hidden) top = optRow.getBoundingClientRect().bottom - root.getBoundingClientRect().top + 10;
      else if (t && !tracker.hidden) top = tracker.getBoundingClientRect().bottom - root.getBoundingClientRect().top + 10;
      else if (t) top = tracker.offsetTop || 16;
      tailMeter.update(t, top);
      // P5-074: the watch meter takes the same slot, 10 px under the tail meter when both show.
      const wt = p ? (src.watch?.() ?? null) : null;
      let wtop = top;
      if (wt && t) wtop = tailMeter.el.getBoundingClientRect().bottom - root.getBoundingClientRect().top + 10;
      else if (wt && !optRow.hidden) wtop = optRow.getBoundingClientRect().bottom - root.getBoundingClientRect().top + 10;
      else if (wt && !tracker.hidden) wtop = tracker.getBoundingClientRect().bottom - root.getBoundingClientRect().top + 10;
      else if (wt) wtop = tracker.offsetTop || 16;
      // P5-075: on a short screen (a phone on its side) the left stack runs into the subtitles: the meter goes right, under
      // the status chips (the carry), unless the tail meter holds the left slot above it.
      const right = !!wt && !t && h < SHORT_HUD_H;
      if (right) wtop = (status.hidden ? 16 : status.getBoundingClientRect().bottom - root.getBoundingClientRect().top + 10);
      watchMeter.el.dataset['side'] = right ? 'right' : '';
      watchMeter.update(wt, wtop);
      watchMeter.el.dataset['cb'] = src.settings.access.colorblind ? '1' : '';
      // P6-014: the gas ring takes the next place down the left stack (or the right side on a short screen, as the watch).
      const gs = p ? (src.gas?.() ?? null) : null;
      let gtop = top;
      const below = (e: Element): number => e.getBoundingClientRect().bottom - root.getBoundingClientRect().top + 10;
      if (gs && wt && !right) gtop = below(watchMeter.el);
      else if (gs && t) gtop = below(tailMeter.el);
      else if (gs && !optRow.hidden) gtop = below(optRow);
      else if (gs && !tracker.hidden) gtop = below(tracker);
      else if (gs) gtop = tracker.offsetTop || 16;
      const gright = !!gs && !t && !wt && h < SHORT_HUD_H;
      if (gright) gtop = status.hidden ? 16 : status.getBoundingClientRect().bottom - root.getBoundingClientRect().top + 10;
      gasRing.el.dataset['side'] = gright ? 'right' : '';
      gasRing.update(gs, gtop);
      gasRing.el.dataset['cb'] = src.settings.access.colorblind ? '1' : '';
    }
    // Everything below needs a rat and a camera (the art bench and the rat lab have neither).
    const visible = !!p && !!cam;
    // P5-097: no light gem in a boss fight (stealth plays no part there: its darkest step read wrong in the lit arena).
    gem.hidden = !visible || (src.boss?.() ?? null) !== null;
    status.hidden = !visible;
    hideChip.hidden = !visible || (p as HudPlayer).hidden !== true;
    world.style.display = visible ? '' : 'none';
    if (!visible) {
      src.noiseRing?.(null);
      src.goalRing?.(null);
      src.targetRing?.(null);
      targetShown = null;
      combat.hide();
      lineStrip.hide();
      noiseShown = { ring: false, level: 0, pulse: null };
      ratRect = null;
      hideChip.hidden = true;
      healthRow.hidden = true;
      healthShown = null;
      marker.hidden = true;
      for (const x of extraMarkers) x.el.hidden = true;
      extrasShown = [];
      for (const t of coverTags) t.hidden = true;
      coverShown = [];
      markerBox = null;
      squeak.hidden = true;
      bossPointer.hidden = true;
      bossPointerShown = null;
      gustArrow.hidden = true;
      gustArrowShown = null;
      prompt.hidden = true;
      tracker.hidden = tracker.hidden || demo === null;
      optRow.hidden = true;
      eyeState = [];
      for (const wd of eyeWidgets.values()) wd.destroy();
      eyeWidgets.clear();
      return;
    }
    const camera = cam as THREE.Camera;
    camera.updateMatrixWorld();
    const feet = (p as HudPlayer).pos;
    const centre = projectToScreen(camera, [feet[0], feet[1] + 0.05, feet[2]], w, h);
    // P2-115: the rat's real screen box; nothing of the HUD may cover it. Without one (a faded rat) a small box round the centre.
    const box = src.ratBox?.() ?? null;
    ratRect = box ?? (centre.onScreen ? rectAt(centre.x, centre.y, 70, 60) : null);
    // P5-029: Gonzo's screen box (the rat box's corners at his scale): the strip, the rivals' pips, the bar, the stamina
    // gauge and the pops keep off him.
    const bossNow = src.boss?.() ?? null;
    let bossRect: Rect | null = null;
    if (bossNow?.feet) {
      const sc = bossNow.scale ?? 1;
      const f = bossNow.feet;
      let behind = false;
      const r = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      for (const c of ratBoxCorners([0, 0, 0], bossNow.yaw ?? 0)) {
        const q = projectToScreen(camera, [f[0] + c[0] * sc, f[1] + c[1] * sc, f[2] + c[2] * sc], w, h);
        behind = behind || q.behind;
        r.x0 = Math.min(r.x0, q.x);
        r.y0 = Math.min(r.y0, q.y);
        r.x1 = Math.max(r.x1, q.x);
        r.y1 = Math.max(r.y1, q.y);
      }
      bossRect = behind ? null : r;
    }
    bossBox = bossRect;
    // P5-029: the status chips (the gadget chip, top right) fade off Gonzo standing under them (as the strip and the bar do).
    // P6-059: and off the rat: a staged shot (the tail hold's window) can have him anywhere on the screen.
    {
      const under = [bossRect, ratRect].filter((r): r is Rect => r !== null);
      const away = under.length > 0 && Array.from(status.children).some((c) => {
        const q = (c as HTMLElement).getBoundingClientRect();
        const rect = { x0: q.left, y0: q.top, x1: q.right, y1: q.bottom };
        return q.width > 0 && q.height > 0 && under.some((r) => ratOverlaps(r, [{ name: 'chip', rect }]).length > 0);
      });
      status.classList.toggle('away', away);
    }

    // Light gem: four steps from the player's light sample (hysteresis keeps it from flickering at an edge).
    const light = lightOverride ?? src.lightLevel?.() ?? 0.5;
    gemStepNow = gemStep(light, gemStepNow);
    gem.style.setProperty('--gem', gemColor(light, gemStepNow));
    gem.dataset['light'] = light.toFixed(2);
    // P2-065: cats see in the dark (light floor 0.35): while one has the rat in sight the gem says so, a cat eye mark on it.
    const cat = catOverride ?? src.catSees?.() ?? false;
    const label = cat ? GEM_CAT_LABEL : (GEM_STEPS[gemStepNow]?.name ?? '');
    if (gem.dataset['step'] !== String(gemStepNow) || gemLabel.textContent !== label) {
      gem.dataset['step'] = String(gemStepNow);
      gemLabel.textContent = label;
      pips.forEach((p, i) => p.classList.toggle('on', i <= gemStepNow));
    }
    gem.classList.toggle('hud-gem-cat', cat);
    gem.dataset['cat'] = cat ? '1' : '0';

    // Noise ring on the floor under the rat (drawn in the world, depth tested): standing level plus a pulse for loud sounds.
    noiseLevel = decayNoise(noiseLevel, noiseEmit, dt);
    noiseEmit = null;
    pulse.age += dt;
    const showNoise = noiseLevel > 0.12;
    const pulseOn = pulse.age < 0.45;
    noiseShown = { ring: showNoise, level: noiseLevel, pulse: pulseOn ? pulse.r : null };
    // P7-329: a hidden HUD (debug.hud(false) for stills) keeps the ring off: the update runs on while hidden and used to
    // lay the cyan ring back under the rat's feet after any step's noise (the thin teal ring in HUD-off look shots).
    src.noiseRing?.(
      (showNoise || pulseOn) && !hudHidden
        ? { pos: feet, level: noiseLevel, opacity: showNoise ? Math.min(1, 0.3 + noiseLevel * 0.35) : 0, pulse: pulseOn ? { meters: pulse.r, k: pulse.age / 0.45 } : null }
        : null,
    );

    // Stamina arc around the rat while it is not full.
    // P4-100: a lunge's cost shows for COST_MS of sim time (the stamina it marks drains on the sim), not wall time.
    const simNow = src.simTime?.() ?? null;
    const costDt = simNow !== null && costSimLast !== null ? Math.max(0, simNow - costSimLast) : dt;
    costSimLast = simNow;
    costT = Math.max(0, costT - costDt);
    const target = ((p as HudPlayer).stamina ?? 1) / Math.max(0.01, (p as HudPlayer).staminaMax ?? 1);
    stamina += (target - stamina) * Math.min(1, dt * 14);
    exhaustedFlash = Math.max(0, exhaustedFlash - dt * 1.6);
    const showStamina = (stamina < 0.995 || (p as HudPlayer).exhausted === true) && !!ratRect;
    staminaGroup.style.display = showStamina ? '' : 'none';
    if (staminaIcon) staminaIcon.hidden = !showStamina;
    // P7-214: swimming drains the same arc: the swimmer (icon_swim_stamina) stands in for the plain stamina icon.
    if (staminaIcon && swimIconUrl) {
      const swimming = (p as HudPlayer).mode === 'swim';
      if (swimming !== staminaSwim) {
        staminaSwim = swimming;
        staminaIcon.src = swimming ? swimIconUrl : (staminaUrl ?? staminaIcon.src);
      }
    }
    gaugeAt = null;
    if (showStamina && ratRect) {
      // P2-115: a small gauge BESIDE the rat, on the side away from the screen's centre line (kept while the rat is near
      // the middle), clamped on screen; it moves to the other side or above when the edge pushes it onto the rat.
      gaugeSide = awaySide(ratRect, w, gaugeSide);
      gaugeAt = besideRat(ratRect, GAUGE_BOX, GAUGE_BOX, w, h, gaugeSide, RAT_GAP);
      // P5-029: never on the boss: the other side when Gonzo stands where the gauge (and the pips under it) would go.
      const onBoss = (q: { x: number; y: number }): boolean => bossRect !== null && ratOverlaps(bossRect, [{ name: 'g', rect: rectAt(q.x, q.y, GAUGE_BOX, GAUGE_BOX * 2) }]).length > 0;
      if (onBoss(gaugeAt)) {
        const other: RatSide = gaugeSide === 'left' ? 'right' : 'left';
        const alt = besideRat(ratRect, GAUGE_BOX, GAUGE_BOX, w, h, other, RAT_GAP);
        const cx = (ratRect.x0 + ratRect.x1) / 2;
        const half = GAUGE_BOX / 2 + RAT_GAP;
        const above = { x: cx, y: ratRect.y0 - half - GAUGE_BOX / 2, side: 'above' as const };
        const below = { x: cx, y: ratRect.y1 + half, side: 'below' as const };
        // Last: out past Gonzo's box on the side of the rat away from him.
        const bb = bossRect as Rect;
        const awaySide: RatSide = (bb.x0 + bb.x1) / 2 > cx ? 'left' : 'right';
        const far = { x: awaySide === 'left' ? Math.min(ratRect.x0, bb.x0) - RAT_GAP - GAUGE_BOX / 2 : Math.max(ratRect.x1, bb.x1) + RAT_GAP + GAUGE_BOX / 2, y: gaugeAt.y, side: awaySide };
        const ok = [alt, above, below, far].find((q) => !onBoss(q) && q.y - GAUGE_BOX / 2 >= 12 && q.y + GAUGE_BOX * 1.5 <= h - 12 && q.x - GAUGE_BOX / 2 >= 12 && q.x + GAUGE_BOX / 2 <= w - 12);
        if (ok) {
          if (ok === alt) gaugeSide = other;
          else if (ok === far) gaugeSide = awaySide;
          gaugeAt = ok;
        }
      }
      staminaGroup.setAttribute('transform', `translate(${gaugeAt.x.toFixed(1)} ${gaugeAt.y.toFixed(1)})`);
      const { dasharray } = arcDash(GAUGE_R, stamina);
      staminaArc.setAttribute('stroke-dasharray', dasharray);
      // P4-067: a lunge's cost: the share it took, red under the arc, fading as it drains.
      costShown = costT > 0 && costGhost > stamina + 0.005 ? Number(costGhost.toFixed(3)) : null;
      staminaCost.style.display = costShown === null ? 'none' : '';
      if (costShown !== null) {
        staminaCost.setAttribute('stroke-dasharray', arcDash(GAUGE_R, costShown).dasharray);
        staminaCost.style.opacity = Math.min(1, (costT * 1000) / (COST_MS * 0.5)).toFixed(2);
      } else costGhost = 0;
      staminaGroup.classList.toggle('exhausted', (p as HudPlayer).exhausted === true);
      staminaGroup.classList.toggle('low', stamina < 0.3);
      if (staminaIcon) place(staminaIcon, gaugeAt.x - GAUGE_ICON / 2, gaugeAt.y - GAUGE_ICON / 2);
    }
    updateHealth((p as HudPlayer).health ?? null, w, h);

    // Interact prompt in world space, above the focused spot; "Drop" over the rat while carrying with nothing else in reach.
    const carrying = (p as HudPlayer).carrying ?? null;
    let promptAt: { x: number; y: number } | null = null;
    let verb = '';
    let action: 'interact' | 'gnaw' | 'gadget' | 'jump' | 'attack' = 'interact';
    if (focus) {
      action = focus.action;
      const pt = projectToScreen(camera, [focus.pos[0], focus.pos[1] + 0.07, focus.pos[2]], w, h);
      if (pt.onScreen) promptAt = pt;
      // P3-017: a Thread-Line hook is often over the top of the frame: its prompt sits on the screen's edge toward it.
      else if (focus.action === 'gadget' && !pt.behind) {
        const e = clampToEdge(pt, w, h, PROMPT_EDGE * hk);
        promptAt = { x: e.x, y: Math.max(e.y, PROMPT_EDGE * hk) };
      }
      verb = focus.verb;
    } else if (carrying && (p as HudPlayer).canDrop !== false && ratRect) {
      // "Drop" sits just above the rat's box, never on it.
      promptAt = { x: (ratRect.x0 + ratRect.x1) / 2, y: ratRect.y0 - RAT_GAP };
      verb = 'Drop';
    }
    prompt.hidden = !promptAt;
    promptShown = promptAt ? { action, verb } : null;
    if (promptAt) {
      const promptIcon = promptIconId(focus?.id ?? null, verb);
      if (verb !== prompt.dataset['verb'] || action !== prompt.dataset['action'] || key !== promptKeyDrawn || (promptIcon ?? '') !== (prompt.dataset['icon'] ?? '')) {
        prompt.dataset['icon'] = promptIcon ?? '';
        prompt.dataset['verb'] = verb;
        prompt.dataset['action'] = action;
        promptKeyDrawn = key;
        promptDevice = glyphs.promptDevice;
        promptGlyph = actionGlyph(glyphs.getBindings(), action, promptDevice, glyphs.padFamily);
        promptLabel = `${promptGlyph.label} ${verb}`;
        promptSerial = src.inputSerial?.() ?? -1;
        prompt.replaceChildren(promptPill(promptGlyph, verb, promptIcon ? src.imageUrl(promptIcon) : null));
      }
      // P2-115: a prompt whose spot is on the rat (a hide spot the rat stands in) is lifted above the rat's box, or put
      // under it when there is no room above.
      promptLifted = false;
      const pill = prompt.firstElementChild as HTMLElement | null;
      const pw = (pill?.offsetWidth ?? 150) * hk;
      const ph = (pill?.offsetHeight ?? 42) * hk;
      const pillRect = (x: number, y: number): Rect => ({ x0: x - pw / 2, y0: y - 6 - ph, x1: x + pw / 2, y1: y - 6 });
      if (ratRect && ratOverlaps(ratRect, [{ name: 'prompt', rect: pillRect(promptAt.x, promptAt.y) }]).length > 0) {
        promptLifted = true;
        const up = ratRect.y0 - RAT_GAP + 6;
        promptAt = up - ph > 8 ? { x: promptAt.x, y: up } : { x: promptAt.x, y: ratRect.y1 + RAT_GAP + ph + 6 };
      }
      // P4-080: never over a HUD panel's text (a hook's edge prompt at the top ran over the objective card): to the nearest
      // clear side of the objective card, the chips, the subtitles, the toast, keeping off the rat.
      if (frame % 3 === 0 || panelRects === null) panelRects = hudPanelRects();
      const keepOff: Rect[] = [...panelRects];
      if (!toast.hidden) {
        const r = toast.getBoundingClientRect();
        if (r.width > 0) keepOff.push({ x0: r.left, y0: r.top, x1: r.right, y1: r.bottom });
      }
      if (ratRect) keepOff.push(ratRect);
      promptAt = pillClear(promptAt, pw, ph, keepOff, w, h);
      place(prompt, promptAt.x, promptAt.y);
    }
    // P4-004: a delicate gnawable's two bar meter (progress, tear) on its Gnaw prompt.
    const gm = (p as HudPlayer).gnawMeter ?? null;
    gnawMeterShown = drawGnawMeter(prompt.hidden ? null : (prompt.firstElementChild as HTMLElement | null), gm && action === 'gnaw' && focus?.id === `gnaw:${gm.id}` ? gm : null, src.imageUrl('icon_slow_gnaw'));
    // P6-051: a plain gnawable's ring on the key of its prompt, also after letting go (the progress keeps).
    const gr = (p as HudPlayer).gnawRing ?? null;
    chewRingShown = drawChewRing(prompt.hidden ? null : (prompt.firstElementChild as HTMLElement | null), gr && action === 'gnaw' && focus?.id === `gnaw:${gr.id}` ? gr : null);
    // P5-028: a hold to use (a valve wheel) fills a bar on its prompt while interact is held.
    const hd = (p as HudPlayer).hold ?? null;
    holdMeterShown = drawHoldMeter(prompt.hidden ? null : (prompt.firstElementChild as HTMLElement | null), hd && focus?.id === hd.id ? hd.k : null);

    // Objective marker (can be turned off in the settings).
    const free = demo || facts?.id ? null : (src.freeTarget?.() ?? null);
    const tgt = demo?.target ?? src.objectiveTarget() ?? free;
    // P5-041: in 3D (a scrap up on a shelf keeps its marker for a rat under the shelf).
    const tgtDist = tgt ? markerDistance(feet, tgt) : 0;
    // P4-067: a marker on a rival Haru fights (M17's "Beat the Dobu-kai rat") gives way to its pips and the target ring.
    const fh = src.fight?.() ?? null;
    const onFoe = !!tgt && !!fh?.on && fh.foes.some((f) => Math.hypot(f.pos[0] - tgt[0], f.pos[2] - tgt[2]) < 0.8);
    // The marker steps aside once the rat is on the spot (the prompt takes over).
    const markerOn = src.settings.access.objectiveMarker && !!tgt && (!tracker.hidden || free !== null) && tgtDist > MARKER_HOLD_M && !onFoe;
    marker.hidden = !markerOn;
    markerBox = null;
    if (!markerOn) markerFaded = false;
    markerSlid = false;
    if (markerOn && markerImg) {
      const want = (!demo && facts?.objective?.markerIcon) || 'icon_objective';
      if (want !== markerIcon) {
        const url = src.imageUrl(want);
        markerIcon = url ? want : 'icon_objective';
        const use = url ?? src.imageUrl('icon_objective');
        if (use) markerImg.src = use;
      }
      marker.classList.toggle('themed', markerIcon !== 'icon_objective');
    }
    if (markerOn && tgt) {
      const above = projectToScreen(camera, [tgt[0], tgt[1] + 0.12, tgt[2]], w, h);
      const m = clampToEdge(above, w, h, 44 * hk);
      // The prompt sits on the same spot when the rat is there: lift the marker clear of it.
      if (promptAt && !m.clamped && Math.abs(m.x - promptAt.x) < 110 * hk && Math.abs(m.y - promptAt.y) < 90 * hk) m.y = Math.max(60 * hk, promptAt.y - 78 * hk);
      // Never over a HUD panel (objective panel, chips, light gem, prompt, subtitle box). An on screen marker fades while its
      // rectangle touches one; an edge marker slides along the border to the nearest free spot and keeps pointing at the target.
      if (frame % 3 === 0 || panelRects === null) panelRects = hudPanelRects();
      const rects = promptAt ? [...panelRects, { x0: promptAt.x - 90 * hk, y0: promptAt.y - 50 * hk, x1: promptAt.x + 90 * hk, y1: promptAt.y }] : [...panelRects];
      // P2-115: the rat counts as a panel too (an on screen marker over the rat fades, an edge marker slides past it).
      if (ratRect) rects.push(ratRect);
      // P5-108: so does Gonzo in his fight (M40's phase 3 marker on valve B faded over Haru but sat on him by the wheel).
      if (bossBox) rects.push(bossBox);
      if (m.clamped) {
        const slid = slideAlongBorder({ x: m.x, y: m.y }, rects, w, h, 44 * hk, { k: hk });
        if (slid) {
          markerSlid = slid.moved;
          m.x = slid.x;
          m.y = slid.y;
        }
        markerFaded = slid === null;
      } else markerFaded = markerOpacity(markerRect(m.x, m.y, false, markerIcon !== 'icon_objective', hk), rects) === 0;
      place(marker, m.x, m.y, true);
      marker.classList.toggle('edge', m.clamped);
      marker.classList.toggle('faded', markerFaded);
      if (!markerFaded) markerBox = markerRect(m.x, m.y, m.clamped, markerIcon !== 'icon_objective', hk);
      markerArrow.style.transform = `rotate(${m.angle.toFixed(3)}rad)`;
      markerDist.textContent = `${tgtDist.toFixed(1)} m`;
    }
    // P5-015: the extra markers (a choice of entrances, the other step of an either-order pair), only with a mission's tracker up.
    const marks = src.settings.access.objectiveMarker && !tracker.hidden && !demo && facts?.id ? (src.objectiveMarks?.() ?? []) : [];
    extrasShown = [];
    for (let i = 0; i < extraMarkers.length; i++) {
      const x = extraMarkers[i];
      if (!x) continue;
      const t = marks[i];
      const dist = t ? markerDistance(feet, t) : 0;
      const on = !!t && src.settings.access.objectiveMarker && !tracker.hidden && dist > MARKER_HOLD_M;
      x.el.hidden = !on;
      if (!on || !t) {
        x.faded = false;
        continue;
      }
      const m = clampToEdge(projectToScreen(camera, [t[0], t[1] + 0.12, t[2]], w, h), w, h, 44 * hk);
      if (panelRects === null) panelRects = hudPanelRects();
      const rects = ratRect ? [...panelRects, ratRect] : [...panelRects];
      if (m.clamped) {
        const slid = slideAlongBorder({ x: m.x, y: m.y }, rects, w, h, 44 * hk, { k: hk });
        if (slid) {
          m.x = slid.x;
          m.y = slid.y;
        }
        x.faded = slid === null;
      } else x.faded = markerOpacity(markerRect(m.x, m.y, false, false, hk), rects) === 0;
      place(x.el, m.x, m.y, true);
      x.el.classList.toggle('edge', m.clamped);
      x.el.classList.toggle('faded', x.faded);
      x.arrow.style.transform = `rotate(${m.angle.toFixed(3)}rad)`;
      x.dist.textContent = `${dist.toFixed(1)} m`;
      extrasShown.push({ at: [Number(t[0].toFixed(2)), Number(t[1].toFixed(2)), Number(t[2].toFixed(2))], x: Math.round(m.x), y: Math.round(m.y), edge: m.clamped, faded: x.faded });
    }
    // P4-057: the ground ring at the objective's spot (missions and demo objectives; it stays while the rat stands in it).
    // P6-051: not while the teeth work or a rescue's release plays: the ring lay over the very thing she chews.
    const ringOn = src.settings.access.objectiveMarker && !!tgt && free === null && !tracker.hidden && !onFoe && (p as HudPlayer).chewing !== true;
    const goal = !ringOn || !tgt ? null : demo ? { pos: tgt, radius: 0.25 } : (src.objectiveGoal?.() ?? { pos: tgt, radius: 0.25 });
    src.goalRing?.(goal);
    goalShown = goal ? { pos: [Number(goal.pos[0].toFixed(2)), Number(goal.pos[1].toFixed(2)), Number(goal.pos[2].toFixed(2))], radius: Number(goal.radius.toFixed(3)) } : null;

    // P4-067: the fight layer (the control strip, the rivals' pips, the pops) and the target ring under the locked rat.
    // P4-082: any rival with pips over it (hunting Haru within `FIGHT_HUD.show` m) has no eye too, not only once the fight is on.
    updateEyes(camera, feet, w, h, new Set(fh ? fh.foes.map((f) => f.id) : []));
    drawCoverTags(camera, w, h, !demo && !!facts?.id && !tracker.hidden);
    {
      const nowMs = performance.now();
      if (lesson && nowMs >= lesson.until) lesson = null;
      const hiddenRat = (p as HudPlayer).hidden === true;
      const rectOf = (e: HTMLElement): Rect | null => {
        if (e.hidden) return null;
        const q = e.getBoundingClientRect();
        return q.width > 0 && q.height > 0 ? { x0: q.left, y0: q.top, x1: q.right, y1: q.bottom } : null;
      };
      // P7-347: on a phone in touch mode the chips sit in the top row beside the pause button; with the fight strip up they sit
      // left of it, and left of any touch button they would still cover.
      placeStatusTouch(w, h);
      // P7-196: the resting stick (a dim ring that only shows where the thumb goes; it jumps to the thumb) steps out of sight
      // while a tall step card (a big text size) runs over it, so the two never draw over each other.
      {
        const stick = document.querySelector<HTMLElement>('.touch-stick');
        if (stick) {
          const card = rectOf(tracker);
          const rest = stick.classList.contains('active') ? null : rectOf(stick);
          stick.classList.toggle('under-hud', !!card && !!rest && rectsOverlap(card, rest, 2));
        }
      }
      // (the line strip owns the top right on a phone in touch mode: the chips move left of it, so it keeps off the objective card only)
      const touchPhone = isPhoneHud(w, h) && document.body.classList.contains('touch-mode');
      const statusRects = Array.from(status.children).map((c) => rectOf(c as HTMLElement)).filter((r): r is Rect => r !== null);
      // P5-098: the rivals' pips keep off the status chips and the boss bar (last frame's box) as well.
      const pipPanels = bossNow ? [...statusRects, ...bossBar.rects().map((q) => q.rect)] : statusRects;
      combat.update(fh, { camera, w, h, ratRect, bossRect, panels: pipPanels, hidden: hiddenRat, lesson: lesson?.row ?? null, now: popNow() });
      lineStrip.update({ w, h, ratRect, mode: (p as HudPlayer).mode ?? null, fight: (fh?.on ?? false) || lesson !== null, top: (statusRects.length > 0 ? Math.max(...statusRects.map((r) => r.y1)) : 120) + 12, leftBottom: h - (rectOf(gem)?.y0 ?? h - 80) + 12, keepOff: [rectOf(tracker), ...(touchPhone ? [] : statusRects)].filter((r): r is Rect => r !== null) });
      // P5-025: the boss bar, between the objective card and the status chips.
      const statusBox = statusRects.length > 0 ? { x0: Math.min(...statusRects.map((r) => r.x0)), y0: Math.min(...statusRects.map((r) => r.y0)), x1: Math.max(...statusRects.map((r) => r.x1)), y1: Math.max(...statusRects.map((r) => r.y1)) } : null;
      // P7-347: with the touch fight strip up (top right, the chips left of it) the bar keeps left of the strip and drops under the chips.
      // (a faded out chip keeps its box: only a chip that shows pushes the bar down)
      const shownChips = Array.from(status.children).filter((c) => !c.classList.contains('away') && Number(getComputedStyle(c).opacity) > 0.05).map((c) => rectOf(c as HTMLElement)).filter((r): r is Rect => r !== null);
      const shownChipsBottom = shownChips.length > 0 ? Math.max(...shownChips.map((r) => r.y1)) : null;
      const stripBox = document.body.classList.contains('touch-mode') ? combat.rects().find((q) => q.name === 'fight')?.rect ?? null : null;
      bossBar.update(bossNow, { w, h, ratRect, bossRect, card: rectOf(tracker), status: stripBox ?? statusBox, topY: stripBox && shownChipsBottom !== null ? shownChipsBottom + 8 : undefined, dt, phone: isPhoneHud(w, h) });
      const subtitleRect = (): Rect | null => {
        const e = document.querySelector<HTMLElement>('.subtitle-box');
        return e && e.offsetParent !== null ? rectOf(e) : null;
      };
      const tailNow = src.tailHold?.() ?? null;
      if (tailNow || !tailCard.root.hidden) {
        const keep = tailNow ? pointsRect(camera, tailNow.keepOff, w, h, TAIL_KEEP_PAD) : null;
        tailCard.update(tailNow, { w, h, keepOff: [ratRect, keep ?? bossRect].filter((r): r is Rect => r !== null), bottom: subtitleRect(), k: hk });
      }
      const ring = fh && fh.on && fh.lock && !hiddenRat ? { pos: fh.lock.pos, radius: TARGET_RING_R } : null;
      src.targetRing?.(ring);
      targetShown = ring ? { pos: [Number(ring.pos[0].toFixed(2)), Number(ring.pos[1].toFixed(2)), Number(ring.pos[2].toFixed(2))], radius: ring.radius } : null;
    }

    // P2-029: the escort's squeak: over him when he is on screen (above the rat's box if it would cover it), else on the
    // screen edge toward him with the marker's arrow, sliding along the border off the HUD panels.
    const squeakOn = squeakAt !== null && performance.now() < squeakUntil;
    squeak.hidden = !squeakOn;
    squeakEdge = false;
    if (squeakOn && squeakAt) {
      const sp = projectToScreen(camera, [squeakAt[0], squeakAt[1] + 0.1, squeakAt[2]], w, h);
      const m = clampToEdge(sp, w, h, 56 * hk);
      if (m.clamped) {
        if (frame % 3 === 0 || panelRects === null) panelRects = hudPanelRects();
        const slid = slideAlongBorder({ x: m.x, y: m.y }, ratRect ? [...panelRects, ratRect] : panelRects, w, h, 56 * hk, { k: hk });
        if (slid) {
          m.x = slid.x;
          m.y = slid.y;
        }
      } else if (ratRect && m.x > ratRect.x0 - 50 * hk && m.x < ratRect.x1 + 50 * hk && m.y > ratRect.y0 - 10 * hk && m.y < ratRect.y1 + 40 * hk) m.y = Math.max(40 * hk, ratRect.y0 - RAT_GAP);
      squeakEdge = m.clamped;
      place(squeak, m.x, m.y, true);
      squeak.classList.toggle('edge', m.clamped);
      squeakArrow.style.transform = `rotate(${m.angle.toFixed(3)}rad)`;
    }

    // P5-098: Gonzo out of the frame in his fight: the pointer on the border toward him, sliding off the HUD panels and the rat.
    {
      const f = bossNow?.feet;
      const sc = bossNow?.scale ?? 1;
      const bp = f ? projectToScreen(camera, [f[0], f[1] + BOSS_POINTER.centreY * sc, f[2]], w, h) : null;
      const m = bp ? bossPointerAt(bp, w, h, bossPointerShown !== null, hk) : null;
      bossPointer.hidden = m === null;
      if (m && bp) {
        if (frame % 3 === 0 || panelRects === null) panelRects = hudPanelRects();
        const keepOff = [...panelRects, ...bossBar.rects().map((q) => q.rect), ...(ratRect ? [ratRect] : [])];
        const slid = slideAlongBorder({ x: m.x, y: m.y }, keepOff, w, h, BOSS_POINTER.margin * hk, { k: hk });
        if (slid) {
          m.x = slid.x;
          m.y = slid.y;
        }
        place(bossPointer, m.x, m.y, true);
        // P5-108: on the bottom border the pointer reads small at 1x (over the floor's noise): a size up there.
        bossPointer.classList.toggle('bottom', m.y >= h - BOSS_POINTER.margin * hk - 2);
        bossPointerArrow.style.transform = `rotate(${m.angle.toFixed(3)}rad)`;
        if (bossPointerName.textContent !== (bossNow?.name ?? '')) bossPointerName.textContent = bossNow?.name ?? '';
        bossPointerShown = { x: Math.round(m.x), y: Math.round(m.y), angle: Number(m.angle.toFixed(3)), behind: bp.behind };
      } else bossPointerShown = null;
    }

    // P6-023: the typhoon gust: the arrow on the edge the wind comes from, off the HUD panels and the rat.
    {
      const cue = src.gust?.() ?? null;
      gustArrow.hidden = cue === null;
      if (cue) {
        // The camera's heading: its -z axis in the world.
        const e = camera.matrixWorld.elements;
        const m = gustArrowAt(cue.dir, [-(e[8] as number), -(e[10] as number)], w, h);
        if (frame % 3 === 0 || panelRects === null) panelRects = hudPanelRects();
        const slid = slideAlongBorder({ x: m.x, y: m.y }, [...panelRects, ...(ratRect ? [ratRect] : [])], w, h, GUST_ARROW.margin);
        if (slid) {
          m.x = slid.x;
          m.y = slid.y;
        }
        place(gustArrow, m.x, m.y);
        gustArrow.classList.toggle('warn', cue.phase === 'warning');
        gustArrow.classList.toggle('sheltered', cue.sheltered);
        gustArrowHead.style.transform = `rotate(${m.angle.toFixed(3)}rad)`;
        gustArrowShown = { x: Math.round(m.x), y: Math.round(m.y), angle: Number(m.angle.toFixed(3)), phase: cue.phase, sheltered: cue.sheltered };
      } else gustArrowShown = null;
    }

    // P7-214: the current cue: the arrow turned along the flow on the screen (up is away from the camera).
    {
      const flow = (p as HudPlayer | null)?.currentFlow ?? null;
      currentCue.hidden = !flow || !visible;
      if (flow && visible) {
        const e = camera.matrixWorld.elements;
        const fwd: [number, number] = [-(e[8] as number), -(e[10] as number)];
        const rgt: [number, number] = [e[0] as number, e[2] as number];
        const fl = Math.hypot(fwd[0], fwd[1]) || 1;
        const rl = Math.hypot(rgt[0], rgt[1]) || 1;
        const sx = (flow[0] * rgt[0] + flow[1] * rgt[1]) / rl;
        const sUp = (flow[0] * fwd[0] + flow[1] * fwd[1]) / fl;
        const ang = Math.atan2(-sUp, sx);
        if (currentIcon) currentIcon.style.transform = `rotate(${ang.toFixed(3)}rad)`;
        currentShown = { angle: Number(ang.toFixed(3)) };
      } else currentShown = null;
    }

    // The short message sits high in the middle; when the rat is up there it moves to the very top.
    if (!toast.hidden && ratRect) {
      toast.classList.remove('high');
      const r = toast.getBoundingClientRect();
      toastLowered = ratOverlaps(ratRect, [{ name: 'toast', rect: { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom } }]).length > 0;
      toast.classList.toggle('high', toastLowered);
    }
    // P7-196: a big text size (or a narrow window) can bring the step card under the toast: the toast moves right of the card
    // when it fits there (clear of the status chips), else under it (`toastPlace`).
    if (!toast.hidden) {
      if (toast.style.top) toast.style.top = '';
      if (toast.style.translate) toast.style.translate = '';
      if (!tracker.hidden) {
        const r = toast.getBoundingClientRect();
        const t = tracker.getBoundingClientRect();
        if (t.width > 0 && r.width > 0) {
          const chips = Array.from(status.children)
            .map((c) => c.getBoundingClientRect())
            .filter((c) => c.width > 0)
            .map((c) => ({ x0: c.left, y0: c.top, x1: c.right, y1: c.bottom }));
          const at = toastPlace({ x0: r.left, y0: r.top, x1: r.right, y1: r.bottom }, { x0: t.left, y0: t.top, x1: t.right, y1: t.bottom }, w, chips);
          if (at && 'dx' in at) toast.style.translate = `calc(-50% + ${Math.round(at.dx)}px) 0`;
          else if (at) toast.style.top = `${Math.round(at.top)}px`;
        }
      }
    }

    // Cheese counter fades after a pickup.
    const showCheese = performance.now() < cheeseUntil;
    cheeseChip.classList.toggle('show', showCheese);
    if (showCheese) {
      const t = cheeseChip.querySelector('.hud-chip-text');
      if (t) t.textContent = cheeseText;
      else cheeseChip.append(el('span', 'hud-chip-text', cheeseText));
    }
    root.classList.toggle('exhausted-flash', exhaustedFlash > 0.05);
  }

  return {
    root,
    update,
    setActive(on) {
      active = on;
      if (!on) {
        src.noiseRing?.(null);
        src.goalRing?.(null);
        src.targetRing?.(null);
        combat.hide();
        lineStrip.hide();
      }
      root.classList.toggle('hud-off', !on);
      if (on) facts = null;
    },
    setDemo(d) {
      demo = d;
      lastObjectiveText = '';
      facts = null;
    },
    toast(text, ms = TOAST_MS, opts) {
      showToast(text, ms, opts);
    },
    checkpointSaved(n, total) {
      checkpointSaved(n, total);
    },
    peekHint() {
      foldSince = foldNow();
      trackerHint.classList.remove('folded');
    },
    trackerRect() {
      if (tracker.hidden) return null;
      const r = tracker.getBoundingClientRect();
      return r.width > 0 ? { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom } : null;
    },
    debugToastHold(on) {
      // On: a toast already gone stays gone; the next one shown stays up. Off: the toast hides on its own clock again.
      if (on && toastExpired(toastClock, performance.now(), src.simTime ? src.simTime() : null)) toastClock = NO_TOAST;
      toastHold = on;
    },
    setCatSees(v) {
      catOverride = v;
    },
    setLight(v) {
      lightOverride = v;
    },
    setDemoAis(list) {
      demoAis = list;
    },
    items: () => itemRects(),
    ratRect: () => ratRect,
    touchContext: (): HudTouchContext => {
      if (!active) return { prompt: null, gadget: null, throwLeft: null, ally: null, fight: null, hintActions: [] };
      const f = src.fight?.() ?? null;
      fightShown = f && f.on ? { shield: f.shield === true } : null;
      return {
        prompt: prompt.hidden ? null : promptShown,
        gadget: gadgetShown,
        throwLeft: throwShown ? throwShown.left : null,
        ally: allyShown && allyShown.commands ? { holdWord: allyShown.order === 'wait' ? 'Follow' : 'Wait' } : null,
        fight: fightShown,
        hintActions: touchHintActions(),
      };
    },
    describe() {
      return {
        active,
        // P4-057: `step` the number on the badge, `done` while a finished step shows its tick.
        tracker: tracker.hidden ? null : { kicker: trackerKick.textContent, text: trackerText.textContent, ...(trackerAlt.hidden ? {} : { alt: trackerAlt.textContent }), sub: trackerSub.textContent, hint: trackerHint.hidden ? null : (trackerHint.textContent ?? null), step: stepBadge.hidden ? null : Number(stepNum.textContent), done: tracker.classList.contains('done') },
        // P5-015: the extra markers (a choice of entrances, an either-order pair's other step).
        markers: extrasShown.map((m) => ({ ...m })),
        // P7-178: the cover tags up now (M22's taught crow dive).
        cover: coverShown.map((c) => ({ ...c })),
        optional: optRow.hidden ? null : { text: optText.textContent, state: optRow.dataset['state'] ?? null },
        goal: goalShown,
        marker: !marker.hidden,
        markerIcon,
        markerFaded,
        markerSlid,
        toast: toast.hidden ? null : (toastShown?.text ?? null),
        toastSub: toast.hidden ? null : (toastShown?.sub ?? null),
        toastIcon: toast.hidden ? null : (toastShown?.icon ?? null),
        // P4-083: the checkpoint save mark (bottom right): its text, "n of m", opacity and screen box, or null.
        save: saveMark.describe(),
        savePending: saveQueue.waitingFor,
        markerEdge: marker.classList.contains('edge'),
        squeak: squeak.hidden ? null : { at: squeak.style.transform, edge: squeakEdge },
        // P5-098: the boss's off screen pointer (CSS px, the arrow's angle, Gonzo behind the lens), or null.
        bossPointer: bossPointer.hidden ? null : bossPointerShown,
        gustArrow: gustArrow.hidden ? null : gustArrowShown,
        markerAt: marker.hidden ? null : marker.style.transform,
        eyes: eyeState.map((e) => ({ ...e })),
        eyesColorblind: src.settings.access.colorblind,
        // "E Hide", "X Hide" (Xbox), "Square Hide" (PlayStation), "3 Hide" (another pad).
        prompt: prompt.hidden ? null : promptLabel,
        promptDevice: prompt.hidden ? null : promptDevice,
        promptGlyph: prompt.hidden || !promptGlyph ? null : { label: promptGlyph.label, kind: promptGlyph.shape.kind, device: promptGlyph.device },
        promptSerial,
        hint: trackerHint.hidden ? null : hintLabel,
        // P7-335: the hint line folded away on a phone (its text stays; a tap on the tracker brings it back).
        hintFolded: trackerHint.classList.contains('folded'),
        hintGlyphs: trackerHint.hidden ? [] : hintGlyphs.map((g) => ({ label: g.label, kind: g.shape.kind, device: g.device })),
        hintSerial,
        hintDevice: trackerHint.hidden ? null : (trackerHint.querySelector<HTMLElement>('.glyph')?.dataset['device'] ?? null),
        stamina: Number(stamina.toFixed(3)),
        staminaArc: staminaGroup.style.display !== 'none',
        noise: Number(noiseLevel.toFixed(2)),
        // P2-115: the ring is drawn on the floor in the world now (`noiseRingWorld` says what the region drew).
        noiseRing: noiseShown.ring,
        noisePulse: noiseShown.pulse,
        staminaAt: gaugeAt ? { x: Math.round(gaugeAt.x), y: Math.round(gaugeAt.y), side: gaugeAt.side } : null,
        // P3-006: the health pips row (null while hidden: full and no fight).
        health: healthShown ? { ...healthShown } : null,
        // P4-067: the fight layer (strip, rival pips, pop), the target ring, a lunge's stamina cost on the arc.
        fight: combat.describe(),
        // P7-172: the line strip (null while it is down).
        line: lineStrip.describe(),
        // P5-025: the boss bar (null outside a boss fight).
        boss: bossBar.describe(),
        // P6-030: the tail hold's card (null when it is not up).
        tailHold: tailCard.describe(),
        targetRing: targetShown,
        staminaCost: costShown,
        promptLifted,
        gnawMeter: gnawMeterShown,
        holdMeter: holdMeterShown,
        chewRing: chewRingShown,
        toastHigh: toastLowered,
        // The rat's screen box this frame and every visible HUD element on it (must stay empty).
        ratBox: ratRect ? [ratRect.x0, ratRect.y0, ratRect.x1, ratRect.y1].map((v) => Math.round(v)) : null,
        ratOverlap: active ? ratOverlaps(ratRect, itemRects()) : [],
        cheese: cheeseChip.classList.contains('show') ? cheeseText : null,
        cheesePops,
        carry: carryChip.textContent,
        // P6-011: the Raid chip.
        raid: raidChip.hidden ? null : raidChip.textContent,
        current: currentShown,
        hazard: hazardChip.hidden ? null : (hazardChip.dataset['kind'] ?? null),
        buff: buffChip.textContent,
        gadget: gadgetChip.textContent || null,
        // P5-067: the chip's gadget id and its button glyph (the shield shows block's, the Thread-Line the gadget button's).
        gadgetChip: gadgetKey ? { id: gadgetKey.split(':')[0] ?? null, glyph: gadgetChip.querySelector<HTMLElement>('.glyph')?.getAttribute('aria-label') ?? null } : null,
        // P4-007: the throw chip (the ready throwable, the throws left of it, the button); none while the loadout is locked (young Tetsu).
        throwChip: throwShown ? { ...throwShown, text: throwChip.textContent, glyph: throwChip.querySelector<HTMLElement>('.glyph')?.getAttribute('aria-label') ?? null } : null,
        loadoutLocked: src.loadoutLocked?.() === true,
        // P5-023: the Ginko chip (her state word, pips, the two command buttons and their glyphs), null without her.
        ally: allyShown
          ? {
              ...allyShown,
              text: allyChip.querySelector('.hud-ally-state')?.textContent ?? null,
              prompts: [...allyChip.querySelectorAll<HTMLElement>('.hud-ally-cmd')].map((c) => ({ word: c.querySelector('.hud-ally-cmd-word')?.textContent ?? '', glyph: c.querySelector<HTMLElement>('.glyph')?.getAttribute('aria-label') ?? null })),
              box: allyChip.isConnected ? (() => { const r = allyChip.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map((v) => Math.round(v)); })() : null,
            }
          : null,
        prisoners: escortChip.hidden ? null : { text: escortKey, icon: escortChip.querySelector('img') !== null },
        pups: pupChip.hidden ? null : { with: Number(pupParts[0]?.n.textContent), waiting: Number(pupParts[1]?.n.textContent), lost: Number(pupParts[2]?.n.textContent), nest: pupParts[3]?.part.hidden ? 0 : Number(pupParts[3]?.n.textContent), text: pupChip.textContent },
        light: gem.dataset['light'] ?? null,
        lightStep: gem.dataset['step'] === undefined ? null : Number(gem.dataset['step']),
        lightLabel: gemLabel.textContent,
        catSees: gem.dataset['cat'] === '1',
        gemHidden: gem.hidden,
        hidden: !hideChip.hidden,
        // P4-013: the tail meter (band, its word, the countdown while red).
        tail: tailMeter.describe(),
        // P5-074: the watch meter (a counting man's eyes: phase, why, its words, the seconds left).
        watch: watchMeter.describe(),
        // P6-014: the gas cycle ring (phase, band, words, the count and the cycle marker).
        gas: gasRing.describe(),
      };
    },
    destroy() {
      for (const off of offs) off();
      combat.destroy();
      lineStrip.destroy();
      root.remove();
    },
  };
}
