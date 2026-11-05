import { el } from '../menu/dom';

/** What the shelf's label shows (P6-005). */
export interface KeepsakeTagInfo {
  name: string;
  mission: string;
  /** The mission's best grade, or "-" when none is on record. */
  grade: string;
}

export interface KeepsakeTag {
  readonly root: HTMLElement;
  /** Null hides it. */
  update(info: KeepsakeTagInfo | null): void;
  describe(): { visible: boolean; name: string | null; mission: string | null; grade: string | null; rect: [number, number, number, number] | null };
}

/** The label at the bottom of the screen while Haru stands at a keepsake: its name, the mission and the best grade. */
export function createKeepsakeTag(parent: HTMLElement): KeepsakeTag {
  const root = el('div', 'den-keepsake');
  root.hidden = true;
  const text = el('div', 'den-keepsake-text');
  const name = el('p', 'den-keepsake-name', '');
  const mission = el('p', 'den-keepsake-mission', '');
  text.append(name, mission);
  const stamp = el('div', 'den-keepsake-grade');
  const letter = el('span', 'den-keepsake-letter', '');
  stamp.append(el('span', 'den-keepsake-best', 'Best'), letter);
  root.append(text, stamp);
  parent.append(root);
  let last: KeepsakeTagInfo | null = null;
  return {
    root,
    update(info) {
      if (info?.name === last?.name && info?.grade === last?.grade) return;
      last = info;
      root.hidden = info === null;
      if (!info) return;
      name.textContent = info.name;
      mission.textContent = info.mission;
      letter.textContent = info.grade;
    },
    describe() {
      const r = root.hidden ? null : root.getBoundingClientRect();
      return { visible: !root.hidden, name: last?.name ?? null, mission: last?.mission ?? null, grade: last?.grade ?? null, rect: r ? [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] : null };
    },
  };
}
