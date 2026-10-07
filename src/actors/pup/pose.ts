import { LEG_REST, neutralPose, POSE_KEYS, type RatPose } from '../rat/gait';
import type { SleepState } from '../../systems/wake';

/**
 * Poses for a sleeping pup (pure). Reuses the rat rig: asleep is a curled loaf (legs folded under, nose tucked, tail
 * wrapped), stirred twitches an ear and lifts the head, awake sits up on its haunches and looks around.
 * `t` is a free running clock in seconds; `phase` offsets it so three pups do not breathe in step.
 */
export function pupPose(state: SleepState, t: number, phase = 0, out: RatPose = neutralPose()): RatPose {
  const p = out;
  for (const k of POSE_KEYS) p[k] = 0;
  const s = t + phase;
  p.splay = 0.2;
  switch (state) {
    case 'asleep': {
      const breath = Math.sin(s * 2.6);
      p.bob = -0.016 + 0.0012 * breath;
      p.chestPitch = 0.1 + 0.02 * breath;
      p.hipsPitch = 0.04;
      p.headPitch = 0.62 + 0.03 * breath;
      p.headRoll = 0.28;
      p.headYaw = 0.35;
      p.earBack = 0.4;
      p.whisker = 0.05 + 0.05 * Math.sin(s * 0.9);
      p.flUp = 1.0;
      p.frUp = 1.0;
      p.flLow = -1.9;
      p.frLow = -1.9;
      p.hlUp = 1.25;
      p.hrUp = 1.25;
      p.hlLow = -2.1;
      p.hrLow = -2.1;
      p.tailYaw = 1.5;
      p.tailLift = -0.1;
      break;
    }
    case 'stirred': {
      const twitch = Math.max(0, Math.sin(s * 7)) ** 3;
      p.bob = -0.016;
      p.chestPitch = 0.03;
      p.headPitch = 0.22 + 0.04 * Math.sin(s * 11);
      p.headRoll = 0.12;
      p.headYaw = 0.35 * Math.sin(s * 1.7);
      p.earBack = 0.1 - 0.25 * twitch;
      p.whisker = 0.3 + 0.3 * Math.sin(s * 19);
      p.flUp = 0.55;
      p.frUp = 0.55;
      p.flLow = -1.2;
      p.frLow = -1.2;
      p.hlUp = 1.1;
      p.hrUp = 1.1;
      p.hlLow = -1.9;
      p.hrLow = -1.9;
      p.tailYaw = 0.9;
      break;
    }
    case 'awake': {
      p.hipsPitch = -0.5;
      p.bob = 0.003;
      p.chestPitch = -0.2;
      p.headPitch = 0.18 + 0.05 * Math.sin(s * 9);
      p.headYaw = 0.25 * Math.sin(s * 1.3);
      p.flUp = -1.7;
      p.frUp = -1.7;
      p.flLow = 1.5;
      p.frLow = 1.5;
      p.hlUp = 1.1;
      p.hrUp = 1.1;
      p.hlLow = -1.25;
      p.hrLow = -1.25;
      p.splay = 0.22;
      p.whisker = 0.3 + 0.25 * Math.sin(s * 22);
      p.earBack = -0.1;
      p.tailYaw = 0.3 * Math.sin(s * 1.1);
      p.tailLift = LEG_REST.frontUp * 0.1;
      break;
    }
  }
  return p;
}
