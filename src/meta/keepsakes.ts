import itemsJson from '../../harness/data/items.json';
import missionsJson from '../../harness/data/missions.json';
import type { Grade, SaveData } from './save';

/**
 * Keepsakes (P6-005, feel audit item 9): one small 3D thing from each core mission, on Haru's shelf by his nest. Pure: which
 * ones show for a save, and which one Haru stands at. The shelf itself is `src/hub/keepsakeShelf.ts`, the den slots are
 * `keepsakeSlot` in den/layout.ts, the shapes `src/hub/keepsakeShapes.ts`.
 */
export interface Keepsake {
  mission: string;
  id: string;
  name: string;
}

/** Every keepsake in story order (items.json `keepsakes`): a keepsake's index is its slot, so it never moves on the shelf. */
export const KEEPSAKES = itemsJson.keepsakes as readonly Keepsake[];

/** P7-214: the drawn icon on the shelf label of a keepsake that has one (the rest show the name and the mission only). */
export const KEEPSAKE_ICON: Readonly<Record<string, string>> = {
  crow_shiny: 'icon_shiny_bottlecap',
  empty_capsule: 'icon_evidence_capsule',
  bell_string: 'icon_kitten_bell',
  ledger_clip: 'icon_ledger',
  page_corner: 'icon_notebook_page',
  haori_corner: 'icon_haori_ginko',
};

/** A keepsake on the shelf for a save: its slot, the mission's title and the mission's best grade (null: none recorded). */
export interface ShelfKeepsake extends Keepsake {
  slot: number;
  title: string;
  grade: Grade | null;
}

const titleOf = (id: string): string => (missionsJson.missions as Array<{ id: string; title: string }>).find((m) => m.id === id)?.title ?? id;

/** The keepsakes of the finished core missions, in slot order. Held back side jobs have none. */
export function shelfKeepsakes(save: Pick<SaveData, 'missions'>): ShelfKeepsake[] {
  const out: ShelfKeepsake[] = [];
  KEEPSAKES.forEach((k, slot) => {
    const m = save.missions[k.mission];
    if (m?.completed === true) out.push({ ...k, slot, title: titleOf(k.mission), grade: m.bestGrade ?? null });
  });
  return out;
}

/** The label under the name: the mission's title and its best grade. */
export const keepsakeRecord = (k: Pick<ShelfKeepsake, 'grade' | 'title'>): { title: string; grade: string } => ({ title: k.title, grade: k.grade ?? '-' });

export const KEEPSAKE_REACH = {
  /** Haru within this of the shelf's front (m) reads a keepsake. */
  front: 0.34,
  /** The keepsake must be this near along the shelf (m); past it an empty stretch shows nothing. */
  along: 0.09,
  /** A neighbour must be this much nearer (m) to take over, so a rat standing between two does not flicker. */
  hold: 0.008,
} as const;

/**
 * The keepsake Haru stands at: nearest along the shelf (`at`, metres along it; `slotAt` the same for a slot) within reach.
 * `held`, the slot shown now, keeps its place until another is clearly nearer. Null over an empty stretch.
 */
export function keepsakeAt(shown: readonly ShelfKeepsake[], at: number, slotAt: (slot: number) => number, held: number | null): ShelfKeepsake | null {
  let best: ShelfKeepsake | null = null;
  let bestD = Infinity;
  for (const k of shown) {
    const d = Math.abs(slotAt(k.slot) - at) - (k.slot === held ? KEEPSAKE_REACH.hold : 0);
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  }
  return bestD <= KEEPSAKE_REACH.along ? best : null;
}
