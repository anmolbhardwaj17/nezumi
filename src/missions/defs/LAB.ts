import type { MissionDef } from '../runtime/def';

/**
 * LAB mission (a debug mission, not part of the story): the stealth lab with a reach objective, a checkpoint and the
 * night cook (spawned by the region). It exists so the catch (`mission:event` caught, a failed mission with reason
 * `caught`) and the fast restart from the checkpoint can be verified without a story mission (scenario stealth_lab_alert).
 */
export const LAB_MISSION: MissionDef = {
  id: 'LAB',
  title: 'Stealth Lab',
  regions: ['stealth_lab'],
  start: { region: 'stealth_lab', anchor: 'start' },
  variant: { time: 'night', weather: 'clear', era: 'present' },
  objectives: [
    { id: 'reach_crate', type: 'reach', text: 'Slip behind the crate', anchor: 'squeak_spot', region: 'stealth_lab' },
    // The far corner, away from the lamp pools and the cook's posts: the scripts that pace in a pool must not complete the mission by accident (a results screen pauses the game).
    { id: 'reach_corner', type: 'reach', text: 'Reach the far corner', anchor: 'far_corner', region: 'stealth_lab', after: ['reach_crate'] },
  ],
  checkpoints: [{ id: 'cp_crate', region: 'stealth_lab', anchor: 'squeak_spot', done: ['reach_crate'] }],
  cheese: [
    { id: 'cheese_1', region: 'stealth_lab', at: [-2.2, 0, 0.4] },
    { id: 'cheese_2', region: 'stealth_lab', at: [-0.2, 0, -2.4] },
    { id: 'cheese_3', region: 'stealth_lab', at: [2.5, 0, 2.5] },
  ],
  reward: 1,
};
