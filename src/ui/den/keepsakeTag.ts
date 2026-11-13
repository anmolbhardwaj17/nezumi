import { el } from '../menu/dom';

/** What the shelf's label shows (P6-005). */
export interface KeepsakeTagInfo {
  name: string;
  mission: string;
  /** The mission's best grade, or "-" when none is on record. */
  grade: string;
  /** P7-214: the drawn icon's url, or null (none for this keepsake, or not delivered). */
  icon?: string | null;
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
  const icon = el('img', 'den-keepsake-icon') as HTMLImageElement;
  icon.alt = '';
  icon.width = 56;
  icon.height = 56;
  icon.draggable = false;
  icon.hidden = true;
  const text = el('div', 'den-keepsake-text');
  const name = el('p', 'den-keepsake-name', '');
  const mission = el('p', 'den-keepsake-mission', '');
  text.append(name, mission);
  const stamp = el('div', 'den-keepsake-grade');
  const letter = el('span', 'den-keepsake-letter', '');
  stamp.append(el('span', 'den-keepsake-best', 'Best'), letter);
  root.append(icon, text, stamp);
  parent.append(root);
  let last: KeepsakeTagInfo | null = null;
  return {
    root,
    update(info) {
      if (info?.name === last?.name && info?.grade === last?.grade && (info?.icon ?? null) === (last?.icon ?? null)) return;
      last = info;
      root.hidden = info === null;
      if (!info) return;
      name.textContent = info.name;
      mission.textContent = info.mission;
      letter.textContent = info.grade;
      icon.hidden = !info.icon;
      if (info.icon) icon.src = info.icon;
    },
    describe() {
      const r = root.hidden ? null : root.getBoundingClientRect();
      return { visible: !root.hidden, name: last?.name ?? null, mission: last?.mission ?? null, grade: last?.grade ?? null, rect: r ? [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] : null };
    },
  };
}
