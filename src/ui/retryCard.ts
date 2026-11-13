import type { RetryChoice } from '../missions/runtime/retry';

/**
 * P4-057 (Anmol 2026-10-27: "I do not know which checkpoint I restart from"): the card on the caught flow's black. It names the
 * reason, the checkpoint the run goes back to and the step it restarts at, over the fade overlay (z 40) while the black is up.
 * Plain DOM, wall clock like the fade; shots stop the flow at `fade` (`ui('retryHold')`) to show it.
 *
 * P7-171: after three fails in a row at one checkpoint the card also offers two buttons, Retry (focused) and Skip this part.
 * The flow waits on the black for the pick (`choose`): left and right (or up and down) move the focus, confirm picks, a
 * click picks. Never automatic.
 */
export interface RetryCardContent {
  text: string;
  back: string;
  step: string | null;
  /** P7-171: show Retry and Skip this part. */
  offer?: boolean;
}

export interface RetryCardState extends RetryCardContent {
  offer: boolean;
  /** P7-171: the focused button while the offer shows, and whether the card waits for a pick now. */
  focus: RetryChoice | null;
  choosing: boolean;
  /** Screen boxes of the two buttons ([x0, y0, x1, y1] CSS px), for the layout checks. */
  buttons: Partial<Record<RetryChoice, number[]>>;
}

export interface RetryCard {
  readonly el: HTMLElement;
  show(c: RetryCardContent | null): void;
  /** What it shows now (`debug.ui('state').retryCard`), or null while it is away. */
  describe(): RetryCardState | null;
  /** P7-171: waits for the player's pick on a card that shows the offer (Retry at once on a card without it). */
  choose(): Promise<RetryChoice>;
  readonly choosing: boolean;
  /** Input while choosing: move the focus (any direction flips it), confirm the focused button. */
  nav(): void;
  confirm(): void;
  /** Picks directly (a click, or a debug pick). */
  pick(c: RetryChoice): void;
}

/** A confirm this soon after the pick opens is ignored: a jump press held through the fade must not pick Retry by accident. */
export const CHOICE_ARM_MS = 350;

/** The card's opacity transition (styles.css `.retry-card`), ms. */
const CARD_FADE_MS = 220;

export function createRetryCard(root: HTMLElement, now: () => number = () => performance.now()): RetryCard {
  const el = document.createElement('div');
  el.id = 'retry-card';
  el.className = 'retry-card';
  el.setAttribute('aria-live', 'polite');
  const reason = document.createElement('div');
  reason.className = 'retry-card-reason';
  const back = document.createElement('div');
  back.className = 'retry-card-back';
  const step = document.createElement('div');
  step.className = 'retry-card-step';
  const choices = document.createElement('div');
  choices.className = 'retry-card-choices';
  choices.setAttribute('role', 'group');
  choices.setAttribute('aria-label', 'Retry or skip this part');
  const mkButton = (id: RetryChoice, label: string): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `retry-card-btn retry-card-${id}`;
    b.dataset['choice'] = id;
    b.textContent = label;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      api.pick(id);
    });
    b.addEventListener('pointerenter', () => setFocus(id));
    return b;
  };
  const retryBtn = mkButton('retry', 'Retry');
  const skipBtn = mkButton('skip', 'Skip this part');
  const costNote = document.createElement('div');
  costNote.className = 'retry-card-cost';
  costNote.textContent = 'Skipping caps the grade at B';
  choices.append(retryBtn, skipBtn);
  // Hidden until a card offers the skip: the card is a full screen child, so idle buttons must never take a click.
  choices.hidden = true;
  costNote.hidden = true;
  el.append(reason, back, step, choices, costNote);
  root.appendChild(el);

  let shown: RetryCardContent | null = null;
  let focus: RetryChoice = 'retry';
  let waiter: ((c: RetryChoice) => void) | null = null;
  let armedAt = 0;
  const offerOn = (): boolean => shown?.offer === true;
  const setFocus = (c: RetryChoice): void => {
    focus = c;
    retryBtn.classList.toggle('focus', c === 'retry');
    skipBtn.classList.toggle('focus', c === 'skip');
  };
  const box = (b: HTMLElement): number[] => {
    const r = b.getBoundingClientRect();
    return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)];
  };

  let upTimer: ReturnType<typeof setTimeout> | null = null;
  const api: RetryCard = {
    el,
    show(c) {
      shown = c ? { ...c } : null;
      if (c) {
        reason.textContent = c.text;
        back.textContent = c.back;
        step.textContent = c.step ?? '';
        step.hidden = !c.step;
      }
      const offer = c?.offer === true;
      choices.hidden = !offer;
      costNote.hidden = !offer;
      el.classList.toggle('offer', offer);
      if (offer) setFocus('retry');
      el.classList.toggle('on', c !== null);
      // P7-219: the world prompt under the card stays off (`body.retry-card-up`, styles.css) until the card's own fade out ends.
      if (c) {
        if (upTimer !== null) clearTimeout(upTimer);
        upTimer = null;
        document.body.classList.add('retry-card-up');
      } else if (upTimer === null && document.body.classList.contains('retry-card-up')) {
        const drop = (): void => {
          if (upTimer !== null) clearTimeout(upTimer);
          upTimer = null;
          el.removeEventListener('transitionend', onEnd);
          if (!el.classList.contains('on')) document.body.classList.remove('retry-card-up');
        };
        const onEnd = (e: TransitionEvent): void => {
          if (e.propertyName === 'opacity') drop();
        };
        el.addEventListener('transitionend', onEnd);
        // No transition (reduced motion, or a card that never came up) means no event: a wall timer covers it.
        upTimer = setTimeout(drop, CARD_FADE_MS + 200);
      }
      // A card taken away mid pick retries (the flow is gone).
      if (!c && waiter) api.pick('retry');
    },
    describe: () => (shown ? { ...shown, offer: offerOn(), focus: offerOn() ? focus : null, choosing: waiter !== null, buttons: offerOn() ? { retry: box(retryBtn), skip: box(skipBtn) } : {} } : null),
    choose() {
      if (!offerOn()) return Promise.resolve('retry');
      setFocus('retry');
      armedAt = now();
      el.classList.add('choosing');
      return new Promise<RetryChoice>((resolve) => {
        waiter = resolve;
      });
    },
    get choosing() {
      return waiter !== null;
    },
    nav() {
      if (!waiter) return;
      setFocus(focus === 'retry' ? 'skip' : 'retry');
    },
    confirm() {
      if (!waiter || now() - armedAt < CHOICE_ARM_MS) return;
      api.pick(focus);
    },
    pick(c) {
      const w = waiter;
      if (!w) return;
      waiter = null;
      el.classList.remove('choosing');
      setFocus(c);
      w(c);
    },
  };
  return api;
}
