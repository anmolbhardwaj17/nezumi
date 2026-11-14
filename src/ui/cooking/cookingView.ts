import './cooking.css';
import type { Grade } from '../../meta/save';
import {
  SEASON,
  SLOT_DIRS,
  STEP_NAMES,
  ingredientName,
  type ChopState,
  type CookEvent,
  type CookingRunState,
  type HeatState,
  type Judgement,
  type PlateState,
  type SeasonState,
  type StepKind,
  type StepResult,
  type StepState,
  type StirState,
} from '../../systems/cooking';
import type { GlyphSource } from '../glyphs/context';
import { renderPromptText } from '../glyphs/draw';
import { el } from '../menu/dom';

/**
 * The cooking overlay's DOM (P2-016): an ink panel in the menu language (thin cyan edge, red corner ticks, sodium kicker,
 * bone text) over the dimmed scene. Header (dish icon, name, step chips), the step line (name, how to play with device
 * glyphs, live score), a timer, the stage (one live meter per step type), Obaa Miso's tip line; a ready card and a result
 * card over the stage; the final grade card. It draws what the run's state says and turns events into feedback pops.
 * Mouse and touch go back through `deps.pointer` (the controller feeds them to the step like a button).
 */
export interface CookingViewDeps {
  glyphs: GlyphSource;
  imageUrl(id: string): string | null;
  portraitUrl(speaker: string): string | null;
  reducedMotion(): boolean;
  pointer: {
    /** A press on the stage (down) and its release (heat holds while down). */
    down(): void;
    up(): void;
    /** A plate slot clicked or tapped. */
    pick(slot: number): void;
    /** The stir buttons: -1 or 1 while held, 0 on release. */
    steer(axis: number): void;
    /** The final card's Done button. */
    done(): void;
  };
}

export interface CookingView {
  readonly root: HTMLElement;
  readonly visible: boolean;
  show(state: CookingRunState): void;
  hide(): void;
  render(state: CookingRunState, events: readonly CookEvent[]): void;
  /** Obaa Miso's line under the stage (a tip, or the grade line at the end); null hides the text. */
  setTip(text: string | null): void;
  /** Per frame: redraws the key glyphs when the device changes. */
  tick(): void;
  describe(): Record<string, unknown>;
}

/** P7-007: on touch the stage takes taps (and a hold for heat), the stir buttons and the plate slots their own taps. */
const HOWTO_TOUCH: Record<StepKind, string> = {
  chop: 'Tap as each piece reaches the knife',
  stir: 'Hold the arrow buttons to keep the needle in the green',
  heat: 'Hold a finger down to raise the flame. Keep it in the sweet band',
  season: 'Tap as the needle crosses the salt mark',
  plate: 'Tap each slot in the order of the numbers',
};

const HOWTO: Record<StepKind, (pad: boolean) => string> = {
  chop: () => 'Press {interact} as each piece reaches the knife',
  stir: (pad) => (pad ? 'Steer with {move} to keep the needle in the green' : 'Steer with {move} or the arrows to keep the needle in the green'),
  heat: () => 'Hold {interact} to raise the flame. Keep it in the sweet band',
  season: () => 'Press {interact} as the needle crosses the salt mark',
  plate: (pad) => `Aim with the ${pad ? 'D-pad' : 'arrow keys'}, place with {interact}. Follow the numbers`,
};

const VERDICT: Record<StepKind, Record<Grade, string>> = {
  chop: { S: 'Clean cuts', A: 'Sharp work', B: 'A bit ragged', C: 'Chunky' },
  stir: { S: 'Smooth as silk', A: 'Nice and even', B: 'A little lumpy', C: 'Lumpy' },
  heat: { S: 'Just right', A: 'Nicely done', B: 'Uneven heat', C: 'Undercooked' },
  season: { S: 'A whisper of salt', A: 'Well seasoned', B: 'Off a little', C: 'Too much, or too little' },
  plate: { S: 'Pretty as a picture', A: 'Neat plate', B: 'A little messy', C: 'A mess' },
};

const POP_TEXT: Partial<Record<Judgement, string>> = {
  perfect: 'Perfect',
  good: 'Good',
  ok: 'OK',
  miss: 'Miss',
  stray: 'Off beat',
  wrong: 'Wrong spot',
  burn: 'Burned!',
};

const pct = (v: number): string => `${Math.round(v * 100)}%`;

