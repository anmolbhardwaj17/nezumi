import type * as THREE from 'three';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { PromptDevice } from '../../core/input';
import { renderPromptText } from '../glyphs/draw';
import type { GlyphSource } from '../glyphs/context';
import { promptTextLabel } from '../glyphs/promptText';
import { actionGlyph, type Glyph } from '../glyphs/spec';
import type { SettingsStore } from '../../core/settings';
import type { MissionFacts } from '../../missions/runtime/mission';
import type { SaveStore } from '../../meta/save';
import { el, iconImg } from '../menu/dom';
import { createEye, type EyeWidget } from './eyeView';
import { eyeAngle, eyeColor, eyeKind, eyeShape, nearbyEyes, ringPoint, spreadAngles, type EyeKind, type EyeSource } from './eyes';
import { arcDash, clampToEdge, decayNoise, formatClock, GEM_STEPS, gemColor, gemStep, markerOpacity, markerRect, noiseRingPx, projectToScreen, slideAlongBorder, type Rect } from './layout';
import { hudChip, promptPill } from './parts';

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
  /** Device, pad family and bindings for the button glyphs (the InputManager). */
  glyphs: GlyphSource;
  /** InputManager.pollSerial: the HUD records the poll a prompt was drawn on (the one frame switch check). */
  inputSerial?(): number;
  imageUrl(id: string): string | null;
  /** 0 dark to 1 lit: the player's 10 Hz light sample (`RegionRuntime.playerLight`). */
  lightLevel?(): number | null;
  /** The AI humans of the region (id, state, meter, position): one detection eye per one within 12 m. */
  ais?(): readonly EyeSource[];
}

export interface HudPlayer {
  pos: Vec3Tuple;
  stamina?: number;
  exhausted?: boolean;
  carrying?: string | null;
  /** Tucked into a hide spot: the Hidden badge (icon_hide) shows. */
  hidden?: boolean;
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
  /** Debug `ui('demoEyes')`: shows these AIs instead of the region's (a review shot of every eye state); null returns to the real ones. */
  setDemoAis(list: EyeSource[] | null): void;
  /** Snapshot for `debug.ui('state')`. */
  describe(): Record<string, unknown>;
  destroy(): void;
}

