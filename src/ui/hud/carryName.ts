import itemsJson from '../../../harness/data/items.json';

/**
 * P5-041: the name the HUD carry chip shows for the thing in the rat's mouth. The carried prop's `carry.itemId` is looked up
 * in items.json (every section with `{id, name}` rows: ingredients, gadgets, carry_items, ...); a parenthetical note in a
 * name ("Soy sauce drop (in a fish-shaped soy bottle)") is left out. Without an itemId or a name, a prop id `item_<name>`
 * shows `<name>`, and any other prop id shows with its underscores as spaces.
 */
const NAMES: ReadonlyMap<string, string> = (() => {
  const out = new Map<string, string>();
  for (const v of Object.values(itemsJson as Record<string, unknown>)) {
    if (!Array.isArray(v)) continue;
    for (const row of v) {
      const r = row as { id?: unknown; name?: unknown };
      if (typeof r.id === 'string' && typeof r.name === 'string' && !out.has(r.id)) out.set(r.id, r.name);
    }
  }
  return out;
})();

/** The items.json name for an item id, without a trailing parenthetical note, or null when it has none. */
export function itemNameOf(itemId: string): string | null {
  const n = NAMES.get(itemId);
  return n ? n.replace(/\s*\([^)]*\)\s*$/, '').trim() : null;
}

/** The carry chip's text for prop `propId` holding item `itemId` (either may be missing). */
export function carryName(propId: string, itemId?: string | null): string {
  const named = itemId ? itemNameOf(itemId) : null;
  if (named) return named;
  return propId.replace(/^item_/, '').replace(/_/g, ' ');
}

/**
 * P7-214: the drawn icon of a carried thing, by its items.json id (or its prop id): the Karasu trade items, Mori's notebook page,
 * Gonzo's ledger, a confiscated capsule tube. Null: no art for it (the chip shows the name only).
 */
const CARRY_ICON: Readonly<Record<string, string>> = {
  shiny_cap: 'icon_shiny_bottlecap',
  shiny_ball: 'icon_shiny_pachinko_ball',
  page: 'icon_notebook_page',
  gonzo_ledger: 'icon_ledger',
  capsule_tube: 'icon_evidence_capsule',
};

export function carryIconId(propId: string, itemId?: string | null): string | null {
  return (itemId ? CARRY_ICON[itemId] : undefined) ?? CARRY_ICON[propId] ?? null;
}