/** A small kitchen knife, edge down, drawn in code (bone blade, lantern red handle). */
const KNIFE_SVG =
  '<svg viewBox="0 0 40 96" aria-hidden="true"><rect x="15" y="0" width="10" height="30" rx="3" fill="#e2382b" stroke="#0b0e14" stroke-width="2.5"/><rect x="13" y="28" width="14" height="5" rx="1.5" fill="#3b2a1e" stroke="#0b0e14" stroke-width="2"/><path d="M13 33 L27 33 L27 86 L13 94 Z" fill="#e8e0d0" stroke="#0b0e14" stroke-width="2.5" stroke-linejoin="round"/><path d="M16 38 L16 86" stroke="#b9c3cc" stroke-width="2" opacity="0.7"/></svg>';
/** A salt shaker for the season mark. */
const SHAKER_SVG =
  '<svg viewBox="0 0 32 40" aria-hidden="true"><path d="M8 12 Q16 2 24 12 Z" fill="#b9c3cc" stroke="#0b0e14" stroke-width="2.2"/><rect x="6" y="12" width="20" height="25" rx="5" fill="#e8e0d0" stroke="#0b0e14" stroke-width="2.2"/><circle cx="13" cy="8" r="1.2" fill="#0b0e14"/><circle cx="19" cy="8" r="1.2" fill="#0b0e14"/><circle cx="16" cy="5.5" r="1.2" fill="#0b0e14"/></svg>';

interface Stage {
  kind: StepKind;
  root: HTMLElement;
  update(s: StepState): void;
  event?(e: CookEvent): void;
}

