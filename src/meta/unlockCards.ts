import type { CosmeticId, SocketName } from '../actors/rat';
import { buffText } from './kitchen';
import { isDishId, isGadgetId, isShopCosmetic, isThrowableId, unlockName } from './rewards';
import { cosmeticById, WEARABLE } from './shop';

/** One card beside the results (P6-004). */
export interface UnlockCard {
  kind: 'cosmetic' | 'dish' | 'gadget';
  /** The items.json ids on this card. */
  ids: string[];
  title: string;
  sub: string;
  /** The item's icon id (dishes and gadgets; a cosmetic with no 3D item yet). */
  icon: string | null;
  /** What Haru wears on the turning preview. Empty: no preview. */
  wear: Array<[SocketName, CosmeticId]>;
}

const COSMETIC_SUB = (ids: readonly string[]): string => (ids.some(isShopCosmetic) ? "Now at Obaa Miso's stall" : 'Yours. Wear it from the wardrobe');

/**
 * The cards for a run's unlocks (`applyMissionRewards` ids), dishes last so the rat stays on top: every cosmetic on one card
 * and on one Haru (M04 gives two, in two slots; a second item for a slot only joins the title), then one card per dish and
 * per gadget. An id that is none of these has no card.
 */
export function unlockCards(ids: readonly string[]): UnlockCard[] {
  const cosmetics = ids.filter((id) => !isDishId(id) && !isGadgetId(id) && cosmeticById(id));
  const out: UnlockCard[] = [];
  if (cosmetics.length > 0) {
    const wear = new Map<SocketName, CosmeticId>();
    for (const id of cosmetics) {
      const slot = cosmeticById(id)?.slot as SocketName | undefined;
      const item = WEARABLE[id];
      if (slot && item && !wear.has(slot)) wear.set(slot, item);
    }
    out.push({
      kind: 'cosmetic',
      ids: cosmetics,
      title: cosmetics.map(unlockName).join(', '),
      sub: COSMETIC_SUB(cosmetics),
      icon: `icon_${cosmetics[0]}`,
      wear: [...wear],
    });
  }
  for (const id of ids) {
    if (isGadgetId(id)) out.push({ kind: 'gadget', ids: [id], title: unlockName(id), sub: isThrowableId(id) ? 'In your pouch' : "New gadget. Pick it at Denki's bench", icon: `icon_${id}`, wear: [] });
  }
  for (const id of ids) {
    if (isDishId(id)) out.push({ kind: 'dish', ids: [id], title: unlockName(id), sub: buffText(id), icon: `icon_dish_${id}`, wear: [] });
  }
  return out;
}
