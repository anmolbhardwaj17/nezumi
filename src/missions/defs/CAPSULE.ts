import type { MissionDef } from '../runtime/def';
import { CAPSULE_SEEN } from '../runtime/retry';

/**
 * CAPSULE (a debug mission, not part of the story, P2-113): the stealth lab with the LAB objectives, where the rat stands
 * in for a courier carrying the capsule. Being seen (the cook goes alert, a `detected` event) fails the run with reason
 * `capsule_seen`, the rule M04 will use. It exists so the caught flow's "Seen with the capsule" toast and checkpoint
 * restart are verified before M04 is built (scenario caught_flow_reasons).
 */
export const CAPSULE_MISSION: MissionDef = {
  id: 'CAPSULE',
  title: 'Capsule Run',
  regions: ['stealth_lab'],
  start: { region: 'stealth_lab', anchor: 'start' },
  variant: { time: 'night', weather: 'clear', era: 'present' },
  objectives: [
    { id: 'reach_crate', type: 'reach', text: 'Slip behind the crate', anchor: 'squeak_spot', region: 'stealth_lab' },
    { id: 'reach_corner', type: 'reach', text: 'Carry the capsule to the far corner, unseen', anchor: 'far_corner', region: 'stealth_lab', after: ['reach_crate'] },
  ],
  checkpoints: [{ id: 'cp_crate', region: 'stealth_lab', anchor: 'squeak_spot', done: ['reach_crate'] }],
  cheese: [],
  reward: 0,
  onEvent: (e, api) => {
    if (e.type === 'detected') api.fail(CAPSULE_SEEN);
  },
};