export function createCookingView(parent: HTMLElement, deps: CookingViewDeps): CookingView {
  const root = el('section', 'cook-screen');
  root.hidden = true;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Cooking');
  const panel = el('div', 'cook-panel');
  root.append(panel);
  parent.append(root);

  // ---- header
  const head = el('header', 'cook-head');
  const dishIcon = el('img', 'cook-dish-icon');
  dishIcon.alt = '';
  dishIcon.width = 64;
  dishIcon.height = 64;
  dishIcon.decoding = 'async';
  const headText = el('div', 'cook-head-text');
  const kicker = el('p', 'cook-kicker');
  const title = el('h2', 'cook-title');
  headText.append(kicker, title);
  const chips = el('ol', 'cook-chips');
  head.append(dishIcon, headText, chips);

  // ---- body: step line, timer, stage
  const body = el('div', 'cook-body');
  const stepLine = el('div', 'cook-stepline');
  const stepName = el('h3', 'cook-stepname');
  const howto = el('p', 'cook-howto');
  const live = el('span', 'cook-live');
  stepLine.append(stepName, howto, live);
  const timer = el('div', 'cook-timer');
  const timerFill = el('span', 'cook-timer-fill');
  timer.append(timerFill);
  const stageSlot = el('div', 'cook-stage-slot');
  const pop = el('div', 'cook-pop');
  pop.setAttribute('aria-live', 'polite');
  const card = el('div', 'cook-card');
  card.hidden = true;
  stageSlot.append(pop, card);
  body.append(stepLine, timer, stageSlot);

  // ---- final card
  const final = el('div', 'cook-final');
  final.hidden = true;

  // ---- tip line
  const tip = el('footer', 'cook-tip');
  const tipPortrait = el('span', 'cook-tip-portrait');
  const tipBody = el('div', 'cook-tip-body');
  const tipName = el('span', 'cook-tip-name', 'Obaa Miso');
  const tipLine = el('q', 'cook-tip-line');
  tipBody.append(tipName, tipLine);
  tip.append(tipPortrait, tipBody);
  panel.append(head, body, final, tip);

  let stage: Stage | null = null;
  let stageIndex = -1;
  let visible = false;
  let howtoKey = '';
  let lastPhase = '';
  let lastIndex = -1;
  let popText = '';
  let tipText: string | null = null;

  const pad = (): boolean => deps.glyphs.promptDevice !== 'keyboard';

  const drawHowto = (kind: StepKind): void => {
    const key = `${kind}|${deps.glyphs.promptKey}`;
    if (key === howtoKey) return;
    howtoKey = key;
    const text = deps.glyphs.promptDevice === 'touch' ? HOWTO_TOUCH[kind] : HOWTO[kind](pad());
    renderPromptText(howto, text, deps.glyphs.getBindings(), deps.glyphs.promptDevice, deps.glyphs.padFamily, 24);
  };

  const animate = (node: HTMLElement, frames: Keyframe[], ms: number): void => {
    if (deps.reducedMotion() || typeof node.animate !== 'function') return;
    node.animate(frames, { duration: ms, easing: 'cubic-bezier(.2,.8,.2,1)' });
  };

  let popAnim: Animation | null = null;
  const showPop = (j: Judgement): void => {
    const text = POP_TEXT[j];
    if (!text) return;
    popText = text;
    pop.textContent = text;
    pop.className = `cook-pop j-${j}`;
    popAnim?.cancel();
    popAnim = null;
    if (deps.reducedMotion() || typeof pop.animate !== 'function') {
      pop.style.opacity = '1';
      return;
    }
    popAnim = pop.animate(
      [
        { opacity: 0, transform: 'translate(-50%, 8px) scale(0.7)' },
        { opacity: 1, transform: 'translate(-50%, -6px) scale(1.12)', offset: 0.25 },
        { opacity: 1, transform: 'translate(-50%, -10px) scale(1)', offset: 0.7 },
        { opacity: 0, transform: 'translate(-50%, -22px) scale(0.96)' },
      ],
      { duration: 620, easing: 'ease-out', fill: 'forwards' },
    );
  };

  const shake = (): void => animate(panel, [{ transform: 'translateX(0)' }, { transform: 'translateX(-7px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' }], 260);

  const buildChips = (s: CookingRunState): void => {
    chips.replaceChildren();
    s.steps.forEach((k, i) => {
      const li = el('li', 'cook-chip');
      li.dataset['i'] = String(i);
      li.append(el('span', 'cook-chip-n', String(i + 1)), el('span', 'cook-chip-name', STEP_NAMES[k]), el('span', 'cook-chip-grade'));
      chips.append(li);
    });
  };

  const updateChips = (s: CookingRunState): void => {
    chips.querySelectorAll<HTMLElement>('.cook-chip').forEach((li, i) => {
      const r = s.results[i];
      li.classList.toggle('is-now', s.phase !== 'done' && i === s.index);
      li.classList.toggle('is-done', !!r);
      const g = li.querySelector<HTMLElement>('.cook-chip-grade');
      if (g) {
        const want = r ? r.grade : '';
        if (g.textContent !== want) {
          g.textContent = want;
          g.className = `cook-chip-grade${r ? ` g-${r.grade}` : ''}`;
        }
      }
    });
  };

  const setCard = (s: CookingRunState): void => {
    const step = s.step;
    if (s.phase === 'ready' && step) {
      card.hidden = false;
      card.className = 'cook-card is-ready';
      if (card.dataset['for'] !== `ready${s.index}`) {
        card.dataset['for'] = `ready${s.index}`;
        card.replaceChildren(el('p', 'cook-card-kicker', `Step ${s.index + 1} of ${s.steps.length}`), el('p', 'cook-card-big', STEP_NAMES[step.kind]), el('div', 'cook-card-bar', ''));
        (card.lastChild as HTMLElement).append(el('span', 'cook-card-bar-fill'));
        animate(card, [{ opacity: 0, transform: 'scale(0.96)' }, { opacity: 1, transform: 'scale(1)' }], 220);
      }
      const fill = card.querySelector<HTMLElement>('.cook-card-bar-fill');
      if (fill) fill.style.transform = `scaleX(${Math.min(1, s.phaseT / Math.max(0.01, s.phaseLen))})`;
      return;
    }
    if (s.phase === 'result') {
      const r = s.results[s.index];
      if (!r) return;
      card.hidden = false;
      card.className = `cook-card is-result g-${r.grade}`;
      if (card.dataset['for'] !== `result${s.index}`) {
        card.dataset['for'] = `result${s.index}`;
        const letter = el('span', `cook-card-grade g-${r.grade}`, r.grade);
        const words = el('div', 'cook-card-words');
        words.append(el('p', 'cook-card-verdict', r.burned ? 'Burned' : VERDICT[r.kind][r.grade]), el('p', 'cook-card-score', `${STEP_NAMES[r.kind]} ${pct(r.score)}`), el('p', 'cook-card-detail', detail(r, s)));
        card.replaceChildren(letter, words);
        animate(letter, [{ transform: 'rotate(-3deg) scale(1.9)', opacity: 0 }, { transform: 'rotate(-3deg) scale(1)', opacity: 1 }], 300);
      }
      return;
    }
    card.hidden = true;
    card.dataset['for'] = '';
  };

  const buildFinal = (s: CookingRunState): void => {
    final.replaceChildren();
    const grade = s.grade ?? 'C';
    const top = el('div', 'cook-final-top');
    const stamp = el('div', `cook-final-grade g-${grade}`, grade);
    const list = el('dl', 'cook-final-list');
    for (const r of s.results) {
      const row = el('div', 'cook-final-row');
      const dd = el('dd');
      dd.append(el('span', 'cook-final-pct', pct(r.score)), el('span', `cook-final-letter g-${r.grade}`, r.grade));
      row.append(el('dt', '', r.burned ? `${STEP_NAMES[r.kind]} (burned)` : STEP_NAMES[r.kind]), dd);
      list.append(row);
    }
    const total = el('div', 'cook-final-row total');
    const tdd = el('dd');
    tdd.append(el('span', 'cook-final-pct', pct(s.score ?? 0)));
    total.append(el('dt', '', 'Dish'), tdd);
    list.append(total);
    top.append(stamp, list);
    const doneBtn = el('button', 'cook-done');
    doneBtn.type = 'button';
    doneBtn.addEventListener('click', () => deps.pointer.done());
    final.append(el('p', 'cook-final-kicker', 'Served'), top, doneBtn);
    animate(stamp, [{ transform: 'rotate(-4deg) scale(2.2)', opacity: 0 }, { transform: 'rotate(-4deg) scale(0.94)', opacity: 1, offset: 0.7 }, { transform: 'rotate(-4deg) scale(1)', opacity: 1 }], 420);
    drawDone();
  };

  let doneKey = '';
  const drawDone = (): void => {
    const btn = final.querySelector<HTMLElement>('.cook-done');
    if (!btn) return;
    const key = deps.glyphs.promptKey;
    if (key === doneKey && btn.childNodes.length > 0) return;
    doneKey = key;
    renderPromptText(btn, '{ui_confirm} Done', deps.glyphs.getBindings(), deps.glyphs.promptDevice, deps.glyphs.padFamily, 22);
  };

  const timerFor = (st: StepState): number => {
    switch (st.kind) {
      case 'chop':
      case 'stir':
      case 'heat':
        return Math.min(1, st.t / Math.max(0.01, st.duration));
      case 'season':
        return st.shakes.length > 0 ? st.current / st.shakes.length : 1;
      case 'plate':
        return Math.min(1, st.t / Math.max(0.01, st.limit));
    }
  };

  const view: CookingView = {
    root,
    get visible() {
      return visible;
    },
    show(s) {
      visible = true;
      root.hidden = false;
      stage?.root.remove();
      stage = null;
      stageIndex = -1;
      lastPhase = '';
      lastIndex = -1;
      howtoKey = '';
      final.hidden = true;
      body.hidden = false;
      const iconUrl = deps.imageUrl(`icon_dish_${s.dish.id}`);
      dishIcon.hidden = !iconUrl;
      if (iconUrl) dishIcon.src = iconUrl;
      title.textContent = s.dish.name;
      const portrait = deps.portraitUrl('miso');
      tipPortrait.hidden = !portrait;
      if (portrait) tipPortrait.style.backgroundImage = `url("${portrait}")`;
      buildChips(s);
      view.render(s, []);
    },
    hide() {
      visible = false;
      root.hidden = true;
      stage?.root.remove();
      stage = null;
    },
    setTip(text) {
      tipText = text;
      tipLine.textContent = text ?? '';
      tip.classList.toggle('empty', !text);
    },
    render(s, events) {
      if (!visible) return;
      const done = s.phase === 'done';
      kicker.textContent = done ? "Obaa Miso's stove · Done" : `Obaa Miso's stove · Step ${Math.min(s.index + 1, s.steps.length)} of ${s.steps.length}`;
      updateChips(s);
      if (done) {
        if (lastPhase !== 'done') {
          body.hidden = true;
          final.hidden = false;
          buildFinal(s);
        }
        lastPhase = 'done';
        drawDone();
        return;
      }
      const st = s.step;
      if (!st) return;
      if (stageIndex !== s.index) {
        stage?.root.remove();
        stage = buildStage(st, deps, s.dish.ingredients);
        stageSlot.prepend(stage.root);
        stageIndex = s.index;
        stepName.textContent = STEP_NAMES[st.kind];
        popAnim?.cancel();
        popAnim = null;
        pop.style.opacity = '';
        pop.textContent = '';
        popText = '';
      }
      drawHowto(st.kind);
      stage?.update(st);
      stageSlot.dataset['phase'] = s.phase;
      stageSlot.dataset['kind'] = st.kind;
      timerFill.style.transform = `scaleX(${s.phase === 'ready' ? 0 : timerFor(st)})`;
      timer.classList.toggle('late', st.kind === 'plate' && st.t > st.limit * 0.7);
      live.textContent = s.phase === 'ready' ? '' : `Score ${pct(s.stepScore)}`;
      setCard(s);
      for (const e of events) {
        if (e.step !== s.index && e.type !== 'phase') continue;
        stage?.event?.(e);
        if (e.type === 'judge' && e.judgement) {
          showPop(e.judgement);
          if (e.judgement === 'miss' || e.judgement === 'stray' || e.judgement === 'wrong') shake();
        }
        if (e.type === 'place' && e.judgement) showPop(e.judgement);
        if (e.type === 'burn') {
          showPop('burn');
          shake();
        }
      }
      lastPhase = s.phase;
      lastIndex = s.index;
    },
    tick() {
      if (!visible) return;
      if (stage) drawHowto(stage.kind);
      if (!final.hidden) drawDone();
    },
    describe() {
      const rect = panel.getBoundingClientRect();
      return {
        visible,
        stage: stage?.kind ?? null,
        kicker: kicker.textContent,
        title: title.textContent,
        stepName: stepName.textContent,
        howto: howto.textContent,
        live: live.textContent,
        pop: popText,
        tip: tipText,
        card: card.hidden ? null : card.textContent,
        final: final.hidden ? null : final.textContent,
        panel: [rect.left, rect.top, rect.right, rect.bottom].map((v) => Math.round(v)),
        lastIndex,
      };
    },
  };

  // Mouse and touch on the stage: a press (and hold for heat); the plate slots and stir buttons stop it themselves.
  stageSlot.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('.plate-slot, .stir-btn')) return;
    e.preventDefault();
    deps.pointer.down();
  });
  const up = (): void => deps.pointer.up();
  stageSlot.addEventListener('pointerup', up);
  stageSlot.addEventListener('pointerleave', up);
  stageSlot.addEventListener('pointercancel', up);
  return view;
}

