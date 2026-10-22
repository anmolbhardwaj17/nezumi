import type { MissionDef } from '../runtime/def';

/**
 * SHIROLAB (a debug mission, not part of the story, P4-009): Shiro hunts Haru in shiro_lab. Haru starts on the lane
 * (`rat_s`) and must reach the north end (`goal_n`); the obvious way runs north through the gap between the pillars
 * gap_2 and gap_3 (`exit_east`). Shiro starts stalking from his den in the west (`shiro_den`) and predicts the route: the
 * spot `amb_east` watches that gap, `amb_mid` the gap between gap_1 and gap_2. Two pepper pellets are lent. It exists so
 * the hunter's catch runs the real caught flow and the chase music plays (scenarios shiro_*).
 */
export const SHIROLAB_MISSION: MissionDef = {
  id: 'SHIROLAB',
  title: 'Shiro Lab',
  regions: ['shiro_lab'],
  start: { region: 'shiro_lab', anchor: 'rat_s' },
  variant: { time: 'night', weather: 'clear', era: 'present' },
  objectives: [{ id: 'reach_north', type: 'reach', text: 'Get to the north end of the yard', anchor: 'goal_n', region: 'shiro_lab' }],
  checkpoints: [],
  cheese: [],
  reward: 0,
  throwable: 'pepper_pellet',
  shiro: [{ region: 'shiro_lab', anchor: 'shiro_den', state: 'stalk' }],
  ambushSpots: [
    { id: 'amb_east', region: 'shiro_lab', at: 'amb_east', face: 'exit_east', exits: ['exit_east'] },
    { id: 'amb_mid', region: 'shiro_lab', at: 'amb_mid', face: 'exit_mid', exits: ['exit_mid'] },
  ],
};
