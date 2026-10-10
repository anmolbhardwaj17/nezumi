import { el, iconImg } from '../menu/dom';

/** What the den corner shows (P2-026): the clan rank title, the cheese purse and a hint toward the next job. */
export interface DenHudInfo {
  rank: string;
  cheese: number;
  /** "Talk to Ginko for your next job", or null when there is no new job. */
  hint: string | null;
}

export interface DenHud {
  readonly root: HTMLElement;
  setVisible(on: boolean): void;
  update(info: DenHudInfo): void;
  describe(): { visible: boolean; rank: string; cheese: number; hint: string | null; rect: [number, number, number, number] | null };
}

/** A small ink panel in the top left corner of the den (where the objective tracker sits in a mission). */
export function createDenHud(parent: HTMLElement, imageUrl: (id: string) => string | null): DenHud {
  const root = el('div', 'den-hud');
  root.hidden = true;
  const kicker = el('p', 'den-hud-kicker', 'Nezumi-gumi den');
  const rankRow = el('p', 'den-hud-row');
  const rankValue = el('span', 'den-hud-rank', '');
  rankRow.append(el('span', 'den-hud-label', 'Rank'), rankValue);
  const cheeseRow = el('p', 'den-hud-row');
  const cheeseValue = el('span', 'den-hud-cheese', '0');
  const icon = iconImg(imageUrl('icon_cheese'), 22, '');
  cheeseRow.append(el('span', 'den-hud-label', 'Cheese'));
  const purse = el('span', 'den-hud-purse');
  if (icon) purse.append(icon);
  purse.append(cheeseValue);
  cheeseRow.append(purse);
  const hint = el('p', 'den-hud-hint', '');
  root.append(kicker, rankRow, cheeseRow, hint);
  parent.append(root);
  let last: DenHudInfo = { rank: '', cheese: 0, hint: null };
  return {
    root,
    setVisible(on) {
      if (root.hidden === !on) return;
      root.hidden = !on;
    },
    update(info) {
      if (info.rank === last.rank && info.cheese === last.cheese && info.hint === last.hint) return;
      last = { ...info };
      rankValue.textContent = info.rank;
      cheeseValue.textContent = String(info.cheese);
      hint.textContent = info.hint ?? '';
      hint.hidden = info.hint === null;
    },
    describe() {
      const r = root.hidden ? null : root.getBoundingClientRect();
      return { visible: !root.hidden, rank: last.rank, cheese: last.cheese, hint: last.hint, rect: r ? [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] : null };
    },
  };
}