/** An ingredient's icon, or a plain morsel when its art is not delivered yet. */
function foodEl(url: string | null): HTMLElement {
  if (!url) return el('span', 'food-blob');
  const img = el('img');
  img.src = url;
  img.alt = '';
  img.draggable = false;
  return img;
}

/** The result card's small print. */
function detail(r: StepResult, s: CookingRunState): string {
  const c = r.counts;
  const n = (k: Judgement): number => c[k] ?? 0;
  switch (r.kind) {
    case 'chop':
      return [`${n('perfect')} perfect`, `${n('good')} good`, `${n('miss')} missed`, ...(n('stray') ? [`${n('stray')} off beat`] : [])].join(' · ');
    case 'season':
      return [`${n('perfect')} perfect`, `${n('good')} good`, `${n('ok')} OK`, `${n('miss')} missed`].join(' · ');
    case 'stir':
      return `In the green ${pct(r.score)} of the time`;
    case 'heat':
      return r.burned ? 'The pot burned' : `In the sweet band ${pct(r.score)} of the time`;
    case 'plate': {
      const total = s.dish.ingredients.length > 0 ? n('perfect') + n('good') : 0;
      return `${total} placed · ${n('wrong')} wrong`;
    }
  }
}

function buildStage(st: StepState, deps: CookingViewDeps, ings: readonly string[]): Stage {
  switch (st.kind) {
    case 'chop':
      return chopStage(st, deps, ings);
    case 'stir':
      return stirStage(deps);
    case 'heat':
      return heatStage(st);
    case 'season':
      return seasonStage(st);
    case 'plate':
      return plateStage(st, deps);
  }
}

