import { describe, expect, it } from 'vitest';
import { GROUP_NAMES, groupsInteract, interactionGroups } from './groups';

describe('collision groups', () => {
  it('has distinct single-bit memberships packed in the high 16 bits', () => {
    const seen = new Set<number>();
    for (const g of GROUP_NAMES) {
      const member = interactionGroups(g) >>> 16;
      expect(member & (member - 1)).toBe(0);
      seen.add(member);
    }
    expect(seen.size).toBe(GROUP_NAMES.length);
  });

  it('is symmetric', () => {
    for (const a of GROUP_NAMES) for (const b of GROUP_NAMES) expect(groupsInteract(a, b)).toBe(groupsInteract(b, a));
  });

  it('matches the design matrix', () => {
    expect(groupsInteract('player', 'world')).toBe(true);
    expect(groupsInteract('ai', 'world')).toBe(true);
    expect(groupsInteract('player', 'ai')).toBe(true);
    expect(groupsInteract('player', 'trigger')).toBe(true);
    expect(groupsInteract('trigger', 'world')).toBe(false);
    expect(groupsInteract('trigger', 'trigger')).toBe(false);
    expect(groupsInteract('world', 'world')).toBe(false);
    expect(groupsInteract('item', 'player')).toBe(true);
    // Squeeze blockers (P2-091) never touch anything in the world step; only a bulky carry's move query sees them.
    for (const g of GROUP_NAMES) expect(groupsInteract('bulkyBlock', g)).toBe(false);
  });
});
