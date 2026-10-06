import { goto, interact, waitUntil } from '../../debug/autopilot/steps';
import type { Solution } from '../../debug/autopilot/types';

/**
 * Solution for the TEST mission (reach a lane marker, talk, walk through the door link, reach the hop).
 * Waypoints are fixed positions in meters until the navmesh exists. Played through the input actions only.
 */
export const TEST_SOLUTION: Solution = {
  steps: [
    goto('lane_step'),
    waitUntil('the talk objective', (w) => w.mission().objective?.id === 'talk'),
    goto('talk_spot', { tol: 0.08 }),
    interact({ focus: 'talk_talk' }),
    waitUntil('the dialogue to finish', (w) => w.mission().objective?.id === 'reach_course', { timeout: 60 }),
    // Down to the door row, clear of the ledge and wall slabs, then east to the door gap link.
    goto('door_course', { via: [[-0.3, -1.4]] }),
    waitUntil('the course region', (w) => w.region() === 'test_course'),
    goto('a_hop'),
  ],
};
