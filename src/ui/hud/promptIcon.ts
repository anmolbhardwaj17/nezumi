/**
 * P7-214: the small picture on an interact prompt pill. A focus gets an icon when it is a thing the story gave a drawn icon:
 * a Thread-Line hook, a sneak takedown, a valve wheel, a bundle of cables, a bolt, a cage's lock string, the cooking pot.
 * Pure: the focus id and the verb in, an image id out (null: the pill stays a key and a word).
 */
export function promptIconId(focusId: string | null, verb: string): string | null {
  if (focusId?.startsWith('hook:')) return 'icon_hook_point';
  if (focusId?.startsWith('takedown:')) return 'icon_sneak_takedown';
  if (verb === 'Hold to turn') return 'icon_valve_wheel';
  if (verb === 'Cook') return 'icon_cooking_pot';
  if (/\bcables?\b/i.test(verb)) return 'icon_cable_bundle';
  if (/\bbolt\b/i.test(verb)) return 'icon_neon_bolt';
  if (/\bstring\b/i.test(verb) || /^Free (Tetsu|the prisoner)$/.test(verb)) return 'icon_cage_lock_string';
  return null;
}
