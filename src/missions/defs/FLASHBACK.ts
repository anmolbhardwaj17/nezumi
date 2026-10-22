import type { MissionDef } from '../runtime/def';

/**
 * FLASHBACK mission (P4-010, a debug mission, not part of the story): the den thirty years ago with the player as young
 * Tetsu (`playAs`), so the flashback presentation can be checked before M24 and M28 are built (scenario
 * flashback_present): the "Thirty years ago" card at the start, the sepia grade with grain and vignette, the flashback
 * music, no gadget, throwable or cosmetic on young Tetsu, and Haru back with his loadout once it is over.
 */
export const FLASHBACK_MISSION: MissionDef = {
  id: 'FLASHBACK',
  title: 'Thirty Years Ago',
  regions: ['den'],
  start: { region: 'den', anchor: 'spawn_nest' },
  variant: { time: 'night', weather: 'clear', era: 'past' },
  playAs: 'young_tetsu',
  objectives: [{ id: 'reach_ladder', type: 'reach', text: 'Walk to the chopstick ladder', anchor: 'a_ladder', radius: 0.35, region: 'den' }],
  checkpoints: [],
  cheese: [],
  reward: 0,
};
