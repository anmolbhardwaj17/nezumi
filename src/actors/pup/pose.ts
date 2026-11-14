import { LEG_REST, neutralPose, POSE_KEYS, type RatPose } from '../rat/gait';
import type { SleepState } from '../../systems/wake';
import { idleCadenceDebug, vnoise } from '../rat/idleMotion';
import { sparseBeat } from '../cat/catPoses';

/**
 * Poses for a sleeping pup (pure). Reuses the rat rig: asleep is a curled loaf (legs folded under, nose tucked, tail
 * wrapped), stirred twitches an ear and lifts the head, awake sits up on its haunches and looks around.
 * `t` is a free running clock in seconds; `phase` offsets it so three pups do not breathe in step.
 */
export function pupPose(state: SleepState, t: number, phase = 0, out: RatPose = neutralPose()): RatPose {
  if (idleCadenceDebug.old) return pupPoseOld(state, t, phase, out);
  const p = out;
  for (const k of POSE_KEYS) p[k] = 0;
  const s = t + phase;
  // P7-293: no fixed sines on the head. The breath's rate wanders and the head keeps its angle over it (the neck takes the
  // chest's lift back); awake the head looks round on slow noise with a rare glance (20 s or more apart), stirred it
  // twitches on quick noise. Before (`idleCadenceDebug.old`): a 1.4 Hz head nod awake, a 1.8 Hz one stirred, the head
  // rising with every breath asleep.
  const seed = Math.round(phase * 1000);
  p.splay = 0.2;
  switch (state) {
    case 'asleep': {
      const breath = Math.sin(s * 2.6 + 1.6 * vnoise(s * 0.35, seed + 1));
      p.bob = -0.016 + 0.0012 * breath;
      p.chestPitch = 0.1 + 0.02 * breath;
      p.hipsPitch = 0.04;
      // 0.019 of the chest's 0.02 holds the skull within 0.03 deg (the head bones' shares do not take a pitch whole).
      p.headPitch = 0.62 - 0.019 * breath;
      p.headRoll = 0.28;
      p.headYaw = 0.35;
      p.earBack = 0.4;
      p.whisker = 0.05 + 0.05 * vnoise(s * 0.3, seed + 2);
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
      const twitch = Math.max(0, vnoise(s * 2.4, seed + 3)) ** 2;
      p.bob = -0.016;
      p.chestPitch = 0.03;
      p.headPitch = 0.22 + 0.03 * vnoise(s * 1.3, seed + 4);
      p.headRoll = 0.12;
      p.headYaw = 0.35 * vnoise(s * 0.5, seed + 5);
      p.earBack = 0.1 - 0.25 * twitch;
      p.whisker = 0.3 + 0.3 * vnoise(s * 3, seed + 6);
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
      const g = sparseBeat(s, 20, 9, 2, phase + 0.37);
      const e = g.u < 0 ? 0 : Math.sin(Math.PI * g.u);
      const side = g.k % 2 === 0 ? 1 : -1;
      p.hipsPitch = -0.5;
      p.bob = 0.003;
      p.chestPitch = -0.2;
      p.headPitch = 0.18 + 0.012 * vnoise(s * 0.23, seed + 7);
      p.headYaw = 0.12 * vnoise(s * 0.11, seed + 8) + side * 0.35 * g.amt * e;
      p.flUp = -1.7;
      p.frUp = -1.7;
      p.flLow = 1.5;
      p.frLow = 1.5;
      p.hlUp = 1.1;
      p.hrUp = 1.1;
      p.hlLow = -1.25;
      p.hrLow = -1.25;
      p.splay = 0.22;
      p.whisker = 0.3 + 0.2 * vnoise(s * 0.8, seed + 9);
      p.earBack = -0.1;
      p.tailYaw = 0.3 * vnoise(s * 0.2, seed + 10);
      p.tailLift = LEG_REST.frontUp * 0.1;
      break;
    }
  }
  return p;
}

/** The pup poses before P7-293 (`idleCadenceDebug.old`, the negative control). */
function pupPoseOld(state: SleepState, t: number, phase: number, out: RatPose): RatPose {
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
