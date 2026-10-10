import type { MissionDef } from '../runtime/def';

/**
 * CUT mission (a debug mission, not part of the story, P2-032): the cutscene sequencer inside a mission. It opens on the
 * test cutscene TEST_cut in the den (three camera shots, lines, Haru placed, walking, posed, looking and in a bandana at
 * the end), and the cutscene objective completes when it ends or is skipped; then Haru walks from Tetsu's mat (where the
 * cutscene leaves him) to the pups. `verify --mission CUT` proves the autopilot passes through the cutscene; the
 * cutscene_test scenario proves the skip.
 */
export const CUT_MISSION: MissionDef = {
  id: 'CUT',
  title: 'Cutscene Test',
  regions: ['den'],
  start: { region: 'den', anchor: 'spawn_nest' },
  variant: { time: 'night', weather: 'rain', era: 'present' },
  objectives: [
    { id: 'cut_intro', type: 'cutscene', text: 'Watch the scene', cutscene: 'TEST_cut', region: 'den' },
    { id: 'cut_walk', type: 'reach', text: 'Walk over to the pups', anchor: 'a_pups', region: 'den', after: ['cut_intro'] },
  ],
  checkpoints: [],
  cheese: [
    { id: 'cheese_stall', region: 'den', at: [-0.3, 0, 1.4] },
    { id: 'cheese_shrine', region: 'den', at: [-2.3, 0.4, -1.58] },
    { id: 'cheese_bench', region: 'den', at: [2.0, 0, -1.3] },
  ],
  reward: 1,
};
