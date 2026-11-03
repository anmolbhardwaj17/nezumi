import type { Vec3Tuple } from '../core/events';
import { STORM_DRAINS_ANCHORS } from '../world/regions/storm_drains/layout';
import { GATE, REACH_ANCHORS } from '../world/regions/storm_drains/reachLayout';

/**
 * P5-048 / P5-102: the storm drains' junk gate cue, shared by every mission that sends Haru through the squeeze under the
 * chamber's junk wall (M31 both ways, M33 out). The squeeze is hidden from the chamber (CH2_end's look is held), so while a
 * step needs it the marker points at the mouth on the player's side: from the chamber at `gate_mouth` (the ring ledge's east
 * end), from the reach at `junk_gate` (the tunnel floor behind the junk). Raised a centimetre so the ring reads on the
 * floor. Inside the squeeze and past it the objective's own target is back (null). Cue it in a mission's script, never in
 * the region.
 */
const anc = (id: string): Vec3Tuple => [...((REACH_ANCHORS[id] ?? STORM_DRAINS_ANCHORS[id])?.pos ?? [0, 0, 0])] as Vec3Tuple;

export const GATE_MOUTH: Vec3Tuple = anc('gate_mouth');
export const GATE_TUNNEL: Vec3Tuple = anc('junk_gate');

/** Which way the step crosses the junk gate: out of the chamber to the reach, or back from the reach to the chamber. */
export type JunkGateWay = 'out' | 'home';

/** The marker for a step that crosses the junk gate `way`, with the feet at `feet`; null once Haru is in or past it. */
export function junkGateMarker(way: JunkGateWay, feet: Vec3Tuple): Vec3Tuple | null {
  const lift = (p: Vec3Tuple): Vec3Tuple => [p[0], p[1] + 0.01, p[2]];
  // The chamber side: south of the squeeze's chamber end (the whole chamber lies south of the junk wall's face).
  if (way === 'out' && feet[2] > GATE.a) return lift(GATE_MOUTH);
  // The tunnel side: north of the squeeze's tunnel end (the reach and the tunnel behind the junk).
  if (way === 'home' && feet[2] < GATE.b) return lift(GATE_TUNNEL);
  return null;
}
