/**
 * Collision groups. Rapier packs them as (membership << 16) | filter. A pair collides only when each side's filter
 * contains the other's membership, so the matrix below must be symmetric (a test checks it).
 */
export const GROUP_BITS = {
  world: 1 << 0,
  player: 1 << 1,
  ai: 1 << 2,
  trigger: 1 << 3,
  item: 1 << 4,
  /**
   * Squeeze mouth blockers (P2-091): boxes filling each squeeze gap that only a rat carrying something bulky runs into.
   * They interact with nothing in the world step; the rat's controller adds this bit to its move query while a bulky
   * carry is in the mouth (`bulkyMoveFilter`), so the refusal is physical, not only a prompt.
   */
  bulkyBlock: 1 << 5,
  /**
   * P6-029: something moving that only the camera's arm must keep out of (a falling sign): it blocks no body and no ray but the camera's.
   */
  lens: 1 << 6,
} as const;

export type GroupName = keyof typeof GROUP_BITS;
export const GROUP_NAMES = Object.keys(GROUP_BITS) as GroupName[];

/**
 * Who each group interacts with. `trigger` colliders are sensors: they report overlaps with the player, AI and items
 * but never block anything. Items are solid against the world and the player (pushable props), and against each other.
 */
export const GROUP_INTERACTS: Record<GroupName, readonly GroupName[]> = {
  world: ['player', 'ai', 'item'],
  player: ['world', 'ai', 'item', 'trigger'],
  ai: ['world', 'player', 'ai', 'trigger'],
  trigger: ['player', 'ai', 'item'],
  item: ['world', 'player', 'item', 'trigger'],
  bulkyBlock: [],
  lens: [],
};

const maskOf = (names: readonly GroupName[]): number => names.reduce((m, n) => m | GROUP_BITS[n], 0);

/** Rapier interaction-groups value for a collider that belongs to `group`. */
export function interactionGroups(group: GroupName): number {
  return ((GROUP_BITS[group] << 16) | maskOf(GROUP_INTERACTS[group])) >>> 0;
}

/** True when two groups can collide (or overlap, for sensors) under the matrix. */
export function groupsInteract(a: GroupName, b: GroupName): boolean {
  const ga = interactionGroups(a);
  const gb = interactionGroups(b);
  return ((ga >>> 16) & (gb & 0xffff)) !== 0 && ((gb >>> 16) & (ga & 0xffff)) !== 0;
}

/**
 * Query filter for the camera: hits only `world` colliders (not the player, AI, items or triggers). Membership is the
 * player bit, which every world collider lists in its filter, and the filter is the world bit plus `lens`.
 */
export function cameraQueryGroups(): number {
  return ((GROUP_BITS.player << 16) | GROUP_BITS.world | GROUP_BITS.lens) >>> 0;
}

/** Groups of a `lens` collider (P6-029): member of `lens`, answering only queries made as the player whose filter lists `lens`: the camera's. */
export function lensGroups(): number {
  return ((GROUP_BITS.lens << 16) | GROUP_BITS.player) >>> 0;
}

/** Groups of a squeeze mouth blocker (P2-091): member of `bulkyBlock`, answering only queries made as the player. */
export function bulkyBlockGroups(): number {
  return ((GROUP_BITS.bulkyBlock << 16) | GROUP_BITS.player) >>> 0;
}

/** Move query filter for the player's controller while it carries something bulky: the player's own plus the squeeze blockers. */
export function bulkyMoveFilter(): number {
  return (interactionGroups('player') | GROUP_BITS.bulkyBlock) >>> 0;
}
