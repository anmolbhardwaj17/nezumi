import type { MissionDef } from '../runtime/def';

/**
 * TEST mission (not part of the story): runs on test_room and test_course so the mission runtime, dialogue, checkpoints,
 * hidden cheese and region streaming can be verified without a real region. Reach a lane marker, talk, walk through the
 * door gap into the course and reach the first hop.
 */
export const TEST_MISSION: MissionDef = {
  id: 'TEST',
  title: 'Runtime Test',
  regions: ['test_room', 'test_course'],
  start: { region: 'test_room', anchor: 'start' },
  variant: { time: 'night', weather: 'clear', era: 'present' },
  objectives: [
    { id: 'reach_lane', type: 'reach', text: 'Reach the first lane marker', anchor: 'lane_step', region: 'test_room' },
    { id: 'talk', type: 'talk', text: 'Talk to Ginko', dialogue: 'TEST_chat', anchor: 'talk_spot', region: 'test_room', after: ['reach_lane'] },
    { id: 'reach_course', type: 'reach', text: 'Go through the door gap and reach the hop', anchor: 'a_hop', region: 'test_course', after: ['talk'] },
  ],
  // P4-099: Ginko stands beside the talk spot (front left of it, off the walk in and out) for the talk, so the speaker check sees her in person (the real speaker path).
  cast: [{ who: 'ginko', region: 'test_room', at: [-0.65, 0, 0.32], face: 'talk_spot', during: ['talk'] }],
  checkpoints: [
    { id: 'cp1', region: 'test_room', anchor: 'lane_step', done: ['reach_lane'] },
    { id: 'cp2', region: 'test_room', anchor: 'talk_spot', done: ['talk'] },
  ],
  cheese: [
    { id: 'cheese_1', region: 'test_room', at: [-0.9, 0, 0.9] },
    { id: 'cheese_2', region: 'test_room', at: [-0.4, 0, -0.9] },
    { id: 'cheese_3', region: 'test_course', at: [0, 0, 1.4] },
  ],
  optional: { id: 'quick', text: 'Finish in under 2 minutes', kind: 'under_time', seconds: 120 },
  reward: 5,
};