/** Where the cut line sits across the chop track (fraction of its width). */
const CHOP_LINE = 0.24;
/** The slowest a chop piece slides (CSS px a second): 0.3 s apart is then more than a piece's width. */
const MIN_PX_PER_SEC = 240;

function chopStage(st0: ChopState, deps: CookingViewDeps, ings: readonly string[]): Stage {
  const root = el('div', 'cook-stage stage-chop');
  const board = el('div', 'chop-board');
  const pile = el('div', 'chop-pile');
  const line = el('div', 'chop-line');
  const knife = el('div', 'chop-knife');
  knife.innerHTML = KNIFE_SVG;
  const combo = el('div', 'chop-combo');
  const lane = el('div', 'chop-lane');
  const target = el('div', 'chop-target');
  line.style.left = `${CHOP_LINE * 100}%`;
  knife.style.left = `${CHOP_LINE * 100}%`;
  target.style.left = `${CHOP_LINE * 100}%`;
  board.append(pile, target, lane, line, knife, combo);
  root.append(board);
  // The pieces: the dish's ingredients in turn (a cheese rind, a scallion, a menma strip ...).
  const marks = st0.markers.map((_, i) => {
    const m = el('div', 'chop-mark');
    const id = ings[i % ings.length] ?? '';
    const url = id ? deps.imageUrl(`icon_${id}`) : null;
    m.append(foodEl(url));
    lane.append(m);
    return m;
  });
  let sliced = 0;
  return {
    kind: 'chop',
    root,
    update(s) {
      if (s.kind !== 'chop') return;
      // Pieces move at least MIN_PX_PER_SEC, so close beats never overlap on a narrow screen (they come in later instead).
      const lanePx = Math.max(1, board.clientWidth * (1 - CHOP_LINE));
      const travel = Math.min(s.travel, lanePx / MIN_PX_PER_SEC);
      s.markers.forEach((m, i) => {
        const node = marks[i];
        if (!node) return;
        const ahead = (m.t - s.t) / travel;
        const x = CHOP_LINE + ahead * (1 - CHOP_LINE);
        const hidden = x > 1.08 || (m.result !== null && m.result !== 'miss' && s.t - m.t > 0.4) || (m.result === 'miss' && x < -0.05);
        node.style.display = hidden ? 'none' : '';
        if (hidden) return;
        const cut = m.result === 'perfect' || m.result === 'good';
        node.style.left = `${(cut ? CHOP_LINE : x) * 100}%`;
        node.classList.toggle('is-cut', cut);
        node.classList.toggle('is-miss', m.result === 'miss');
        node.classList.toggle('is-near', m.result === null && Math.abs(m.t - s.t) <= s.windows.good);
      });
      combo.textContent = s.combo >= 2 ? `x${s.combo}` : '';
    },
    event(e) {
      if (e.type !== 'judge') return;
      if (e.judgement === 'perfect' || e.judgement === 'good' || e.judgement === 'stray') {
        if (!deps.reducedMotion() && typeof knife.animate === 'function')
          knife.animate([{ transform: 'translate(-50%, -12px) rotate(-14deg)' }, { transform: 'translate(-50%, 16px) rotate(0deg)', offset: 0.35 }, { transform: 'translate(-50%, -12px) rotate(-14deg)' }], { duration: 220, easing: 'ease-out' });
      }
      if (e.judgement === 'perfect' || e.judgement === 'good') {
        sliced++;
        if (sliced <= 12) {
          const chip = el('span', `chop-slice ${e.judgement}`);
          chip.style.left = `${4 + ((sliced * 37) % 70) / 10}%`;
          chip.style.bottom = `${18 + ((sliced * 53) % 40)}%`;
          chip.style.rotate = `${((sliced * 47) % 60) - 30}deg`;
          pile.append(chip);
        }
        line.classList.remove('flash-perfect', 'flash-good');
        void line.offsetWidth;
        line.classList.add(e.judgement === 'perfect' ? 'flash-perfect' : 'flash-good');
      }
    },
  };
}

