import type { MissionDef } from '../runtime/def';

/**
 * SHIELDLAB (a debug mission, not part of the story, P5-067): combat_lab as a running mission that lends the bottle-cap
 * shield (`gadget`), the way M33, M38 and M40 force it. Scenario hud_lent_gadget checks that the HUD gadget chip shows the
 * lent shield while the save's slot holds the Thread-Line. The only objective is the pocket behind the squeeze slot.
 */
export const SHIELDLAB_MISSION: MissionDef = {
  id: 'SHIELDLAB',
  title: 'Shield Lab',
  regions: ['combat_lab'],
  start: { region: 'combat_lab', anchor: 'start' },
  variant: { time: 'night', weather: 'clear', era: 'present' },
  gadget: 'bottlecap_shield',
  objectives: [{ id: 'reach_pocket', type: 'reach', text: 'Get into the pocket behind the slot', anchor: 'pocket_in', region: 'combat_lab' }],
  checkpoints: [],
  cheese: [],
  reward: 0,
};
