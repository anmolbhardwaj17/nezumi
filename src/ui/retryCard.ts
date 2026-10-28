/**
 * P4-057 (Anmol 2026-10-27: "I do not know which checkpoint I restart from"): the card on the caught flow's black. It names the
 * reason, the checkpoint the run goes back to and the step it restarts at, over the fade overlay (z 40) while the black is up.
 * Plain DOM, wall clock like the fade; shots stop the flow at `fade` (`ui('retryHold')`) to show it.
 */
export interface RetryCard {
  readonly el: HTMLElement;
  show(c: { text: string; back: string; step: string | null } | null): void;
  /** What it shows now (`debug.ui('state').retryCard`), or null while it is away. */
  describe(): { text: string; back: string; step: string | null } | null;
}

export function createRetryCard(root: HTMLElement): RetryCard {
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
  el.append(reason, back, step);
  root.appendChild(el);
  let shown: { text: string; back: string; step: string | null } | null = null;
  return {
    el,
    show(c) {
      shown = c ? { ...c } : null;
      if (c) {
        reason.textContent = c.text;
        back.textContent = c.back;
        step.textContent = c.step ?? '';
        step.hidden = !c.step;
      }
      el.classList.toggle('on', c !== null);
    },
    describe: () => (shown ? { ...shown } : null),
  };
}
