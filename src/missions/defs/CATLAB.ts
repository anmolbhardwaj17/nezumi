import type { MissionDef } from '../runtime/def';

/**
 * CATLAB (a debug mission, not part of the story, P2-023): the stealth lab with a sleeping alley cat on a crate and no
 * cook. Reach the cat's lane (checkpoint `cp_lane`), then the far corner. It exists so the cat's pounce catch runs the
 * real caught flow (toast, back at the checkpoint) before M04 uses cats (scenario stealth_lab_cat).
 */
export const CATLAB_MISSION: MissionDef = {
  id: 'CATLAB',
  title: 'Cat Lab',
  regions: ['stealth_lab_cat'],
  start: { region: 'stealth_lab_cat', anchor: 'start' },
  variant: { time: 'night', weather: 'clear', era: 'present' },
  objectives: [
    { id: 'reach_lane', type: 'reach', text: 'Get to the lane by the cat', anchor: 'cat_lane_w', region: 'stealth_lab_cat' },
    // The far corner, well away from the cat: walking the lane never finishes the mission by accident.
    { id: 'reach_corner', type: 'reach', text: 'Reach the far corner', anchor: 'far_corner', region: 'stealth_lab_cat', after: ['reach_lane'] },
  ],
  checkpoints: [{ id: 'cp_lane', region: 'stealth_lab_cat', anchor: 'cat_lane_w', done: ['reach_lane'] }],
  cheese: [],
  reward: 0,
};
