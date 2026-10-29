import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCRAPS } from '../../missions/m02/data';
import { CAPSULE } from '../../missions/m04/capsule';
import { SHINY_IDS } from '../../missions/m22/data';
import { FISH_CAKE } from '../../missions/m24/data';
import { carryName, itemNameOf } from './carryName';
import { MARKER_HOLD_M, markerDistance } from './layout';

/** Every `carry: { itemId: '<id>' ... }` literal in the game source (tests left out). */
function literalCarryItemIds(dir: string, out: Set<string> = new Set()): Set<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) literalCarryItemIds(p, out);
    else if (/\.ts$/.test(name) && !/\.test\.ts$/.test(name)) {
      for (const m of readFileSync(p, 'utf8').matchAll(/carry:\s*\{\s*itemId:\s*'([a-z0-9_]+)'/g)) if (m[1]) out.add(m[1]);
    }
  }
  return out;
}

describe('carry chip names (P5-041)', () => {
  it('shows the items.json name, not the prop id', () => {
    expect(carryName('scrap_noodle', 'noodle_clump')).toBe('Noodle clump');
    expect(carryName('scrap_chashu', 'chashu_end')).toBe('Chashu end');
    expect(carryName('scrap_rind', 'cheese_rind')).toBe('Cheese rind');
    expect(carryName('item_bottle_cap', 'shiny_cap')).toBe('Bottle cap');
  });

  it('leaves a parenthetical note out of the name', () => {
    expect(itemNameOf('soy_drop')).toBe('Soy sauce drop');
    expect(itemNameOf('fish_bone')).toBe('Fish bone');
  });

  it('falls back to the prop id without an item id or a name', () => {
    expect(carryName('item_pachinko_ball')).toBe('pachinko ball');
    expect(carryName('debug_crumb', null)).toBe('debug crumb');
    expect(carryName('mystery_box', 'not_an_item')).toBe('mystery box');
  });

  it('names every carried prop of the playable missions', () => {
    const ids = new Set<string>([...SCRAPS.map((s) => s.itemId), CAPSULE.itemId, FISH_CAKE.itemId, ...SHINY_IDS.map((k) => `shiny_${k}`)]);
    for (const id of literalCarryItemIds(join(__dirname, '../..'))) ids.add(id);
    expect(ids.size).toBeGreaterThan(8);
    const missing = [...ids].filter((id) => itemNameOf(id) === null);
    expect(missing).toEqual([]);
  });
});

describe('objective marker hold distance (P5-041)', () => {
  const chashu = [0.33, 1.27, -1.935];
  it('counts height: a rat on the range top under the back shelf still sees the marker', () => {
    const under = [0.3, 0.95, -1.9];
    expect(Math.hypot(chashu[0]! - under[0]!, chashu[2]! - under[2]!)).toBeLessThan(MARKER_HOLD_M);
    expect(markerDistance(under, chashu)).toBeGreaterThan(MARKER_HOLD_M);
  });
  it('hides when the rat is really at the target', () => {
    expect(markerDistance([0.2, 1.27, -1.935], chashu)).toBeLessThan(MARKER_HOLD_M);
  });
});
