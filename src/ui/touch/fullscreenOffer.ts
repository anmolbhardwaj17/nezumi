import { el } from '../menu/dom';

/**
 * P7-007: on a phone or tablet, the first touch offers full screen (decisions.md 2026-10-08 "Landscape on phones and
 * tablets, fullscreen everywhere"). A small card at the top right, left of the pause button: "Full screen?" with Yes and Not now. The tap
 * on Yes is the user gesture the browser needs, and entering asks for the landscape lock (FullscreenController).
 * It never covers the controls and never blocks play: it goes away on its own after OFFER_MS. Not now is remembered.
 * Where the page cannot go full screen (iPhone Safari) nothing is offered: the title shows the home screen tip instead.
 */
export const OFFER_MS = 9000;
const DECLINED_KEY = 'nezumi.fullscreenOffer';

export interface OfferFullscreen {
  readonly supported: boolean;
  readonly active: boolean;
  enter(): Promise<boolean>;
}

export interface FullscreenOffer {
  /** A touch happened (the first one shows the card if full screen is possible and was not declined). */
  noteTouch(): void;
  readonly visible: boolean;
  readonly element: HTMLElement;
  describe(): { visible: boolean; offered: boolean; declined: boolean };
  dispose(): void;
}

/** Pure rule: offer once per page, only where full screen works and is off, and not after a Not now. */
export function shouldOffer(o: { offered: boolean; declined: boolean; supported: boolean; active: boolean }): boolean {
  return !o.offered && !o.declined && o.supported && !o.active;
}

export function createFullscreenOffer(parent: HTMLElement, fs: OfferFullscreen): FullscreenOffer {
  let declined = false;
  try {
    declined = localStorage.getItem(DECLINED_KEY) === 'no';
  } catch {
    /* storage blocked: offer again next time */
  }
  let offered = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const root = el('div', 'fs-offer');
  root.hidden = true;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Play in full screen?');
  const text = el('span', 'fs-offer-text', 'Full screen?');
  const yes = el('button', 'fs-offer-btn fs-offer-yes', 'Yes');
  const no = el('button', 'fs-offer-btn fs-offer-no', 'Not now');
  yes.type = no.type = 'button';
  root.append(text, yes, no);
  parent.append(root);
  const hide = (): void => {
    root.hidden = true;
    if (timer) clearTimeout(timer);
    timer = null;
  };
  yes.addEventListener('click', (e) => {
    e.stopPropagation();
    hide();
    void fs.enter();
  });
  no.addEventListener('click', (e) => {
    e.stopPropagation();
    hide();
    declined = true;
    try {
      localStorage.setItem(DECLINED_KEY, 'no');
    } catch {
      /* not remembered */
    }
  });
  return {
    noteTouch() {
      if (!shouldOffer({ offered, declined, supported: fs.supported, active: fs.active })) return;
      offered = true;
      root.hidden = false;
      timer = setTimeout(hide, OFFER_MS);
    },
    get visible() {
      return !root.hidden;
    },
    element: root,
    describe: () => ({ visible: !root.hidden, offered, declined }),
    dispose() {
      hide();
      root.remove();
    },
  };
}
