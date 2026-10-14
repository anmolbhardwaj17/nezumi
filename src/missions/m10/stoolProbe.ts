import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { InputManager } from '../../core/input';
import { PhysicsWorld } from '../../physics/world';
import { PlayerSystem } from '../../actors/player/player';
import type { VerbContext } from '../../actors/player/verbs';
import { moveAxis } from '../../debug/autopilot/nav';
import type { BuiltRegion } from '../../world/region';
import { M10_STOOL } from '../../world/regions/ramen_kitchen/layout';
import { STOOL_TOP } from './props';

/**
 * P2-175: the jump onto M10's empty stool with plain inputs, headless (test helper; vitest imports it). A player holds the
 * stick toward the cushion's middle from a run up, presses jump as the feet pass `takeoff` m from the middle and holds it,
 * keeps the stick held (a hang pulls up by itself). No pursuit, no timing help: what a person does.
 */
export interface StoolApproach {
  /** Heading of the approach (rad, world yaw the rat runs along: 0 is +z, PI/2 is +x). */
  heading: number;
  /** Horizontal distance (m) from the cushion's middle where jump is pressed. */
  takeoff: number;
  /** Run up length (m) before the take off. */
  runUp?: number;
  /** Sprint held through the run up. */
  sprint?: boolean;
  /** Sneak held through the run up. */
  sneak?: boolean;
  /** Seconds jump is held. */
  hold?: number;
  /** Aim this far (m) to the side of the middle (positive: the rat's right). */
  aimOff?: number;
  /** Pose the drawn rat every step and measure the snout against the colliders (slower). */
  pose?: boolean;
}

export interface StoolResult {
  onCushion: boolean;
  modes: string[];
  end: Vec3Tuple;
  /** Highest feet point. */
  maxY: number;
  /** With `pose`: the deepest the drawn snout went into a collider (m) while off the floor, and where the feet were then. */
  snoutDepth: number;
  snoutAt: string;
}

const DT = 1 / 60;

export function stoolApproach(region: BuiltRegion, a: StoolApproach): StoolResult {
  const phys = new PhysicsWorld();
  phys.addStatics(region.colliders);
  phys.step(DT);
  const input = new InputManager();
  const ctx: VerbContext = {
    bus: new EventBus<GameEvents>(),
    climbables: region.climbables ?? [],
    poles: region.poles ?? [],
    balanceLines: region.balanceLines ?? [],
    squeezeGaps: region.squeezeGaps ?? [],
    gnawables: [],
    interactables: [],
    props: null,
    hideSpots: [],
    killVolumes: [],
  };
  const dir: [number, number] = [Math.sin(a.heading), Math.cos(a.heading)];
  const right: [number, number] = [-dir[1], dir[0]];
  const off = a.aimOff ?? 0;
  const aim: [number, number] = [M10_STOOL.x - right[0] * off, M10_STOOL.z - right[1] * off];
  const back = a.takeoff + (a.runUp ?? 0.7);
  const start: Vec3Tuple = [aim[0] - dir[0] * back, 0, aim[1] - dir[1] * back];
  const player = new PlayerSystem(phys, input, start, a.heading, 'haru', ctx);
  const step = (): void => {
    input.poll(DT);
    player.preStep(DT);
    phys.step(DT);
    player.postStep(DT);
    input.endStep();
  };
  for (let i = 0; i < 20; i++) step();
  const modes: string[] = [];
  let mode = 'ground';
  let pressedAt = -1;
  let maxY = 0;
  let landedAt: number | null = null;
  let snoutDepth = 0;
  let snoutAt = '';
  if (a.sprint) input.inject('sprint', true);
  if (a.sneak) input.inject('sneak', true);
  for (let i = 0; i < 60 * 5; i++) {
    const s = player.snapshot();
    const yaw = player.rig.moveRef.locked ?? player.rig.yaw;
    // Up on the cushion a player lets go of the stick (else the rat runs on over the far side).
    const up = s.mode === 'ground' && s.grounded && s.pos[1] > 0.3;
    if (up) landedAt ??= i;
    input.inject('move', landedAt !== null ? [0, 0] : moveAxis(dir[0], dir[1], yaw));
    // Distance along the approach line still to go to the aim point.
    const along = (aim[0] - s.pos[0]) * dir[0] + (aim[1] - s.pos[2]) * dir[1];
    if (pressedAt < 0 && along <= a.takeoff && s.mode === 'ground') {
      pressedAt = i;
      input.inject('jump', true);
      input.inject('sprint', false);
      input.inject('sneak', false);
    }
    if (pressedAt >= 0 && i - pressedAt > (a.hold ?? 0.35) * 60) input.inject('jump', false);
    step();
    const n = player.snapshot();
    if (n.mode !== mode) modes.push(`${n.mode}@${n.pos.map((v) => v.toFixed(2)).join(',')}`);
    mode = n.mode;
    maxY = Math.max(maxY, n.pos[1]);
    if (a.pose) {
      player.sync(1, DT);
      if (n.mode !== 'ground') {
        const ns = player.noseStop();
        if (ns.depth > snoutDepth) {
          snoutDepth = ns.depth;
          snoutAt = `${n.mode}@${n.pos.map((v) => v.toFixed(3)).join(',')} tip ${ns.tip.map((v) => v.toFixed(3)).join(',')}`;
        }
      }
    }
    // Settled: on the cushion, or back on the floor after the jump.
    if (pressedAt >= 0 && i - pressedAt > 40 && n.mode === 'ground' && n.grounded && n.pos[1] < 0.05) break;
    if (landedAt !== null && i - landedAt > 30) break;
  }
  const end = player.snapshot().pos;
  const onCushion = Math.abs(end[1] - STOOL_TOP) < 0.03 && Math.hypot(end[0] - M10_STOOL.x, end[2] - M10_STOOL.z) < 0.17;
  return { onCushion, modes, end: [...end], maxY, snoutDepth, snoutAt };
}