function stirStage(deps: CookingViewDeps): Stage {
  const root = el('div', 'cook-stage stage-stir');
  const pot = el('div', 'stir-pot');
  const broth = el('div', 'stir-broth');
  const swirl = el('div', 'stir-swirl');
  const spoon = el('div', 'stir-spoon');
  broth.append(swirl, spoon);
  pot.append(broth);
  const right = el('div', 'stir-right');
  const track = el('div', 'stir-track');
  const zone = el('div', 'stir-zone');
  const needle = el('div', 'stir-needle');
  track.append(zone, needle);
  const status = el('p', 'stir-status');
  const btns = el('div', 'stir-btns');
  const left = el('button', 'stir-btn', '◀');
  const rightBtn = el('button', 'stir-btn', '▶');
  left.type = 'button';
  rightBtn.type = 'button';
  left.setAttribute('aria-label', 'Steer left');
  rightBtn.setAttribute('aria-label', 'Steer right');
  for (const [b, a] of [[left, -1], [rightBtn, 1]] as const) {
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      deps.pointer.steer(a);
    });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => deps.pointer.steer(0));
  }
  btns.append(left, status, rightBtn);
  right.append(track, btns);
  root.append(pot, right);
  let spin = 0;
  let lastT = 0;
  return {
    kind: 'stir',
    root,
    update(s) {
      if (s.kind !== 'stir') return;
      const st: StirState = s;
      zone.style.left = `${(st.zone.center - st.zone.half) * 100}%`;
      zone.style.width = `${st.zone.half * 200}%`;
      needle.style.left = `${st.needle * 100}%`;
      const warm = st.t < st.warmup;
      zone.classList.toggle('is-in', st.inside && !warm);
      root.classList.toggle('is-in', st.inside && !warm);
      status.textContent = warm ? 'Get in the green' : st.inside ? 'In the green' : 'Out!';
      status.className = `stir-status${warm ? '' : st.inside ? ' in' : ' out'}`;
      // The spoon goes round faster while the needle is in the green.
      const dt = Math.max(0, st.t - lastT);
      lastT = st.t;
      spin += dt * (st.inside ? 300 : 70);
      spoon.style.transform = `rotate(${spin}deg)`;
      swirl.style.transform = `rotate(${spin * 0.6}deg)`;
    },
  };
}

