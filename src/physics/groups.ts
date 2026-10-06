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
 * player bit, which every world collider lists in its filter, and the filter is the world bit.
 */
export function cameraQueryGroups(): number {
  return ((GROUP_BITS.player << 16) | GROUP_BITS.world) >>> 0;
}
