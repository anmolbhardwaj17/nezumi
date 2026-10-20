import type { MissionDef } from '../runtime/def';

/**
 * FIGHTLAB (a debug mission, not part of the story, P3-014): combat_lab as a running mission, so the fight music (a
 * mission's music director; debug regions outside a mission play none) is checked with real Dobu-kai fights (scenario
 * audio_music_combat_lab). The only objective is the pocket behind the squeeze slot, which a fight never reaches.
 */
export const FIGHTLAB_MISSION: MissionDef = {
  id: 'FIGHTLAB',
  title: 'Fight Lab',
  regions: ['combat_lab'],
  start: { region: 'combat_lab', anchor: 'start' },
  variant: { time: 'night', weather: 'clear', era: 'present' },
  objectives: [{ id: 'reach_pocket', type: 'reach', text: 'Get into the pocket behind the slot', anchor: 'pocket_in', region: 'combat_lab' }],
  checkpoints: [],
  cheese: [],
  reward: 0,
};