const SVG = 'http://www.w3.org/2000/svg';
const svgEl = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string> = {}): SVGElementTagNameMap[K] => {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

const RING_R = 58; // stamina arc radius in px around the rat
const CHEESE_SHOW_MS = 3200;
/** How long a short HUD message stays up (ms). */
const TOAST_MS = 2600;

const itemName = (id: string): string => id.replace(/^item_/, '').replace(/_/g, ' ');

export function createHud(parent: HTMLElement, src: HudSource): Hud {
  const root = el('div', 'hud hud-off');
  root.dataset['hud'] = 'root';

  // ---- Objective tracker, top left -------------------------------------------------------------
  const tracker = el('div', 'hud-tracker');
  tracker.hidden = true;
  const trackerIcon = iconImg(src.imageUrl('icon_objective'), 40, '');
  const trackerBody = el('div', 'hud-tracker-body');
  const trackerKick = el('div', 'hud-kicker');
  const trackerText = el('div', 'hud-objective');
  const trackerSub = el('div', 'hud-sub');
  // Tutorial hint (P2-075): the objective's `hint`, its `{action}` tokens drawn as the device's button glyphs.
  const trackerHint = el('div', 'hud-hint');
  trackerHint.hidden = true;
  trackerBody.append(trackerKick, trackerText, trackerSub, trackerHint);
  if (trackerIcon) tracker.append(trackerIcon);
  tracker.append(trackerBody);

  // ---- Status chips, top right -----------------------------------------------------------------
  const status = el('div', 'hud-status');
  const cheeseChip = hudChip(src.imageUrl('icon_cheese'), '', { cls: 'hud-cheese', alt: 'Cheese' });
  cheeseChip.classList.add('fade');
  const carryChip = el('div', 'hud-carry');
  const buffChip = el('div', 'hud-buff');
  status.append(cheeseChip, carryChip, buffChip);

  // ---- World layer: marker, prompt, rings ------------------------------------------------------
  const marker = el('div', 'hud-marker');
  marker.hidden = true;
  const markerImg = iconImg(src.imageUrl('icon_objective'), 36, '');
  const markerArrow = el('span', 'hud-marker-arrow');
  const markerDist = el('span', 'hud-marker-dist');
  if (markerImg) marker.append(markerImg);
  marker.append(markerArrow, markerDist);

  const prompt = el('div', 'hud-prompt-slot');
  prompt.hidden = true;

  const world = svgEl('svg', { class: 'hud-rings', width: '100%', height: '100%' });
  const noiseRing = svgEl('ellipse', { class: 'hud-noise', cx: '0', cy: '0', rx: '24', ry: '10' });
  const noisePulse = svgEl('ellipse', { class: 'hud-noise-pulse', cx: '0', cy: '0', rx: '24', ry: '10' });
  const staminaGroup = svgEl('g', { class: 'hud-stamina' });
  const staminaTrack = svgEl('circle', { class: 'track', r: String(RING_R), cx: '0', cy: '0' });
  const staminaArc = svgEl('circle', { class: 'arc', r: String(RING_R), cx: '0', cy: '0', transform: 'rotate(-90)' });
  staminaGroup.append(staminaTrack, staminaArc);
  world.append(noiseRing, noisePulse, staminaGroup);
  const staminaIcon = iconImg(src.imageUrl('icon_stamina'), 34, '');
  if (staminaIcon) {
    staminaIcon.className = 'hud-stamina-icon';
    staminaIcon.hidden = true;
  }

  // ---- Light gem, bottom left ------------------------------------------------------------------
  const gem = el('div', 'hud-gem');
  gem.setAttribute('aria-label', 'Light level');
  const gemShape = el('span', 'hud-gem-shape');
  const gemLabel = el('span', 'hud-gem-label', 'Hidden');
  // Four pips under the shape show the step (1 to 4 lit), so the state never depends on colour alone.
  const gemPips = el('span', 'hud-gem-pips');
  const pips = [0, 1, 2, 3].map(() => gemPips.appendChild(el('i')));
  gem.append(gemShape, gemLabel, gemPips);

  // Hiding badge above the light gem (not 'Hidden': the gem already uses that word for the darkest light step) while the rat is tucked into a hide spot (icon_hide, the label keeps it readable without art).
  const hideChip = hudChip(src.imageUrl('icon_hide'), 'Hiding', { cls: 'hud-hidden', alt: 'Hiding', size: 44 });
  hideChip.hidden = true;

  const eyesLayer = el('div', 'hud-eyes');
  // Short message in the upper middle (P2-058: knocked out, back to the checkpoint).
  const toast = el('div', 'hud-toast');
  toast.hidden = true;
  root.append(world, eyesLayer, tracker, status, marker, prompt, gem, hideChip, toast);
  if (staminaIcon) root.append(staminaIcon);
  parent.append(root);

  // ---- State -----------------------------------------------------------------------------------
  let active = false;
  let demo: DemoObjective | null = null;
  let lightOverride: number | null = null;
  let demoAis: EyeSource[] | null = null;
  let gemStepNow = 1;
  let noiseLevel = 0;
  let noiseEmit: number | null = null;
  let pulse = { r: 0, age: 9 };
  let focus: { id: string; verb: string; pos: Vec3Tuple } | null = null;
  let cheeseUntil = 0;
  let toastUntil = 0;
  let cheeseText = '';
  let frame = 0;
  let panelRects: Rect[] | null = null;
  let markerFaded = false;
  let markerSlid = false;
  /** Detection eyes: one widget per AI id, and what each shows now (for `describe`). */
  const eyeWidgets = new Map<string, EyeWidget>();
  let eyeState: Array<{ id: string; kind: EyeKind; fill: number; state: string; dist: number; shown: boolean; angle: number; shape: string; color: string | null; x: number; y: number }> = [];
  /** Screen rectangles of the HUD panels the world marker must keep off: objective panel, status chips, subtitle box. */
  const hudPanelRects = (): Rect[] => {
    const out: Rect[] = [];
    const add = (e: Element | null): void => {
      if (!e || (e as HTMLElement).hidden) return;
      const r = e.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) out.push({ x0: r.left, y0: r.top, x1: r.right, y1: r.bottom });
    };
    add(tracker);
    for (const c of Array.from(status.children)) add(c);
    add(gem);
    add(hideChip);
    add(document.querySelector('.subtitle-box'));
    return out;
  };
  let facts: MissionFacts | null = null;
  let wantedHint = '';
  let lastObjectiveText = '';
  let stamina = 1;
  let exhaustedFlash = 0;
  /** What the prompt and the hint were last drawn for (redrawn the same frame the device or the text changes). */
  let promptKeyDrawn = '';
  let promptLabel = '';
  let promptDevice: PromptDevice | null = null;
  let promptSerial = -1;
  let promptGlyph: Glyph | null = null;
  let hintText = '';
  let hintKeyDrawn = '';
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
    if (text === hintText && hintKeyDrawn === glyphs.promptKey) return;
    hintText = text;
    hintKeyDrawn = glyphs.promptKey;
    const b = glyphs.getBindings();
    hintGlyphs = renderPromptText(trackerHint, text, b, glyphs.promptDevice, glyphs.padFamily, 28);
    hintLabel = promptTextLabel(text, b, glyphs.promptDevice, glyphs.padFamily);
    hintSerial = src.inputSerial?.() ?? -1;
  }

  const offs = [
    src.bus.on('interact:focus', (e) => {
      focus = e.id && e.prompt && e.pos ? { id: e.id, verb: e.prompt, pos: e.pos } : null;
    }),
    src.bus.on('noise:emit', (e) => {
      if (e.source !== 'player') return;
      noiseEmit = Math.max(noiseEmit ?? 0, e.radius);
      if (e.radius >= 1) pulse = { r: e.radius, age: 0 };
    }),
    src.bus.on('cheese:collect', (e) => {
      cheeseText = `${e.found} / ${e.total}`;
      cheeseUntil = performance.now() + CHEESE_SHOW_MS;
    }),
    src.bus.on('player:knockout', () => {
      toast.textContent = 'Knocked out. Back to the last checkpoint.';
      toastUntil = performance.now() + TOAST_MS;
    }),
    src.bus.on('stamina:exhausted', (e) => {
      if (e.exhausted) exhaustedFlash = 1;
    }),
    src.bus.on('mission:event', (e) => {
      if (e.type === 'objective_complete') flashTracker();
    }),
  ];

  function flashTracker(): void {
    tracker.classList.remove('flash');
    void tracker.offsetWidth; // restart the CSS animation
    tracker.classList.add('flash');
  }

  const place = (e: HTMLElement | SVGElement, x: number, y: number): void => {
    (e as HTMLElement).style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  };

  function renderTracker(f: MissionFacts): void {
    const d = demo;
    let kicker = '';
    let text = '';
    let sub = '';
    let hint = '';
    if (d) {
      kicker = `${d.title}  ·  Step ${d.step} of ${d.total}`;
      text = d.text;
      hint = d.hint ?? '';
      if (d.progress) sub = `${d.progress.have} / ${d.progress.need}`;
    } else if (f.objective && (f.status === 'running' || f.status === 'starting')) {
      const step = Math.min(f.counts.total, f.counts.done + 1);
      kicker = `${f.title ?? f.id ?? ''}  ·  Step ${step} of ${f.counts.total}`;
      text = f.objective.text;
      hint = f.objective.hint ?? '';
      if (f.objective.progress) sub = `${f.objective.progress.have} / ${f.objective.progress.need}`;
      if (f.objective.timerLeft !== undefined) sub = formatClock(f.objective.timerLeft);
    }
    tracker.hidden = text === '';
    wantedHint = text === '' ? '' : hint;
    drawHint(wantedHint);
    if (text === '') return;
    trackerKick.textContent = kicker;
    trackerText.textContent = text;
    trackerSub.textContent = sub;
    trackerSub.hidden = sub === '';
    if (text !== lastObjectiveText) {
      if (lastObjectiveText !== '') flashTracker();
      lastObjectiveText = text;
    }
  }

  function renderStatus(p: HudPlayer | null): void {
    const carrying = p?.carrying ?? null;
    carryChip.replaceChildren();
    if (carrying) {
      const capsule = /capsule/.test(carrying);
      carryChip.append(hudChip(capsule ? src.imageUrl('icon_capsule') : null, capsule ? 'Capsule' : itemName(carrying), { cls: 'hud-carry-chip', alt: 'Carrying' }));
    }
    const buff = src.save.get().buff;
    buffChip.replaceChildren();
    if (buff) buffChip.append(hudChip(src.imageUrl('icon_buff'), `${itemName(buff.dish.replace(/^dish_/, ''))} ${buff.grade}`, { cls: 'hud-buff-chip', alt: 'Buff' }));
  }

  /** One eye per AI within 12 m, on an ellipse around the screen centre at the direction of that AI. */
  function updateEyes(camera: THREE.Camera, feet: Vec3Tuple, w: number, h: number): void {
    const cb = src.settings.access.colorblind;
    const near = nearbyEyes(demoAis ?? src.ais?.() ?? [], feet);
    const raw = near.map(({ ai }) => eyeAngle(projectToScreen(camera, [ai.pos[0], ai.pos[1] + 1.0, ai.pos[2]], w, h), w, h));
    const angles = spreadAngles(raw);
    const seen = new Set<string>();
    eyeState = near.map(({ ai, dist }, i) => {
      seen.add(ai.id);
      let widget = eyeWidgets.get(ai.id);
      if (!widget) {
        widget = createEye(ai.id);
        eyeWidgets.set(ai.id, widget);
        eyesLayer.append(widget.root);
      }
      const kind = eyeKind(ai.state, ai.meter);
      const angle = angles[i] ?? raw[i] ?? 0;
      const at = ringPoint(angle, w, h);
      const shown = kind !== 'unaware';
      widget.set({ x: at.x, y: at.y, angle, kind, fill: ai.meter, colorblind: cb, shown });
      return { id: ai.id, kind, fill: Number(ai.meter.toFixed(2)), state: ai.state, dist: Number(dist.toFixed(1)), shown, angle: Number(angle.toFixed(2)), shape: eyeShape(kind, cb), color: eyeColor(kind, cb), x: Math.round(at.x), y: Math.round(at.y) };
    });
    for (const [id, widget] of eyeWidgets) {
      if (seen.has(id)) continue;
      widget.destroy();
      eyeWidgets.delete(id);
    }
  }

  function update(dt: number): void {
    frame++;
    toast.hidden = performance.now() >= toastUntil;
    if (!active) return;
    const cam = src.camera();
    const p = src.player();
    const w = root.clientWidth || window.innerWidth;
    const h = root.clientHeight || window.innerHeight;
    const key = glyphs.promptKey;
    if (frame % 6 === 0 || facts === null) {
      facts = src.facts();
      renderTracker(facts);
      renderStatus(p);
    } else if (key !== hintKeyDrawn) drawHint(wantedHint);
    // Everything below needs a rat and a camera (the art bench and the rat lab have neither).
    const visible = !!p && !!cam;
    gem.hidden = !visible;
    status.hidden = !visible;
    hideChip.hidden = !visible || (p as HudPlayer).hidden !== true;
    world.style.display = visible ? '' : 'none';
    if (!visible) {
      hideChip.hidden = true;
      marker.hidden = true;
      prompt.hidden = true;
      tracker.hidden = tracker.hidden || demo === null;
      eyeState = [];
      for (const wd of eyeWidgets.values()) wd.destroy();
      eyeWidgets.clear();
      return;
    }
    const camera = cam as THREE.Camera;
    camera.updateMatrixWorld();
    const feet = (p as HudPlayer).pos;
    const centre = projectToScreen(camera, [feet[0], feet[1] + 0.05, feet[2]], w, h);
    const ground = projectToScreen(camera, feet, w, h);

    // Light gem: four steps from the player's light sample (hysteresis keeps it from flickering at an edge).
    const light = lightOverride ?? src.lightLevel?.() ?? 0.5;
    gemStepNow = gemStep(light, gemStepNow);
    gem.style.setProperty('--gem', gemColor(light, gemStepNow));
    gem.dataset['light'] = light.toFixed(2);
    if (gem.dataset['step'] !== String(gemStepNow)) {
      gem.dataset['step'] = String(gemStepNow);
      gemLabel.textContent = GEM_STEPS[gemStepNow]?.name ?? '';
      pips.forEach((p, i) => p.classList.toggle('on', i <= gemStepNow));
    }

    // Noise ring at the rat's feet: standing level plus a pulse for loud sounds.
    noiseLevel = decayNoise(noiseLevel, noiseEmit, dt);
    noiseEmit = null;
    const showNoise = noiseLevel > 0.12 && ground.onScreen;
    noiseRing.style.display = showNoise ? '' : 'none';
    if (showNoise) {
      const rx = noiseRingPx(noiseLevel);
      noiseRing.setAttribute('cx', ground.x.toFixed(1));
      noiseRing.setAttribute('cy', ground.y.toFixed(1));
      noiseRing.setAttribute('rx', rx.toFixed(1));
      noiseRing.setAttribute('ry', (rx * 0.38).toFixed(1));
      noiseRing.style.opacity = String(Math.min(0.95, 0.25 + noiseLevel * 0.3));
    }
    pulse.age += dt;
    const pulseOn = pulse.age < 0.45 && ground.onScreen;
    noisePulse.style.display = pulseOn ? '' : 'none';
    if (pulseOn) {
      const k = pulse.age / 0.45;
      const rx = noiseRingPx(pulse.r) * (0.7 + 0.5 * k);
      noisePulse.setAttribute('cx', ground.x.toFixed(1));
      noisePulse.setAttribute('cy', ground.y.toFixed(1));
      noisePulse.setAttribute('rx', rx.toFixed(1));
      noisePulse.setAttribute('ry', (rx * 0.38).toFixed(1));
      noisePulse.style.opacity = String(0.7 * (1 - k));
    }

    // Stamina arc around the rat while it is not full.
    const target = (p as HudPlayer).stamina ?? 1;
    stamina += (target - stamina) * Math.min(1, dt * 14);
    exhaustedFlash = Math.max(0, exhaustedFlash - dt * 1.6);
    const showStamina = (stamina < 0.995 || (p as HudPlayer).exhausted === true) && centre.onScreen;
    staminaGroup.style.display = showStamina ? '' : 'none';
    if (staminaIcon) staminaIcon.hidden = !showStamina;
    if (showStamina) {
      staminaGroup.setAttribute('transform', `translate(${centre.x.toFixed(1)} ${centre.y.toFixed(1)})`);
      const { dasharray } = arcDash(RING_R, stamina);
      staminaArc.setAttribute('stroke-dasharray', dasharray);
      staminaGroup.classList.toggle('exhausted', (p as HudPlayer).exhausted === true);
      staminaGroup.classList.toggle('low', stamina < 0.3);
      if (staminaIcon) place(staminaIcon, centre.x + RING_R + 8, centre.y - 17);
    }

    // Interact prompt in world space, above the focused spot; "Drop" over the rat while carrying with nothing else in reach.
    const carrying = (p as HudPlayer).carrying ?? null;
    let promptAt: { x: number; y: number } | null = null;
    let verb = '';
    if (focus) {
      const pt = projectToScreen(camera, [focus.pos[0], focus.pos[1] + 0.07, focus.pos[2]], w, h);
      if (pt.onScreen) promptAt = pt;
      verb = focus.verb;
    } else if (carrying && centre.onScreen) {
      promptAt = { x: centre.x, y: centre.y - 62 };
      verb = 'Drop';
    }
    prompt.hidden = !promptAt;
    if (promptAt) {
      if (verb !== prompt.dataset['verb'] || key !== promptKeyDrawn) {
        prompt.dataset['verb'] = verb;
        promptKeyDrawn = key;
        promptDevice = glyphs.promptDevice;
        promptGlyph = actionGlyph(glyphs.getBindings(), 'interact', promptDevice, glyphs.padFamily);
        promptLabel = `${promptGlyph.label} ${verb}`;
        promptSerial = src.inputSerial?.() ?? -1;
        prompt.replaceChildren(promptPill(promptGlyph, verb));
      }
      place(prompt, promptAt.x, promptAt.y);
    }

    // Objective marker (can be turned off in the settings).
    const tgt = demo?.target ?? src.objectiveTarget();
    const tgtDist = tgt ? Math.hypot(tgt[0] - feet[0], tgt[2] - feet[2]) : 0;
    // The marker steps aside once the rat is on the spot (the prompt takes over).
    const markerOn = src.settings.access.objectiveMarker && !!tgt && !tracker.hidden && tgtDist > 0.3;
    marker.hidden = !markerOn;
    if (!markerOn) markerFaded = false;
    markerSlid = false;
    if (markerOn && tgt) {
      const above = projectToScreen(camera, [tgt[0], tgt[1] + 0.12, tgt[2]], w, h);
      const m = clampToEdge(above, w, h, 44);
      // The prompt sits on the same spot when the rat is there: lift the marker clear of it.
      if (promptAt && !m.clamped && Math.abs(m.x - promptAt.x) < 110 && Math.abs(m.y - promptAt.y) < 90) m.y = Math.max(60, promptAt.y - 78);
      // Never over a HUD panel (objective panel, chips, light gem, prompt, subtitle box). An on screen marker fades while its
      // rectangle touches one; an edge marker slides along the border to the nearest free spot and keeps pointing at the target.
      if (frame % 3 === 0 || panelRects === null) panelRects = hudPanelRects();
      const rects = promptAt ? [...panelRects, { x0: promptAt.x - 90, y0: promptAt.y - 50, x1: promptAt.x + 90, y1: promptAt.y }] : panelRects;
      if (m.clamped) {
        const slid = slideAlongBorder({ x: m.x, y: m.y }, rects, w, h, 44);
        if (slid) {
          markerSlid = slid.moved;
          m.x = slid.x;
          m.y = slid.y;
        }
        markerFaded = slid === null;
      } else markerFaded = markerOpacity(markerRect(m.x, m.y, false), rects) === 0;
      place(marker, m.x, m.y);
      marker.classList.toggle('edge', m.clamped);
      marker.classList.toggle('faded', markerFaded);
      markerArrow.style.transform = `rotate(${m.angle.toFixed(3)}rad)`;
      markerDist.textContent = `${tgtDist.toFixed(1)} m`;
    }

    updateEyes(camera, feet, w, h);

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
      root.classList.toggle('hud-off', !on);
      if (on) facts = null;
    },
    setDemo(d) {
      demo = d;
      lastObjectiveText = '';
      facts = null;
    },
    setLight(v) {
      lightOverride = v;
    },
    setDemoAis(list) {
      demoAis = list;
    },
    describe() {
      return {
        active,
        tracker: tracker.hidden ? null : { kicker: trackerKick.textContent, text: trackerText.textContent, sub: trackerSub.textContent },
        marker: !marker.hidden,
        markerFaded,
        markerSlid,
        toast: toast.hidden ? null : toast.textContent,
        markerEdge: marker.classList.contains('edge'),
        markerAt: marker.hidden ? null : marker.style.transform,
        eyes: eyeState.map((e) => ({ ...e })),
        eyesColorblind: src.settings.access.colorblind,
        // "E Hide", "X Hide" (Xbox), "Square Hide" (PlayStation), "3 Hide" (another pad).
        prompt: prompt.hidden ? null : promptLabel,
        promptDevice: prompt.hidden ? null : promptDevice,
        promptGlyph: prompt.hidden || !promptGlyph ? null : { label: promptGlyph.label, kind: promptGlyph.shape.kind, device: promptGlyph.device },
        promptSerial,
        hint: trackerHint.hidden ? null : hintLabel,
        hintGlyphs: trackerHint.hidden ? [] : hintGlyphs.map((g) => ({ label: g.label, kind: g.shape.kind, device: g.device })),
        hintSerial,
        hintDevice: trackerHint.hidden ? null : (trackerHint.querySelector<HTMLElement>('.glyph')?.dataset['device'] ?? null),
        stamina: Number(stamina.toFixed(3)),
        staminaArc: staminaGroup.style.display !== 'none',
        noise: Number(noiseLevel.toFixed(2)),
        noiseRing: noiseRing.style.display !== 'none',
        cheese: cheeseChip.classList.contains('show') ? cheeseText : null,
        carry: carryChip.textContent,
        light: gem.dataset['light'] ?? null,
        lightStep: gem.dataset['step'] === undefined ? null : Number(gem.dataset['step']),
        lightLabel: gemLabel.textContent,
        gemHidden: gem.hidden,
        hidden: !hideChip.hidden,
      };
    },
    destroy() {
      for (const off of offs) off();
      root.remove();
    },
  };
}