function heatStage(st0: HeatState): Stage {
  const root = el('div', 'cook-stage stage-heat');
  const gauge = el('div', 'heat-gauge');
  const burn = el('div', 'heat-burn');
  const band = el('div', 'heat-band');
  const bandLabel = el('span', 'heat-band-label', 'Sweet');
  band.append(bandLabel);
  const fill = el('div', 'heat-fill');
  const tickEl = el('div', 'heat-tick');
  gauge.append(burn, band, fill, tickEl);
  burn.style.bottom = `${st0.burnAt * 100}%`;
  band.style.bottom = `${st0.band.lo * 100}%`;
  band.style.height = `${(st0.band.hi - st0.band.lo) * 100}%`;
  const scene = el('div', 'heat-scene');
  const steam = el('div', 'heat-steam');
  for (let i = 0; i < 3; i++) steam.append(el('span', `puff p${i}`));
  const pot = el('div', 'heat-pot');
  pot.append(el('span', 'heat-pot-lid'), el('span', 'heat-pot-body'));
  const flame = el('div', 'heat-flame');
  for (let i = 0; i < 3; i++) flame.append(el('span', `tongue t${i}`));
  const burner = el('div', 'heat-burner');
  const status = el('p', 'heat-status');
  scene.append(steam, pot, flame, burner, status);
  root.append(gauge, scene);
  return {
    kind: 'heat',
    root,
    update(s) {
      if (s.kind !== 'heat') return;
      fill.style.height = `${s.heat * 100}%`;
      tickEl.style.bottom = `${s.heat * 100}%`;
      const hot = s.heat > s.band.hi;
      const cold = s.heat < s.band.lo;
      const level = s.burned ? 'burned' : hot ? 'hot' : cold ? 'cold' : 'sweet';
      root.dataset['level'] = level;
      band.classList.toggle('is-in', s.inBand);
      flame.style.transform = `translateX(-50%) scale(${0.35 + s.heat * 0.9})`;
      flame.style.opacity = s.heat < 0.05 ? '0.3' : '1';
      status.textContent = s.burned ? 'Burned!' : hot ? (s.heat > s.burnAt - 0.1 ? 'Too hot! Let go!' : 'Too hot') : cold ? (s.t < s.warmup ? 'Warm it up' : 'Too cold') : 'Sweet spot';
      status.className = `heat-status ${level}`;
    },
  };
}

function seasonStage(st0: SeasonState): Stage {
  const root = el('div', 'cook-stage stage-season');
  const meter = el('div', 'season-meter');
  const W = 320;
  const H = 180;
  const cx = W / 2;
  const cy = H - 16;
  const R = 124;
  // x in [0, 1] maps to an angle from -70 to +70 degrees off straight up.
  const ang = (x: number): number => ((x - 0.5) * 140 * Math.PI) / 180;
  const pt = (x: number, r: number): [number, number] => [cx + Math.sin(ang(x)) * r, cy - Math.cos(ang(x)) * r];
  const arc = (x0: number, x1: number, r: number): string => {
    const [ax, ay] = pt(x0, r);
    const [bx, by] = pt(x1, r);
    return `M ${ax.toFixed(1)} ${ay.toFixed(1)} A ${r} ${r} 0 0 1 ${bx.toFixed(1)} ${by.toFixed(1)}`;
  };
  // The windows round the mark, in needle travel at the first swing's speed where it crosses the mark.
  const speed = (SEASON.amp * Math.cos(Math.asin((st0.mark - 0.5) / SEASON.amp)) * 2 * Math.PI) / st0.period;
  const okW = speed * SEASON.ok;
  const goodW = speed * SEASON.good;
  const perfW = speed * SEASON.perfect;
  const [mx, my] = pt(st0.mark, R + 30);
  meter.innerHTML = `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">
    <path class="season-track" d="${arc(0, 1, R)}"/>
    <path class="season-ok" d="${arc(st0.mark - okW, st0.mark + okW, R)}"/>
    <path class="season-good" d="${arc(st0.mark - goodW, st0.mark + goodW, R)}"/>
    <path class="season-perfect" d="${arc(st0.mark - perfW, st0.mark + perfW, R)}"/>
    <g class="season-needle"><line x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy - R - 8}"/><circle cx="${cx}" cy="${cy}" r="9"/></g>
  </svg>`;
  const shaker = el('div', 'season-shaker');
  shaker.innerHTML = SHAKER_SVG;
  shaker.style.left = `${(mx / W) * 100}%`;
  shaker.style.top = `${(my / H) * 100}%`;
  meter.append(shaker);
  const pips = el('div', 'season-pips');
  const pipEls = st0.shakes.map(() => {
    const p = el('span', 'season-pip');
    pips.append(p);
    return p;
  });
  const label = el('p', 'season-label');
  root.append(meter, pips, label);
  const needle = meter.querySelector<SVGGElement>('.season-needle');
  return {
    kind: 'season',
    root,
    update(s) {
      if (s.kind !== 'season') return;
      const deg = (s.needle - 0.5) * 140;
      needle?.setAttribute('transform', `rotate(${deg.toFixed(2)} ${cx} ${cy})`);
      s.shakes.forEach((sh, i) => {
        const p = pipEls[i];
        if (!p) return;
        p.className = `season-pip${sh.result ? ` j-${sh.result}` : i === s.current ? ' is-now' : ''}`;
      });
      label.textContent = s.current >= s.shakes.length ? 'Seasoned' : `Shake ${s.current + 1} of ${s.shakes.length}`;
    },
    event(e) {
      if (e.type === 'judge' && (e.judgement === 'perfect' || e.judgement === 'good' || e.judgement === 'ok')) {
        if (typeof shaker.animate === 'function') shaker.animate([{ transform: 'translate(-50%, -50%) rotate(0deg)' }, { transform: 'translate(-50%, -30%) rotate(-28deg)' }, { transform: 'translate(-50%, -50%) rotate(0deg)' }], { duration: 260 });
      }
    },
  };
}

function plateStage(st0: PlateState, deps: CookingViewDeps): Stage {
  const root = el('div', 'cook-stage stage-plate');
  const plate = el('div', 'plate-dish');
  const rim = el('div', 'plate-rim');
  plate.append(rim);
  const slots = SLOT_DIRS.map((d, i) => {
    const b = el('button', `plate-slot s-${d}`);
    b.type = 'button';
    b.setAttribute('aria-label', `Spot ${d}`);
    const n = st0.pieces.findIndex((p) => p.target === i);
    if (n >= 0) b.append(el('span', 'plate-num', String(n + 1)));
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      deps.pointer.pick(i);
    });
    plate.append(b);
    return b;
  });
  const order = el('ol', 'plate-order');
  const orderEls = st0.pieces.map((p, i) => {
    const li = el('li', 'plate-piece');
    li.append(el('span', 'plate-piece-n', String(i + 1)));
    li.append(foodEl(deps.imageUrl(`icon_${p.id}`)));
    li.append(el('span', 'plate-piece-name', ingredientName(p.id)));
    order.append(li);
    return li;
  });
  root.append(plate, order);
  const placedShown = new Set<number>();
  return {
    kind: 'plate',
    root,
    update(s) {
      if (s.kind !== 'plate') return;
      slots.forEach((b, i) => b.classList.toggle('is-cursor', s.cursor === i));
      s.pieces.forEach((p, i) => {
        orderEls[i]?.classList.toggle('is-next', i === s.next);
        orderEls[i]?.classList.toggle('is-done', p.placedAt !== null);
        if (p.placedAt !== null && !placedShown.has(i)) {
          placedShown.add(i);
          const slot = slots[p.target];
          if (!slot) return;
          slot.classList.add('is-filled');
          const piece = el('span', 'plate-food');
          piece.append(foodEl(deps.imageUrl(`icon_${p.id}`)));
          slot.append(piece);
          if (!deps.reducedMotion() && typeof piece.animate === 'function') piece.animate([{ transform: 'translateY(-30px) scale(1.3)', opacity: 0 }, { transform: 'translateY(0) scale(1)', opacity: 1 }], { duration: 240, easing: 'ease-out' });
        }
      });
    },
    event(e) {
      if (e.type === 'judge' && e.judgement === 'wrong' && e.index !== undefined) {
        const b = slots[e.index];
        if (b && typeof b.animate === 'function') b.animate([{ transform: 'translate(-50%, -50%)' }, { transform: 'translate(calc(-50% - 6px), -50%)' }, { transform: 'translate(calc(-50% + 6px), -50%)' }, { transform: 'translate(-50%, -50%)' }], { duration: 220 });
      }
    },
  };
}
