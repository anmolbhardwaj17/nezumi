import * as THREE from 'three';
import { lookDelta, type CameraSettings } from '../../core/settings';
import { HIDE } from '../../systems/hide';
import { AutoFollow, Deadzone, Lookahead, MoveRef, speedK, type FollowMode } from './cameraFollow';
import { activeMove, MOVE } from './moveTuning';
import { BOSS_CAM, bossCamDebug, bossShift, fitBossView, groupLean, outside, solveBossOrbit, subjectBox, yawToward, type BossFrameIn, type BossPlan, type BossSubject, type NdcBox } from './bossCam';
import { exitTarget, faceShare, lookAngles, mouthOf, PEEK, peekFrame, peekNeedsFar, solvePeek, solvePeekFar, wallArea, wallShare, type PeekFrameResult, type PeekPlan, type PeekQuery, type PeekTarget } from './hidePeek';

/**
 * Low third-person spring arm camera (STYLE_BIBLE: distance 0.6 to 1.2 m, height 0.15 to 0.35 m, slight upward look so
 * the human world towers). Pure aside from three math types, and the world is reached through `CameraProbe`, so
 * vitest drives it against real Rapier or a fake.
 *
 * Collision: every frame the final (smoothed) arm is swept with a sphere from the pivot, so the camera can never end up
 * inside geometry whatever the smoothing did. Pull-in is instant, release is slow. In tight spaces the arm also lifts
 * (raises the camera) when that finds more room, and the lift eases in and out.
 *
 * Tight spaces (P2-071, VERIFY.md rubric 13 and 14): the camera never comes closer than `minArm` (0.3 m, about 1.5 body
 * lengths). When no direction has that much room, the camera stays out at the full arm on the far side of the thing in the
 * way, as long as that spot itself is free (`CameraProbe.sphereTouchesWorld`), and reports `through` so the renderer
 * dithers whatever sits between it and the rat (src/render/occluderDither.ts). In tunnels, squeeze gaps and under low
 * furniture the framing blends (tau `tunnel.tau`) to a slightly raised, behind the shoulder view. The lens is 62 degrees,
 * 58 when the arm is short, 68 at a sprint.
 *
 * Platformer follow (P2-059, TECH.md "Camera (platformer follow)"): with `motion` in the input the pivot leads the rat along
 * its velocity (lookahead), sits on the last support height instead of the feet (vertical deadzone), the arm and lens pull
 * back with speed, and auto follow swings the yaw behind the movement after 1.5 s without look input. Move input is
 * relative to `moveYaw` (locked while a direction is held), so the swing never bends the rat's path. `update` runs on the
 * fixed sim step (PlayerSystem.postStep) and `applyTo(camera, alpha)` interpolates between the last two steps, so every
 * camera number is the same at any frame rate or time scale.
 */
export interface CameraProbe {
  /** Distance to the first world hit when sweeping a sphere from origin along unit `dir`, or null when clear for `maxDist`. */
  castSphere(origin: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, maxDist: number, radius: number): number | null;
  /** True when a sphere at `pos` overlaps world geometry. Without it the rig never places the camera beyond an obstacle. */
  sphereTouchesWorld?(pos: { x: number; y: number; z: number }, radius: number): boolean;
}

/** P5-060 negative control (raft_edge_cam with NEZUMI_QUERY=raftcamneg=1): the low rim lift (`CAMERA.rim`) off. */
export const rimDebug = { off: false };
/** P6-054 negative control (m44_stand_pole with NEZUMI_QUERY=poleneg=1): the pole swing never cuts (`CAMERA.poleSwing`), it orbits into the shelf. */
export const poleCamDebug = { noCut: false };
/**
 * P7-231 negative control (camera_corner_turn with NEZUMI_QUERY=camwallold=1, `region('cameraWallOld')`): the old wall rules
 * come back (a blocked arm lifts up to top down, the overlook stops the yaw at the side, a still rat's camera swings back
 * after look input). The corner turn check must FAIL with it.
 */
export const wallCamDebug = { old: false };
/**
 * P7-271 negative control (camera_corner_turn with NEZUMI_QUERY=camtipoff=1, `region('cameraTipOff')`): no tip out over a
 * rat in a corner (`CAMERA.tipOut`): the view looks down at the floor again (the view pitch check must FAIL).
 */
export const tipOutDebug = { off: false };

export const CAMERA = {
  /** Height of the orbit pivot above the feet (about the rat's shoulders). */
  pivotHeight: 0.08,
  /** Hard landing shake (P2-058): peak jitter (rad), length (s), frequency (Hz). */
  shake: { amp: 0.021, time: 0.35, hz: 19 },
  distance: { walk: 0.7, sneak: 0.6, sprint: 0.95, squeeze: 0.36, hide: 0.5 },
  /** The camera is never closer to the pivot than this unless no free spot exists at all (VERIFY.md rubric 13). */
  minArm: 0.3,
  /**
   * The camera only goes beyond an obstacle (`through`) in tunnel framing or when the obstacle is thin along the arm (free
   * again this far past the hit: a pipe wall, a table leg, a drawer front). Behind a room wall it lifts instead, as before,
   * so the player still sees the room ahead rather than a wall with a hole in it.
   */
  thinOccluder: 0.06,
  /**
   * Arm rate cap (P2-140): in the open (no hide, squeeze, tunnel, cutscene or ledge drop) the arm changes at most `in` m/s
   * shorter and `out` m/s longer. A thin thing (`thinOccluder`) on the line holds the arm where it is (P2-108 thin hold,
   * now at any share of the arm). Shorter than the cap only when the camera sphere at the capped length would touch the
   * world (then it pulls in at once, the old rule); until it has caught up, whatever is on the line is dithered (`through`).
   * Why: a prop corner that cut the arm snapped it from 0.7 to 0.2 m for a few frames (a close up of the rat's back), and
   * a slalom post at 60 to 90% of the arm (outside the old thin hold) pulled it in at once.
   * A camera that trails into the edge of something (the shrine dais corner as the rat walks the west wall) first tries a
   * small lift at the same arm (`bump` rad, up to `bumpMax` rad of elevation; the lift then does not ease down for `keep`
   * s), so it rides over the edge instead of jumping in front of it.
   * Left: a camera that trails straight into a thin post (the slalom) still has to get in front of it, a pull in of the
   * post's width plus the small sphere (about 7 cm at once, was up to 28 cm). The ease out after a pull in is capped too (tau.distOut alone moved 0.12 m
   * per 50 ms on a 0.5 m gap). camera_den asserts 0.1 m per 50 ms at most.
   */
  armRate: { in: 1.2, out: 1.2, bump: [0.03, 0.06, 0.1], bumpMax: 0.9, keep: 0.4 },
  /**
   * Channel (P2-142): the rat stands (or drops) in a shallow trench or pit, the ground both behind it (along the arm, at
   * `behind` m) and ahead of it (at `ahead` m) is `min` to `max` m higher than its feet (the den drain trench is 0.1 m).
   * Then the pivot is raised by that rim height, so the camera stays up on the bank looking down into the channel instead
   * of sinking in behind the bank (the rat hidden, or the arm collapsed into it), and a drop into it is no ledge drop.
   * Raised at once, lowered with `tau` (s). Not hiding, squeezed, in a tunnel or a cutscene.
   */
  channel: { behind: [0.15, 0.3, 0.45], ahead: [0.1, 0.25, 0.4], min: 0.03, max: 0.25, tau: 0.25 },
  /**
   * Low rim behind (P5-060): the rat stands or swims right in front of a low face whose top is `min` to `max` m over its feet
   * (`dryMax` out of the water, measured in the air from the ground it lands on: the test course's 22 cm crate and
   * move_feel's 20 cm step keep their tested ledge drop framing; a raft's deck sits at most 10 cm under its quay),
   * within `behind` m back along the arm (a raft's edge against a quay, the water beside it), and the arm from the plain pivot
   * at the orbit pitch has less than `block` m of room. Then the pivot rises to `over` m above that top, so the arm goes back
   * over the quay instead of collapsing onto the face (raised at once, lowered with `tau`). Why: Haru landing on the ferry's
   * south edge had his pivot 1 cm over the quay's top and 4 cm from its face; every sweep back touched the corner at once
   * and the arm sat at 3 cm to 0.3 m for over a second. Not hiding, squeezed, reared, in a tube or a cutscene; standing
   * (ground, balance, slide), swimming, or in the air within `water` m over deep water (off the quay into the gap) or
   * within `land` m of the ground under it (the step before the touch down on a raft's edge); not in other falls, where a
   * drop past a ledge keeps the drop framing (camera_walkoff: a rim lift beside the pillar on the way down popped the view).
   * A drop that lands in front of such a face is no ledge drop, and over `dropOff` m of rim lift the drop framing
   * (`CAMERA.drop`) lets go quickly: the pivot is already over the face (walking off the quay into the water, the drop
   * framing left the feet anchoring off under a subtitle).
   */
  rim: { behind: [0.03, 0.07, 0.12, 0.18], min: 0.025, max: 0.22, dryMax: 0.12, over: 0.06, block: 0.5, tau: 0.3, dropOff: 0.02, water: 0.3, land: 0.1 },
  /**
   * Tunnel framing (squeeze gaps, a low ceiling over the rat): orbit elevation (a little above level), pivot shifted to
   * the view's right so the rat sits left of centre (behind the shoulder), blended in and out with `tau`. Once on, it holds
   * while the camera, or a free point `holdAlong` m down the squeeze arm, is under a ceiling (P2-157).
   */
  tunnel: { pitch: 0.14, shoulder: 0.025, tau: 0.25, holdAlong: [0.06, 0.12, 0.18, 0.24, 0.3, 0.36] },
  /**
   * Squeeze swing (P2-157): inside a squeeze gap the only room for the camera is along the gap. When the squeeze arm at the
   * camera's yaw (here, or from `ahead` m further along the rat's heading) has neither `clear` of its length free (level
   * or at the tunnel pitch, the small sphere) nor a thin thing in the way (free again just past it, `thinOccluder`,
   * dithered), the yaw turns to the roomiest direction (clear out to `look` m; the rat's heading first, then `steps` of
   * PI/16 either way, the nearer of two within `tie` m) that has it, at `minRate` to `rate` rad/s eased with `tau`, never
   * a snap. Why: entered with the camera about 1 rad off the heading, the dithered spot beyond the chest wall went deeper
   * into the chest as the rat crawled on, until the camera had no free spot left and fell onto the rat (the rat faded
   * out, the view inside the slot). Not in a cutscene; the target is dropped when the squeeze ends or the player looks.
   */
  /**
   * P2-076: a region's camera guide (a connector's pipe): the yaw turns toward the guide at up to `rate` rad/s, once
   * `afterLook` s have passed since the last look input (look input always wins). The squeeze swing waits while it guides.
   * P5-083: a guide may also ask for an arm of at least `arm` m and an orbit pitch (`CameraFrameInput.guideFrame`: the keypad
   * framing a man who comes for the rat, his torso and the rat in one frame); both ease in and out with `tau` s while it guides.
   */
  guide: { rate: 2.6, afterLook: 1.2, tau: 0.45 },
  /**
   * P2-076 attempt 2: in a tube (a connector's pipe, `BuiltRegion.tubeAt`, in tunnel framing) the camera stays behind the
   * rat at about its height: the yaw (target and smoothed) is held to the nearest yaw whose arm has `arm` m of room, level
   * or at the tunnel pitch (judged with the small sphere, searched in `step` rad steps out to `span`), and the arm never
   * lifts over the rat. Why: a 0.13 rad look at the bend cut the level arm on the pipe wall and the lift search put the
   * camera under the pipe's crown looking 64 degrees down, the rat filling 63% of the frame.
   * Attempt 3 (the rail): the region gives the pipe's direction nearest the camera (`heading`) and the centre line point
   * `length` m (level) back along the pipe from the rat (`rail`). The arm's yaw looks from that point at the rat and the arm
   * is `length`; look input only turns the view (not the arm) by at most `look` rad, and that springs back (tau `back` s,
   * after `hold` s without look input; eased on screen with tau `view`), so the camera never leaves the pipe's middle.
   * Move input is along the pipe: forward is `heading` (or its reverse, whichever is nearer the held move reference), so
   * look input can never turn the rat broadside. Why: with the yaw free inside its room, look plus forward turned the held
   * move direction toward the wall each frame and the rat stood across the pipe with its rump 0.2 m from the lens; and at
   * the 0.36 m squeeze arm the trailing tail tip (0.32 m behind the feet) sat 0.1 m from the lens. `wall`: steering
   * outward the move direction loses its outward part from `margin + ease` m inside the floor's half width (none left at
   * `margin`), so the snout never meets the pipe wall (`PlayerSystem.tubeSteer`). `pivotSide`: on the rail the pivot keeps
   * within this of the centre line, takes only the along-pipe part of the nose stop hold back, has no shoulder offset, and
   * the yaw is never refitted (`tubeFit`). Why: a rat turning round in the pipe nosed the side wall, the pivot went to the
   * wall with it, the arm read no room and the refit swung the camera across the pipe onto the rat's flank (arm 0.2 m).
   */
  tube: { arm: 0.32, step: 0.04, span: 1.6, length: 0.6, look: 0.25, hold: 0.3, back: 0.3, view: 0.06, armTau: 0.6, wall: { margin: 0.04, ease: 0.07 }, pivotSide: 0.04 },
  squeezeSwing: { from: 0.05, clear: 0.9, ahead: 0.12, look: 1.0, tie: 0.03, steps: 16, minRate: 2, rate: 4.5, tau: 0.15 },
  /**
   * Ledge drops (P2-092): the rat walked or fell off a support and the normal arm behind it is blocked by that support
   * (the pillar or counter it left). Then the camera holds behind and above: the lift search runs for where the rat will
   * land (so the camera rises before the pivot drops past the edge), accepts an arm of `arm` m, never goes above
   * `maxElev` rad of orbit elevation (no top down view), and lifts with `tauLift`. It stays on after the landing until
   * the normal arm is clear again (the rat walked on) or the player looks; `tauIn` and `tauOut` blend it.
   * Landed (P2-132), it lets go only once the normal arm is clear for `clearOff` of its length (at the 0.75 test a lookahead
   * shrinking at the touch down let it go and then took the blocked arm's lift at once: a pitch pop). From the touch down
   * until the release has faded the arm lift moves at most `liftRate` rad/s and the view pitch at most `pitchRate` rad/s
   * (eased the last `pitchTau` s), so the camera cranes down from the drop framing instead of popping (until `calmLook` s
   * after look input, which is never slowed). The lens widens toward `fov` degrees with the drop weight, so the landing
   * close to the wall it dropped from is not a close-up filling the frame, and in the air the arm cut short at the edge
   * eases back out with `tauArm` (not `tau.distOut`).
   */
  drop: {
    arm: 0.55, maxElev: 1.05, band: 0.45, tauLift: 0.025, tauIn: 0.03, tauOut: 0.35, tauPos: 0.04, gravity: MOVE.jump.fall, path: [0.35, 0.7, 1],
    clearOff: 0.95, liftRate: 0.7, pitchRate: 0.85, pitchTau: 0.1, calmLook: 0.25, fov: 68, tauArm: 0.1, armRate: 0.35, tauSwoop: 0.25, lead: 0.12, tauLead: 0.12, minView: -1.08, floorBand: 0.58,
  },
  /**
   * Jump apex headroom (P2-092): in the air above the deadzone base the pivot slides back along the arm (level) by `perM`
   * m per m of height, at most `max` and never past `maxReach` m of arm plus slide (STYLE_BIBLE 0.6 to 1.2 m), and the lens widens by `fovPerM` degrees per m (never past the 68 degree cap), so the
   * raised tail tip stays in frame with room at a full jump's top (P2-105: the tail curled up off the top edge at 0.19 m
   * per m). Both ease back with `tauOut` after the touch down. Only the camera's distance and lens change: its height and view pitch stay put (cam_jump_height, cam_jump_horizon).
   */
  apexBack: { perM: 0.62, max: 0.36, maxReach: 1.2, fovPerM: 12, tauOut: 0.1 },
  /**
   * Camera weight lag (P2-105, TECH.md "Camera weight"): the pivot's horizontal position follows its goal (the feet plus
   * the lookahead) through a smoothed velocity of the feet (the lookahead keeps its own ease). Speed-ups and turns ease in with the preset's `cam.lag` time constant,
   * slow downs follow at once (so a stop never carries the camera past the rat), and the trail this leaves is closed
   * with `k` (1/s) once the smoothed velocity is within `tol` m/s of the goal's (gated, so the catch up comes after the
   * speed change, not during it). `max` caps the trail (m); with the lag off or not allowed (hide, squeeze, tunnel,
   * climb, cutscene, rear up, a ledge drop) the trail eases out with `tauOff`. A goal move of more than `jump` m in one
   * step is a teleport: the lag restarts there. Horizontal only; the vertical deadzone, framing guard and collision
   * sweep act on the lagged pivot as before, and look input is never lagged.
   */
  lag: { k: 3.5, tol: 0.1, max: 0.45, tauOff: 0.08, jump: 0.5 },
  /**
   * Wall hugging framing (P2-108): in the open (no hide, squeeze, tunnel, cutscene, rear up; a ledge drop only once
   * landed), when the arm behind the rat is blocked so that the best lift leaves less than `below` m of arm, or only a
   * lift of `steep` rad or more opens it (a rat pressed against a wall with the camera on the wall side: top down, its back
   * filling the screen), the yaw turns to the nearest direction (in `steps` of PI/8) with `clear` of `ahead` times the
   * wanted arm free at the normal pitch, judged from where the rat will be in `predict` s (else from here, else just the
   * arm itself). At least `minRate` and at most `rate` rad/s, eased with
   * `tau`, never a snap; a new target only while the rat moves faster than `minSpeed` m/s; only `idle` s after look input,
   * never with Camera follow Off (see `wallSwing`).
   */
  wallSwing: { below: 0.4, steep: 0.45, clear: 0.85, ahead: 1.4, predict: 0.35, minSpeed: 0.3, steps: 8, tau: 0.18, minRate: 2.5, rate: 5, idle: 1.0 },
  /**
   * P4-055 attempt 3, a wall face along the lens: a still rat (no move input, under `wallSwing.minSpeed`) beside a wall the
   * camera runs along (the counter B front on the way to the fridge: the cabinet face filled the left 40%), with Camera follow
   * on and no look input for `wallSwing.idle` s: every `every` s the near face share of the view (`faceShare` with `k`: a
   * surface closer than the rat) is judged; past `from` the orbit swings (the wall hugging swing's turn, yielding to move
   * input) to the yaw `steps` (rad) either way whose face share plus `cost` per rad is at least `gain` lower, with `clear` of the
   * arm free there. Only in a nook (walls within `nook` m on two sides at least 135 degrees apart); never in a hide, squeeze,
   * tunnel, drop, overlook, cutscene or rear up. P4-076: the near wall share (`wallShare`) past `wallFrom` costs `wallK` per
   * unit too (a corner: the view into it is all wall though nothing runs along the lens), and the `wide` steps (rad) are tried
   * after the near ones, so the camera turns out along the open side; the near wall alone is also judged in a wider nook
   * (`wallNook` m, the same two sides rule); still walled at the best yaw, the view lifts (`lifts` rad, `liftCost` per rad).
   */
  /**
   * P4-076, back to a wall (P2-168's side view, not the ledge overlook): the view may also come from behind the rat's side,
   * turned `turns` (rad) back from square, and every clear candidate is judged by its near wall share plus `turnCost` per rad
   * of turn; a later candidate must beat an earlier one by `gain`.
   */
  backView: { turns: [0.4, 0.8], turnCost: 0.03, gain: 0.02 },
  faceSwing: { every: 0.25, k: 0.75, from: 0.35, gain: 0.08, cost: 0.05, clear: 0.9, steps: [0.2, 0.4, 0.6, 0.8], nook: 0.15, wallNook: 0.4, wallFrom: 0.35, wallK: 1.0, wide: [1.1, 1.4, 1.8, 2.2, 2.6, 3.0], lifts: [0, 0.3, 0.6, 0.9], liftCost: 0.05, grid: [8, 5], rest: 1.0 },
  /**
   * Ledge overlook (P2-163): the rat stands on a ledge with its back to a wall (something within `behind` m behind it, level
   * at the pivot) and a drop ahead (nothing within `ahead` m in front, and no ground within `drop` m under the feet there):
   * the M02 spice shelf, 7 cm deep in front of the north wall, facing the room. The arm behind it can only lift straight up
   * (a top down view of its back and the board, the cook below never in frame). Then, while the state holds (eased with
   * `tau`): the wall hugging swing (CAMERA.wallSwing) turns the camera to the side along the wall even for a still rat
   * (first to `out` rad round from the side toward the front, the side with the longer clear arm, so the camera keeps off the
   * wall and its window; else straight to the side; else the usual nearest open direction), and the yaw, look input
   * included, stops there: the camera never goes round behind the rat into the wall (`overlookYaw`); the
   * view turns toward the rat's facing by up to `side` rad (less on a narrow screen: the rat keeps `edge` rad from the side
   * of the frame; none once the camera is more than `front[0]` to `front[1]` rad round in front of the rat), so the room
   * below fills the frame beside the rat, and move input follows that view; the view tips down by `tilt` rad; and the view
   * pitch is never steeper than `maxView` rad, whatever the lift, the anchoring or the framing guard want (also while the
   * camera is still behind the rat, before the swing or right after look input). Not hiding, squeezed, in a tunnel or a
   * tube, a cutscene, rear up or a ledge drop; only on a support.
   * P2-168: (1) back to a wall with no drop ahead (plain floor, a counter nook): a still rat (under `wallSwing.minSpeed`)
   * gets the same swing to the side and every rat there the same view cap, but no view turn, tilt or yaw stop (a rat
   * walking away from a wall keeps its camera). (2) The yaw stop follows a turning rat at most `yawRate` rad/s (eased
   * with `yawTau`; was instant: the stick held forward whipped the camera 70 degrees in 0.3 s); look input pushing into the
   * wall is still stopped at once. (3) The tilt yields to look input: raising the view takes the tilt off first (then the
   * orbit pitch), lowering it puts the tilt back first. (4) On a narrow screen the view turn keeps at least `narrow` of
   * the half width (portrait 390 x 800 had none).
   * P2-180: "still" for (1) also means no move input (stick under `stickIdle`): a rat turning in place on the stick (its
   * speed under `minSpeed` mid turn) is not still. A back to a wall swing that has begun is dropped once move input comes
   * (the player takes over, like look input), so a swing never runs on under a move that has started.
   */
  overlook: { behind: 0.3, ahead: 0.3, drop: 0.2, radius: 0.02, tau: 0.2, side: 0.5, edge: 0.32, narrow: 0.5, tilt: 0.3, maxView: -0.88, front: [2.0, 2.6], out: Math.PI / 16, yawRate: 2.0, yawTau: 0.25, stickIdle: 0.1 },
  /**
   * P7-231 (Anmol 2026-11-13: "at the corner or edges it's hard to turn around because on the other side it's a wall"): the
   * camera never refuses or fights the player's yaw near walls. Like a spring arm in a third person action game:
   * (1) Look input owns the yaw (`lookOwn`) until the move stick is pushed: no ledge overlook yaw stop, no back to a wall side
   *     swing, no idle face swing and no wall hugging swing turn it away from where the player put it.
   * (2) In the open (not hiding, squeezed, in a tunnel or tube, a cutscene, rear up, a boss fight or a ledge drop) a blocked arm
   *     pulls in before it lifts: the lowest lift whose arm still reaches `arm` m (or the wanted arm, if shorter) wins over a
   *     higher one with the whole arm, else the lowest lift with `minArm`. So the camera slides in along a wall and rises
   *     only as far as it must (a little over a crate; up a tall wall only when the rat is pressed to it), and it eases back
   *     out as room opens (the P2-140 rate caps). A thin thing on the line is still held past and dithered (P2-108). A fast
   *     turn into a wall takes the lift it needs at once rather than collapse the arm onto the rat while the lift eases in.
   *     Pulled in under `near` m the lens opens toward `fov` degrees (eased with `tau`), so more of the room shows. Held past
   *     a thin thing, the longest free spot of the wanted arm, `through` and `minArm` is taken.
   *     The camera never goes out of the room through a thick wall: the far side of a room wall is the level's outside
   *     (tried in P7-231's first pass: a blue backdrop slab and black wall backs filled half the frame).
   * Why: the old rules took the lowest lift with 90% of the arm, which for a rat 12 cm from a wall is a nearly top down view
   * of the floor (the turn seemed to do nothing); the ledge overlook stopped the yaw at the side; and a still rat's camera
   * swung back 1 s after the player let go.
   */
  wallPull: { arm: 0.38, near: 0.5, fov: 65, tau: 0.15, through: [0.6, 0.5, 0.42] },
  /**
   * P7-271 (Anmol 2026-11-13: in a corner the camera "would not turn" and he lost what is around the rat): a camera the player
   * turned into a wall in the open sits high over the rat (with the rat 12 cm from two tall walls no free 0.3 m arm exists
   * under about 64 degrees of elevation, so the lift cannot come down). There the view tips out over the rat instead of
   * looking down at it: from `from` rad of elevation (full at `full`) the view pitch rises toward `view`, as far as the rat's
   * drawn body box (`box`: half width, height, back and front in m from the drawn body point) stays above `bottom` of the
   * frame's lower half (NDC), so the rat sits low in the frame and the room past it shows. The lens opens toward `fov`
   * degrees with it. Only while the player owns the yaw (`lookOwn`), with no story line up (the subtitle box is low), and only
   * toward room: the weight fades as the longest free run ahead of the rat (a fan of sphere casts `roomY` m over the feet,
   * `roomYaws` round the view yaw) shortens from `room[1]` to `room[0]` m (a tipped frame toward a wall 45 cm off is an
   * unlit wall face). Eased with `tau`. The camera's spot is not moved: the view only turns, so the line to the rat stays
   * as clear as it was.
   * Limit: with the rat 12 cm from two walls the camera is at most 8 cm from the feet, so the haunches are right under the
   * lens and the whole rat stays in frame only down to about -0.93 of view pitch (was -1.1 to -1.2); along one wall it
   * reaches -0.83.
   * Why not lower: the camera never goes through a thick wall (P7-231: the level's backdrop shows); a lower lift cap never
   * engaged (P7-237); a lower lift with a 0.3 m arm (tried) puts the camera no further back and fills the frame (46%).
   */
  /**
   * P7-203 (P7-172 verifier: the LED hook's aim shot framed the arcade's far wall, the hook and its Hook prompt over the top
   * of the frame): with the Thread-Line aimed at a hook from the floor or a deck (`CameraFrameInput.aim`, the hook point) the
   * view tilts up, the camera's spot unmoved, until the hook sits at or under `top` of the frame's upper half (NDC), as far
   * as the rat's drawn body box (`tipOut.box`) stays above `bottom` of the lower half (the anchoring's `withSubtitle` while a
   * line is up), at most `max` rad. The tilt eases with `tau`. It only fills what the view leaves: a view the player already
   * raised needs none. For a hook at least `rise` m over the feet the arm also grows to `arm` m, the lens opens toward `fov`
   * degrees and the orbit pitch comes down to at most `pitch` rad (not within `afterLook` s of look input), eased with `tau`:
   * a lower, further camera with a wider lens sees the rat and the hook in one frame. Why: a hook 1.9 m over the roof walkway sat about 50 degrees over a camera 0.6 m behind the
   * rat, more than the whole 62 degree lens above the rat; the tilt alone sank the rat off the bottom first. Off the aim the
   * camera is as before.
   */
  hookAim: { top: 0.66, bottom: 0.84, max: 0.75, tau: 0.3, rise: 0.6, arm: 1.2, pitch: 0.04, fov: 70, afterLook: 1.0 },
  tipOut: { from: 0.9, full: 1.1, view: -0.82, bottom: 1.0, box: [0.045, 0.1, -0.09, 0.1] as const, fov: 77, tau: 0.06, room: [0.55, 1.0] as const, roomY: 0.15, roomYaws: [-0.6, -0.3, 0, 0.3, 0.6] },
  /** The deadzone pivot is moved up toward the rat when a sphere this big there touches the world (P2-059). */
  pivotFree: 0.02,
  /** Deadzone anticipation looks this many seconds of horizontal travel ahead for something to rise over, and the gravity it predicts the jump's top with (P2-059). */
  riseLook: 0.25,
  riseGravity: MOVE.jump.rise,
  /** Sphere radius swept along the arm. Must exceed the near-plane corner distance (about 0.035 at near 0.02). */
  probeRadius: 0.04,
  /** Inside a squeeze gap: the pivot drops by this much (to the middle of the crawling body). */
  squeezeDrop: 0.045,
  /** Hemmed in (best arm shorter than `tightBelow`): sweep a smaller sphere and use a closer near plane (corner distance 0.0175 at near 0.01). */
  tight: { radius: 0.022, near: 0.01, below: 0.25 },
  near: 0.02,
  /** Arm lengths (m) at which the rat is fully shown and fully hidden (see `ratFade`). */
  fadeRat: { full: 0.15, hidden: 0.06 },
  /** Orbit pitch limits in radians (positive lifts the camera). Floor of -0.05 keeps the camera sphere off the floor at 0.7 m. */
  pitch: { min: -0.05, max: 0.85, default: 0.16 },
  /** Extra pitch the spring arm may add in tight spaces. */
  lifts: [0, 0.15, 0.3, 0.5, 0.7, 0.9, 1.1, 1.3],
  maxElevation: 1.45,
  /** The view is tilted up by this much beyond looking straight at the pivot, so the world towers. */
  lookUp: 0.3,
  /**
   * While a subtitle box covers the bottom of the screen the view tips down by this much, which lifts the rat (and the
   * world) up the screen so the box never hides it. Measured at 1280x720 and 390x800 (verify checks the overlap).
   */
  subtitleTilt: 0.25,
  /**
   * Tucked into a hide spot the camera is a few cm from the rat (a 13 cm pocket under a fridge shortens the arm to almost nothing),
   * so the rat is huge in the frame and the same tilt leaves its feet under the box: the tilt grows by this factor at full hide (not in a tight pocket, where the camera sits 0.3 m away).
   */
  subtitleHideBoost: 1.4,
  /**
   * Feet anchoring: with the arm collapsed (a wall, a fridge pocket, clutter) the rat is huge and low in the frame. The rig projects the
   * rat's footprint (a ring of 13 cm around the feet: the tail); if it falls below this fraction of the half height under the centre (1 = the bottom edge), the view tips down
   * by the missing angle (smoothed) so the rat stays in the lower middle and above the subtitle box (its top edge is at -0.72).
   */
  anchor: { withSubtitle: 0.5, always: 0.82, maxTilt: 1.35, tauIn: 0.05, tauOut: 0.2, ring: 0.13 },
  /**
   * Tight hide spots (a pocket under a fridge, a bench with a low top): when a ray up from the feet hits a ceiling within `ceiling` m
   * the hide camera behaves like inside a squeeze gap (low pivot, level arm, short arm) and, if the arm points into a wall
   * (clear for less than `minArm` m), swings to the nearest direction that has `goodArm` m of room. Without this the avoid rule and the
   * default pitch drive the camera into the ceiling and the rat is faded out with a floor tile filling the screen.
   */
  tightHide: { ceiling: 0.25, arm: 0.36, minArm: 0.3, goodArm: 0.34, tau: 0.08 },
  /**
   * P6-017: going down a pole with under `minArm` m free behind the rat (or `ahead` m below him), the yaw eases (`rate` rad/s) to the
   * nearest side with `goodArm` m. P6-054: the arm is also judged as it really rises (a level arm passed under M44's stand shelf,
   * the raised one hit it), `depths` m below him too. Where the orbit there would run the arm into something (M44: the camera behind
   * the rat through a hole in a wall, the shelf over the pole) the camera cuts there at once, once a climb: swinging, the arm fell to
   * 0.04 m with Haru's head out of the lens. `orbitStep` rad is the sampling of that orbit, at the rat's fall speed (at least `fall` m/s). The pivot
   * stops `floorGap` m over what is under it.
   */
  poleSwing: { minArm: 0.3, goodArm: 0.6, rate: 4.5, ahead: 0.45, depths: [0, 0.15, 0.3, 0.45], orbitStep: 0.15, fall: 0.5, floorGap: 0.08 },
  /**
   * P6-039: climbing up a pole whose top comes out past a thin deck that lies over the orbit (the arcade's walkway ladder: the rail stands
   * 5 cm off the landing's edge, the camera behind the rat is under the landing). The camera cannot follow the rat up: it was pressed
   * against the underside, the arm fell to 3 cm and the view tipped straight down over the edge. Once the deck is `ahead` m over the
   * camera and within `maxLift` m of the pivot, the camera cuts once to above the deck (same yaw): the pivot is held `margin` m over the
   * deck's top (the arm's 4 cm probe clears it) until the rat's own pivot gets there, the arm the longest of `arms` that is free. The deck is dithered on the line to the
   * rat for those few frames. Deck: at most `thin` m thick. Down the pole (`release` m under its top) it cuts back.
   */
  deck: { ahead: 0.16, thin: 0.12, margin: 0.06, maxLift: 0.26, release: 0.34, arms: [0.7, 0.58, 0.48, 0.38] },
  /**
   * Rear up (P2-056, GAME.md "Rat anatomy"): the pivot rises to the reared rat's eyes (about 0.17 m), the orbit lifts and the
   * arm closes in a little, and the view tips down, so the camera sees the floor behind a 0.12 m obstacle the rat faces.
   * Eased with `tau` (s); gone again when the rat drops onto all fours.
   */
  rear: { rise: 0.09, pitch: 0.14, arm: 0.6, tilt: 0.12, tau: 0.12 },
  /**
   * P3-034: on a line (a hook swing or a zip line) with nothing under the framed point for `minDrop` m (a swing out over the
   * arcade from the roof walkway), the orbit pitch lifts to at least `pitch` (eased with `tau`), so the view looks down past
   * the rat at the deck or the floor it will land on instead of level at the far wall. Look input wins: the lift fades while
   * the player looked within `afterLook` s.
   */
  line: { pitch: 0.55, minDrop: 1.5, tau: 0.45, afterLook: 1.5 },
  /**
   * P7-364: a hard pumped swing (M18's roof hooks: a 1.7 m line, arcs past 60 degrees). The framed point follows the rat
   * only part way (`SWING_CAM.follow` in player.ts), so at the back peak the rat came 0.6 m back toward a 0.7 m arm: the
   * lens 6 cm from its legs. Three parts, all only on a line (`CameraFrameInput.swing`):
   * - arm: the arm grows to at least `margin` m past the arc's reach back from the framed point (horizontal, at the line
   *   pitch), eased with `tau`; the arm sweep still shortens it at a wall.
   * - yaw: on a steerable hook (the stick turns the plane) the yaw eases at `rate` rad/s onto the plane's axis (the side
   *   nearer the view), so the swing stays along the arm; never across it (a stick held across steers instead of pumping).
   *   Look input wins for `afterLook` s.
   * - guard: the hanging rat itself (paws, feet and tail tip, each grown by `r` m) stays inside `band` (NDC, both axes):
   *   the view turns and tilts by exactly what is missing, at most `max` rad, and eases back with `tauOut`.
   */
  swingCam: { margin: 0.6, pitch: 0.55, tau: 0.35, rate: 1.2, afterLook: 1.5, band: 0.82, r: 0.05, max: 0.8, tauOut: 0.25 },
  /**
   * P4-029: a follower on the rat's trail (the kitten behind young Tetsu, `CameraFrameInput.follower`, within `near` m of
   * the feet) stays in view: at the walk arm it sat 0.35 to 0.8 m behind the rat, under or behind the camera (a dither patch
   * at the bottom edge). The pivot moves `back` of the way toward it (at most `maxBack` m, never into geometry), the arm
   * grows to `arm` and the orbit pitch rises to at least `pitch`, all eased with `tau`: the rat upper middle, the follower
   * lower middle. Only in the plain follow framing (not hidden, squeezed, in a tunnel, reared or in a cutscene).
   * Stopped (under `still` m/s, no move input, no look input for `afterLook` s) the follower sits right behind the rat, on
   * the camera's line to it: the yaw swings at `swingRate` rad/s until the arm is `side` rad off the follower's bearing,
   * to the side with the longer clear arm, so the two sit side by side in the frame.
   */
  follower: { arm: 1.05, pitch: 0.46, back: 0.5, maxBack: 0.3, near: 1.6, tau: 0.5, side: 1.25, swingRate: 2.2, still: 0.3, afterLook: 0.6 },
  /**
   * P4-067 fight framing (`CameraFrameInput.foe`: the rat the soft lock picked, or the nearest rival fighting Haru, within
   * `near` m): the pivot moves `shift` of the way toward it (at most `maxShift` m, never into geometry), the arm grows to
   * `arm` and the orbit pitch rises to at least `pitch`, eased with `tau`, so Haru and the rival share the frame. With no look
   * input for `afterLook` s the yaw swings at up to `swingRate` rad/s until the rival is within `cone` rad of the view's
   * middle (over Haru's shoulder); auto follow rests while it frames a foe.
   */
  foe: { arm: 1.0, pitch: 0.36, shift: 0.45, maxShift: 0.32, near: 2.6, tau: 0.35, cone: 0.55, swingRate: 2.6, afterLook: 1.0 },
  /**
   * P7-294: a watcher's scan starting near the rat (`CameraFrameInput.attend`, his eyes; M11's bagman looking up): when he is
   * more than `off` rad off the view's middle (off screen or at its edge) the yaw turns at up to `rate` rad/s until he is
   * within `cone` rad: a nudge that shows him, never a cut and never centred. Only while the player does not own the yaw
   * (P7-231 `lookOwn`: any look input since the stick was last pushed), `afterLook` s after the last look input, and never in
   * a guide, a boss fight, a fight, a shot, a hide, a squeeze or a tube.
   */
  attend: { off: 0.62, cone: 0.5, rate: 1.6, afterLook: 1.2 },
  /**
   * Framing guard (P2-059, TECH.md "Framing"): the middle of the rat's screen box (its 9 x 12 x 23 cm box, as
   * `region('ratScreen')` projects it) is kept within `band` of the half height from the centre (0.69: inside the middle
   * 70% with a margin). Outside it the view tips by exactly the missing angle that step (a double jump, a drop past a deck
   * edge where the arm is cut short), then eases back with `tauOut`. A full jump on flat ground stays inside the band, so
   * the guard never moves its horizon. Not in hide spots, squeeze gaps, tunnels or cutscenes (their own framing).
   * P2-136: in the air it also keeps the tail tip (`CameraFrameInput.tail`) under `tailEdge` of the half height above the
   * centre (only tipping up): from a close, steep camera (the M01 opening pitch with a subtitle up) a full jump's curled
   * tail rose past the top edge although the box centre was inside the band. At the jump wall the tip has room, so no tilt.
   */
  guard: { band: 0.69, tauOut: 0.2, maxTilt: 1.2, tailEdge: 0.9 },
  /** Seconds the subtitle framing outlasts the box. */
  subtitleHold: 0.6,
  /**
   * A subtitle that comes up this soon (s of sim) after a teleport, a respawn or a restart gets its framing at once: the cut
   * hides the jump, and easing it in would leave the rat under the box for the first frames (P2-059: the camera steps on
   * the sim clock, so a held sim no longer lets it settle).
   */
  subtitleCut: 0.5,
  /** Lens (P2-071, decisions.md 2026-10-08): 62 degrees, narrowing to 58 as the arm shortens from `closeFrom` to `closeAt`, 68 at a sprint. */
  fov: { base: 62, close: 58, sprint: 68, closeFrom: 0.55, closeAt: 0.34 },
  /** Shake angle under this (deg) counts as none (`shakeDeg`). */
  shakeFloor: 1e-4,
  /** Smoothing time constants in seconds. */
  tau: { orbit: 0.045, distOut: 0.18, liftUp: 0.08, liftDown: 0.3, fov: 0.2, shot: 0.25, subtitle: 0.22, shotOffset: 0.3 },
} as const;

/**
 * What a camera guide gives (`PlayerCtx.cameraGuide`): a yaw (P2-076), a yaw with an arm and an orbit pitch (P5-083), or a
 * held yaw (P7-179, `CameraFrameInput.guideHold`: a mission's local camera hint), or null for none.
 */
export type CameraGuideAt = number | { yaw: number; arm: number; pitch: number; close?: number; rate?: number } | { yaw: number; hold: true } | null;

/** A cutscene framing: shifts the pivot, optionally aims the view at a world point, and can override the distance. */
export interface CameraShot {
  /** Added to the pivot (meters, world space). */
  pivotOffset?: [number, number, number];
  /** World point to aim at; blended in by `weight` (0 = normal follow aim, 1 = looks exactly at it). */
  lookAt?: [number, number, number];
  weight?: number;
  distance?: number;
  /**
   * P7-178: once this shot is cleared the view eases back from its `lookAt` (`CAMERA.tau.shot`) instead of cutting back to
   * the follow aim (M22's taught crow dive: a short look up at the crow, then down to its shadow).
   */
  easeOut?: boolean;
  /** P7-178: the release's time constant (s) for an `easeOut` shot (default `CAMERA.tau.shot`). */
  outTau?: number;
  /**
   * P7-207: the `pivotOffset` eases in (and back out once the shot is cleared) over `CAMERA.tau.shotOffset` instead of jumping
   * (M22's taught dive moves the view out from between the ladder's grab rails).
   */
  easeOffset?: boolean;
}

export interface CameraFrameInput {
  /** Rat feet position (interpolated). */
  feet: { x: number; y: number; z: number };
  sneak?: boolean;
  sprint?: boolean;
  /**
   * 0 to 1: the rat is flattened inside a squeeze gap. The pivot drops to the flattened body and the arm levels out
   * (a rising arm would hit the lintel), so the camera backs straight out of the slot.
   */
  squeeze?: number;
  /** P6-017: climbing down a pole (`CAMERA.poleSwing`). */
  poleDown?: boolean;
  /** P6-039: on a pole, the feet height at its top (`CAMERA.deck`); `poleUp`: climbing up it now. */
  poleTop?: number;
  poleUp?: boolean;
  /** 0 to 1: the rat is tucked into a hide spot. The arm closes in on the spot (a short framing, not a cutscene shot). */
  hide?: number;
  /** Horizontal position of the nearest human while hiding: the arm swings to the side away from him so the camera never sits against his leg. */
  avoid?: { x: number; z: number };
  /**
   * P4-055: a second subject to frame beside the rat (hidePeek.ts). In a hide spot it is the threat (the searching human, a
   * hunting cat); without one the rig frames the way out of the spot. P4-067 hook: a fight rival can be passed here; the rig
   * uses it only while hidden for now.
   */
  frame?: PeekTarget | null;
  /** P4-055: the feet of the humans near the rat: the hide peek never puts the camera in their legs (a seated bather too). */
  people?: ReadonlyArray<{ x: number; y: number; z: number; r?: number }> | null;
  /**
   * P4-075: hidden, where the rat comes to rest in its spot (it slides there over `HIDE.tuck` s): the peek solves round that
   * point from its first step, so its first plan is the one it keeps.
   */
  hideRest?: { x: number; y: number; z: number } | null;
  /** P7-184: the hide spot's held peek framing (`HideSpot.peek`): the peek holds this orbit spot instead of solving one. */
  peekHold?: { yaw: number; elev: number; arm: number } | null;
  /** 0 or 1: the rat is reared up (P2-056). The pivot rises to its eyes and the arm lifts and closes a little, so the view sees over a 0.12 m obstacle. */
  rear?: number;
  /** P3-034: the rat hangs on a line (hook swing or zip line): over a drop the view looks down (`CAMERA.line`). */
  line?: boolean;
  /**
   * P7-364: on a swing (a cord or a hook line, `CAMERA.swingCam`): the plane heading (rad), whether the stick steers it (a
   * Thread-Line hook), how far back from the framed point the arc reaches (m, horizontal) and points of the hanging rat
   * (paws, feet, tail tip; world m) to keep in frame.
   */
  swing?: { yaw: number; steers: boolean; reach: number; pts: ReadonlyArray<{ x: number; y: number; z: number }> } | null;
  /** P4-029: a follower to keep in view (the kitten on young Tetsu's trail; `CAMERA.follower`). */
  follower?: { x: number; y: number; z: number };
  /** P4-067: the rival Haru fights, to frame beside him (`CAMERA.foe`). */
  foe?: { x: number; y: number; z: number };
  /** P7-203: the hook the Thread-Line aims at from the floor or a deck (world m): the view tilts up to show it (`CAMERA.hookAim`). */
  aim?: { x: number; y: number; z: number } | null;
  /** P7-294: a watcher looking up near the rat (his eyes): the view may turn a little to show him (`CAMERA.attend`). */
  attend?: { x: number; y: number; z: number } | null;
  /** P5-029: a boss fight runs: Gonzo, the grunts near Haru, the valve Haru turns share the frame (`bossCam.ts`). */
  boss?: BossFrameIn | null;
  /**
   * The rat's motion this step (P2-059): velocity (m/s), whether something holds it up (ground, a climb, a hide spot) and
   * whether it moves freely (ground or air mode). Without it the pivot stays on the feet, there is no lookahead and no
   * follow, and the `sprint` flag picks the sprint arm.
   */
  motion?: { vx: number; vy: number; vz: number; supported: boolean; free: boolean };
  /** P5-060: the rat swims (the low rim lift, `CAMERA.rim`, works in the water too). */
  swim?: boolean;
  /** P5-060: the surface of deep (floating) water under the rat (m), or undefined: a fall into it may use the rim lift. */
  water?: number;
  /** Auto follow strength (the Camera follow setting); off when missing. */
  follow?: FollowMode;
  /**
   * P7-237: the Camera distance setting's scale on the free arms (walk, sneak and the sprint pull back; `cameraArmScale`:
   * Near 1, Far 0.85 / 0.7). Hides, squeezes, tubes, drops, shots and boss plans keep their own arms. 1 when missing.
   */
  armScale?: number;
  /** P2-076: a yaw the region wants the camera to look along here (`CAMERA.guide`), or null. */
  guide?: number | null;
  /** P5-083: with `guide`, the arm (at least, m) and orbit pitch (rad) the region wants while it guides (`CAMERA.guide.tau`). */
  guideFrame?: { arm: number; pitch: number; close?: number; rate?: number } | null;
  /**
   * P7-179: with `guide`, the guided yaw is held as if the player had turned the camera there (`CAMERA.wallPull` (1)): no
   * ledge overlook yaw stop and no side swings turn it away, and the player owned wall pull, tip out and view cap apply. A
   * mission's local camera hint on a ledge with a wall behind (M27's sill: the way out over the plank).
   */
  guideHold?: boolean;
  /**
   * P2-076 attempt 2: the rat is in a tube (`CAMERA.tube`). Attempt 3: with the pipe's `heading` (the direction along it the
   * camera looks) and the `rail` point behind the rat (x, z), the camera rides the rail.
   */
  tube?: boolean | { heading: number; rail?: [number, number] };
  /** The rat's facing (rad, as `rotation.y`): with it the framing guard keeps the rat's box inside the middle of the frame. */
  facing?: number;
  /** P2-136: the tail tip relative to the feet (m, world axes, from the last drawn pose); the guard keeps it in frame in the air. */
  tail?: { x: number; y: number; z: number };
  /**
   * P2B-101: how far the drawn body sits back from the feet along the facing (m, the P2-150 nose stop). The feet anchoring
   * and the framing guard frame the drawn body, which is what the subtitle box must never cover.
   */
  bodyBack?: number;
}

export interface CameraFrameState {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  fov: number;
  /** Arm length that was actually used (m). */
  length: number;
  /** Length the arm wanted before collision. */
  desired: number;
  /** Extra pitch added by the tight-space lift (rad). */
  lift: number;
  /** Near plane to use this frame (closer when hemmed in so the camera can sit nearer the rat without clipping). */
  near: number;
  /** The camera sits beyond geometry that blocks the line to the rat (that geometry must be dithered, see occluderDither). */
  through: boolean;
  /** 0 to 1: tunnel framing weight (squeeze, low ceiling). */
  tunnel: number;
  /** Framing guard tilt this step (rad, + looks up; 0 while the rat sits inside the band). */
  guard: number;
  /** P2-132 (probe): the ledge drop framing weight (0 to 1) and the feet anchoring tilt (rad) this step. */
  drop: number;
  anchor: number;
  /** P2-105: the pivot without the camera weight lag (world m) and the lens the speed pull back eases toward (deg). */
  goal: THREE.Vector3;
  fovGoal: number;
}

/**
 * Opacity of the rat for a camera arm of `length` m. The rat is about 0.2 m long, so a camera pressed against a wall
 * with the arm shorter than 0.15 m sits inside or against the body: the rat fades out between 0.15 and 0.06 m and is
 * gone below that, instead of filling the screen with fur.
 */
export function ratFade(length: number): number {
  const t = Math.min(1, Math.max(0, (length - CAMERA.fadeRat.hidden) / (CAMERA.fadeRat.full - CAMERA.fadeRat.hidden)));
  return t * t * (3 - 2 * t);
}

/** Walk and sneak lens for an arm of `length` m: 62 degrees, narrowing to 58 as the arm closes in (rubric 14). */
export function lensFor(length: number): number {
  const f = CAMERA.fov;
  const t = Math.min(1, Math.max(0, (length - f.closeAt) / (f.closeFrom - f.closeAt)));
  return f.close + (f.base - f.close) * (t * t * (3 - 2 * t));
}

const wrapAngle = (d: number): number => {
  let a = (d + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};
const approach = (cur: number, target: number, dt: number, tau: number): number => cur + (target - cur) * (1 - Math.exp(-dt / tau));

/** Unit vector from the pivot toward the camera for an orbit `yaw` (the rat's heading) and elevation `pitch`. */
export function armDirection(yaw: number, pitch: number, out = new THREE.Vector3()): THREE.Vector3 {
  const cp = Math.cos(pitch);
  return out.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
}

export class CameraRig {
  /** Target yaw and pitch (what the player asked for). Movement is relative to `yaw`. */
  yaw: number;
  pitch: number = CAMERA.pitch.default;
  private sYaw: number;
  private sPitch: number;
  private lift = 0;
  private length: number = CAMERA.distance.walk;
  /** P2-140: the arm is held longer than the clear length this step by the rate cap (`CAMERA.armRate`). */
  private armHeld = false;
  /** P2-140: seconds the lift may not ease down after a bump over an edge (CAMERA.armRate.keep). */
  private liftKeep = 0;
  /** P2-142: smoothed channel rim height the pivot is raised by (CAMERA.channel). */
  private chanS = 0;
  /** P5-060: smoothed low rim lift of the pivot (CAMERA.rim). */
  private rimS = 0;
  /** P6-039: the top of the thin deck the pivot is held over on the way up a pole (`CAMERA.deck`), or null. */
  private deckTop: number | null = null;
  /** P5-060 read only (cameraInfo): the pivot's low rim lift now (m, CAMERA.rim). */
  get rimLift(): number {
    return this.rimS;
  }
  private desiredS: number = CAMERA.distance.walk;
  /** P7-237: the last Camera distance scale on the free arms (`CameraFrameInput.armScale`); a snap starts at that arm. */
  private armK = 1;
  private fov: number = CAMERA.fov.base;
  private shot: CameraShot | null = null;
  private shotW = 0;
  /** P7-207: the eased pivot offset of an `easeOffset` shot (and its release); `offEaseOn` while it is not back at zero. */
  private readonly offS = new THREE.Vector3();
  private offEaseOn = false;
  /** P7-178: the cleared shot's aim the view eases back from (an `easeOut` shot), or null. */
  private shotOut: [number, number, number] | null = null;
  private shotOutTau: number = CAMERA.tau.shot;
  /**
   * Opening framing (P2-114): a longer arm set at a spawn (an anchor's `arm`) and kept until the player first looks or the
   * rat moves, then the arm eases back to the normal follow distance. 0 when off.
   */
  private openingArm = 0;
  /** 1 while a subtitle box is on screen (target) and its smoothed value. */
  private subtitleOn = 0;
  private subtitleS = 0;
  /** Seconds the framing is kept after the box hides, so the gap between two lines does not make the view bob. */
  private subtitleHold = 0;
  /** 0 to 1: the rat is tucked into a spot with a low ceiling (smoothed, see `CAMERA.tightHide`). */
  private tightS = 0;
  /** 0 to 1: tunnel framing, the smoothed max of squeeze and the low ceiling. */
  private tunnelS = 0;
  /** Extra downward tilt (rad) the feet anchoring adds, smoothed. */
  private anchorS = 0;
  /** 0 to 1: rear up framing, smoothed. */
  private rearS = 0;
  /** P3-034: the line over a drop pitch lift's eased weight (`CAMERA.line`). */
  private lineS = 0;
  /** P7-364: the swing arm (m, eased; 0 off a line), the swing guard's view turn and tilt (rad) (`CAMERA.swingCam`). */
  private swingArm = 0;
  private swingTurn = 0;
  private swingTilt = 0;
  /** P4-029: the follower framing's eased weight and its eased pivot shift toward the follower (world x, z; `CAMERA.follower`). */
  private followerS = 0;
  /** P4-067: the fight framing's eased weight (`CAMERA.foe`; its pivot shift shares `followerD`). */
  private foeS = 0;
  /** P5-083: the guide's frame (`CameraFrameInput.guideFrame`): its eased weight and the last arm and pitch it asked for. */
  private guideS = 0;
  private guideArm = 0;
  private guidePitch = 0;
  /** P6-051: a guide that comes in close (the release beat's two shot): the arm it eases to, 0 for none. */
  private guideClose = 0;
  /** P4-067 probe: the fight framing's weight now (0 off, 1 framing a rival beside the rat). */
  get foeWeight(): number {
    return Math.round(this.foeS * 1000) / 1000;
  }
  private readonly followerD = { x: 0, z: 0 };
  /** P5-098: the share of the follower or boss lean the pivot got last step (a cut eases back out in a boss fight). */
  private leanCutK = 1;
  /** P5-029 the boss framing (`bossCam.ts`): its eased weight, the orbit plan and its age, the eased view turn (rad). */
  private bossS = 0;
  private bossPlan: BossPlan | null = null;
  private bossAge = 0;
  private bossDy = 0;
  private bossDp = 0;
  private bossYawOff = 0;
  /** P7-392: last step's boss view pitch (rad; NaN: none), for the view's pitch rate cap (`BOSS_CAM.pitchRate`). */
  private bossViewPitch = Number.NaN;
  private bossSubs: BossSubject[] = [];
  /** P5-033: the region's extra HUD panels this fight frame (a mission's tracker). */
  private bossHudExtra: readonly NdcBox[] = [];
  /** P6-033: the frame's `cut` last step, and the cuts taken (probe). */
  private bossCutOn = false;
  bossCuts = 0;
  /** P5-033: the HUD panels the boss framing keeps Haru and Gonzo off now: the fight's, the region's extra, a line's subtitle box. */
  private bossHudNow(): readonly NdcBox[] {
    const sub = this.subtitleOn > 0 || this.subtitleHold > 0;
    if (!sub && this.bossHudExtra.length === 0) return BOSS_CAM.hud;
    return [...BOSS_CAM.hud, ...this.bossHudExtra, ...(sub ? [BOSS_CAM.subtitle] : [])];
  }
  private bossIds = '';
  private bossVel = new Map<string, { x: number; z: number; vx: number; vz: number }>();
  private bossLast: { out: number[]; hud: number[]; ids: string[] } | null = null;
  /** P5-099: the boss lens's extra degrees (eased; the lens stays at or under `CAMERA.fov.sprint`) and the tunnel framing's weight last step (probe). */
  private bossWide = 0;
  private bossFov0: number = CAMERA.fov.base;
  /**
   * P5-098 the no snap record (probe `region('bossCam', {snap: 'take'})`): per sim step of the boss framing, the view's turn
   * and pitch (rad) and the camera's move (m) from the last step, and the jump of Haru's NDC centre; the most since the last
   * take. A settle (`fresh`, Haru placed) starts it again.
   */
  private bossSnapPrev: { yaw: number; pitch: number; x: number; y: number; z: number; nx: number; ny: number } | null = null;
  private bossSnap = { steps: 0, yaw: 0, pitch: 0, cam: 0, ndc: 0, why: '' };
  /** P5-098 diagnosis: the rig's state behind the last step (arm, lift, ledge drop, view turn, pivot), kept for the worst step. */
  private bossSnapState: number[] = [];
  /** P6-061: the last 8 boss steps (camera, arm, clear, desired, through, held, move cap and swing holds, lift, orbit, pivot y), quoted in the snap record's `why`. */
  private bossTrail: number[][] = [];
  private bossTrailAt = 0;
  private trailClear = 0;
  private trailDesired = 0;
  /** P5-098 attempt 2: scratch for the boss move cap, and the steps it held the camera back (probe). */
  private readonly bossMv = new THREE.Vector3();
  private bossHeld = 0;
  /** P6-061: steps the boss orbit's swing stopped short of a solid (probe `bossInfo.swingHeld`). */
  private bossSwingHeld = 0;
  private sqS = 0;
  /** P5-029 probe: the boss framing's weight, its plan and the last view turn. */
  get bossInfo(): { on: number; plan: BossPlan | null; turn: [number, number]; last: { out: number[]; hud: number[]; ids: string[] } | null; cam: number[]; view: number[]; arm: number; lift: number; wide: number; sq: number; drop: number; held: number; swingHeld: number } {
    const r = (v: number): number => Math.round(v * 1000) / 1000;
    const p = this.bossPlan;
    const e = new THREE.Euler().setFromQuaternion(this.state.quaternion, 'YXZ');
    return { on: r(this.bossS), plan: p ? { yaw: r(p.yaw), elev: r(p.elev), arm: r(p.arm), sx: r(p.sx), sz: r(p.sz), cost: r(p.cost), loss: r(p.loss) } : null, turn: [r(this.bossDy), r(this.bossDp)], last: this.bossLast, cam: [this.state.position.x, this.state.position.y, this.state.position.z].map(r), view: [r(e.y), r(e.x)], arm: r(this.length), lift: r(this.lift), wide: r(this.bossWide), sq: r(this.sqS), drop: r(this.dropS), held: this.bossHeld, swingHeld: this.bossSwingHeld };
  }
  /** Hard landing shake (P2-058): strength (0 to 1) and its age (s); a small rotation jitter, never a move into a wall. */
  private shakeK = 0;
  private shakeAge = 9;
  private readonly shakeQ = new THREE.Quaternion();
  private readonly shakeE = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly anchorV = new THREE.Vector3();
  /** P2B-101: the drawn body's point on the floor (the feet less the nose stop hold back). */
  private readonly bodyV = new THREE.Vector3();
  private readonly anchorQ = new THREE.Quaternion();
  private readonly dir = new THREE.Vector3();
  private readonly pivot = new THREE.Vector3();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly state: CameraFrameState = {
    position: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    fov: CAMERA.fov.base,
    length: 0,
    desired: 0,
    lift: 0,
    near: CAMERA.near,
    through: false,
    tunnel: 0,
    guard: 0,
    drop: 0,
    anchor: 0,
    goal: new THREE.Vector3(),
    fovGoal: CAMERA.fov.base,
  };
  private readonly aimQ = new THREE.Quaternion();
  private readonly aimM = new THREE.Matrix4();
  /** The frame of the step before the last (render interpolation, see `applyTo`), and whether it must be copied from the next one. */
  private readonly prev: { position: THREE.Vector3; quaternion: THREE.Quaternion; fov: number } = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fov: CAMERA.fov.base };
  private fresh = true;
  /** Platformer follow parts (P2-059, cameraFollow.ts). */
  readonly follow = new AutoFollow();
  readonly ahead = new Lookahead();
  readonly deadzone = new Deadzone();
  readonly moveRef = new MoveRef();
  /** Smoothed 0..1 fast run pull back (arm and lens). */
  private pullK = 0;
  /** Lens before the speed widening, smoothed. */
  private lensS: number = CAMERA.fov.base;
  /** A story dialogue line is up: the follow keeps still. */
  private dialogue = false;
  /** Seconds of sim since the last `snap` (teleport, respawn), see `CAMERA.subtitleCut`. */
  private sinceSnap = 0;
  /** Framing guard tilt (rad, + looks up), see `CAMERA.guard`. */
  private guardS = 0;
  private readonly guardV = new THREE.Vector3();
  /** Lookahead actually used this step after the wall check (world x, z). */
  readonly lead = { x: 0, z: 0 };
  /** Ledge drop framing (see `CAMERA.drop`): latched on, and its smoothed weight. */
  private dropOn = false;
  private dropS = 0;
  private readonly fallPts = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  private readonly keepPivot = new THREE.Vector3();
  private readonly prevPivot = new THREE.Vector3();
  private prevPivotOk = false;
  private readonly dropV = new THREE.Vector3();
  private readonly dropD = new THREE.Vector3();
  /** P2-132 drop landing calm (see `CAMERA.drop`): the view pitch put out last step (NaN when unknown) and whether it still trails the framing. */
  private viewS = Number.NaN;
  /** 1 in the air, eased to 0 after the touch down: the weight of the drop swoop (see `CAMERA.drop.tauSwoop`). */
  private swoopS = 1;
  /** 0 to 1: the drop's extra lead along the fall (see `CAMERA.drop.lead`). */
  private dropLeadS = 0;
  private readonly dropLeadDir = { x: 0, z: 0 };
  private calmTrail = false;
  /**
   * Camera weight lag (CAMERA.lag): the trail (goal minus lagged pivot, world x z), the smoothed velocity, the goal of the
   * last step and whether that is set.
   */
  readonly lagD = { x: 0, z: 0 };
  private readonly lagV = { x: 0, z: 0 };
  private readonly lagPrev = { x: 0, z: 0 };
  private lagInit = false;
  /** Jump headroom (CAMERA.apexBack) in use: the slide back (m) and the extra lens (deg). */
  private apexS = 0;
  private apexFovS = 0;
  /** P6-017: the yaw the pole swing is easing to (`CAMERA.poleSwing`), null when none. */
  private poleYaw: number | null = null;
  /** P6-054: cuts the pole swing took (`cameraInfo.poleCuts`); one a climb down at most (a second one in a row reads as a stutter). */
  poleCuts = 0;
  private poleCut = false;
  /** Wall hugging framing: the yaw the camera is turning to (null when none, see `wallSwing`). */
  private swingTo: number | null = null;
  /** P2-180: the swing in progress is the back to a wall swing of a still rat (dropped on move input). */
  private swingBack = false;
  /** P2-180: the move stick's size at the last `moveYaw` (the player's move input this step). */
  private stickMag = 0;
  /** P7-231: the player looked since the move stick was last pushed: the yaw is theirs (`CAMERA.wallPull` (1)). */
  private lookOwn = false;
  /** P7-179: a held guide turns the yaw this step (`CameraFrameInput.guideHold`): the yaw counts as player owned. */
  private guideHeld = false;
  /** P7-231 and P7-179: the yaw is the player's, or a held guide's. */
  private get owned(): boolean {
    return this.lookOwn || this.guideHeld;
  }
  /** P7-294: the attend nudge turned the yaw last step (rad), and it is turning toward a watcher now (`CAMERA.attend`). */
  private attendTurn = 0;
  private attending = false;
  /** P7-231: the arm is pulled in against a wall in the open this step, and the eased lens weight (`CAMERA.wallPull` (2)). */
  private pullOn = false;
  private pullS = 0;
  /** P7-231 (probe): the player owns the yaw, the wall pull is on, and its lens weight. */
  /** P7-294: the watcher nudge: turning now, and the last step's turn (rad). */
  get attendInfo(): { on: boolean; turn: number } {
    return { on: this.attending, turn: Math.round(this.attendTurn * 10000) / 10000 };
  }

  /** P7-203 probe: the hook aim tilt (rad) eased and wanted (`CAMERA.hookAim`). */
  get hookAimInfo(): { tilt: number; want: number; arm: number; pitch: number } {
    return { tilt: Math.round(this.aimS * 1000) / 1000, want: Math.round(this.aimWant * 1000) / 1000, arm: Math.round(this.aimW * 1000) / 1000, pitch: Math.round(this.aimLookW * 1000) / 1000 };
  }

  get wallPullInfo(): { lookOwn: boolean; on: boolean; weight: number; tip: number; tipBy: number; tipLow: number; tipRoom: number; tipRays: number[] } {
    return { lookOwn: this.lookOwn, on: this.pullOn, weight: Math.round(this.pullS * 1000) / 1000, tip: Math.round(this.tipS * 1000) / 1000, tipBy: Math.round(this.tipBy * 1000) / 1000, tipLow: Math.round(this.tipLow * 1000) / 1000, tipRoom: Math.round(this.tipRoom * 1000) / 1000, tipRays: [...this.tipRays] };
  }
  /** P7-271: the eased tip out weight (`CAMERA.tipOut`) and how far it raised the view pitch last step (rad, probe). */
  private tipS = 0;
  private tipBy = 0;
  /** P7-203: the hook aim's view tilt now (rad, + up; `CAMERA.hookAim`) and the tilt it wants (probe). */
  private aimS = 0;
  private aimWant = 0;
  /** P7-203: the hook aim's arm and orbit pitch weights (eased 0 to 1; the pitch one only without recent look input). */
  private aimW = 0;
  private aimLookW = 0;
  private tipLow = 0;
  private tipRoom = 0;
  private readonly tipRays: number[] = [];
  /** Squeeze swing (CAMERA.squeezeSwing): the yaw the camera is turning to inside a squeeze gap (null when none). */
  private squeezeTo: number | null = null;
  /** Seconds of sim since the last look input (P2-076, the camera guide waits for it). */
  private sinceLook = 99;
  /** P2-076 attempt 3: the view's look offset from the rail yaw in a tube (rad, at most `CAMERA.tube.look`), and eased. */
  private tubeLook = 0;
  private tubeLookS = 0;
  /** P2-076 attempt 3: 1 on a tube rail, eased to 0 after it (the arm keeps the rail's length a while, `CAMERA.tube.armTau`). */
  private tubeArmS = 0;
  /** P2-076 attempt 3: the last step rode a tube rail (look input then only turns the view, `tubeLook`). */
  private onRail = false;
  /** P2-076 attempt 3: the pipe's direction the camera looks along (last step's `tube.heading`), or null out of a tube. */
  private tubeHeading: number | null = null;
  /** P2-076 attempt 3 (probe): the last step's rail point (x, z), or null. */
  private tubeRailIn: [number, number] | null = null;
  /** P2-163 ledge overlook (CAMERA.overlook): on this step, its smoothed weight and the view's eased turn toward the facing (rad). */
  private overOn = false;
  private overS = 0;
  private sideS = 0;
  /** P2-168: back to a wall (with or without a drop ahead) on this step and its smoothed weight (the view cap). */
  private backOn = false;
  private backS = 0;
  /** P2-168: share of the overlook tilt still on (look input raising the view takes it off), and the look yaw since the last step. */
  private tiltK = 1;
  private lookYaw = 0;
  /** Aspect of the camera the rig was last applied to (the overlook's view turn keeps the rat inside a narrow frame). */
  private aspect = 16 / 9;
  private readonly snapEuler = new THREE.Euler();
  /**
   * P4-055 hide peek (hidePeek.ts): the plan (orbit yaw, elevation, arm), seconds until the next solve, the framed target
   * and the cached way out (with the feet it was found from), the eased weight of the view, the eased elevation, and the
   * view's yaw turn off the orbit this step (move input follows the view, like the overlook's `sideS`).
   */
  private peekPlan: PeekPlan | null = null;
  /** P4-055 attempt 2: the view's sideways slide off a wall face (`PeekPlan.bias`), eased (`PEEK.viewTau`). */
  private peekBiasS = 0;
  /** The solver query behind `peekPlan` (debug `peekTrace` re-runs it). */
  private peekQuery: PeekQuery | null = null;
  /** P7-184: scratch for the held peek framing's arm direction. */
  private readonly peekHoldDir = new THREE.Vector3();
  private peekAge = 0;
  private peekTarget: PeekTarget | null = null;
  private peekExit: PeekTarget | null = null;
  private readonly peekExitAt = { x: Number.NaN, z: Number.NaN };
  private peekS = 0;
  private peekW = 0;
  /** P4-055: the pocket's mouth the peek arm swings round (offset from the feet, `mouthOf`), and whether it is roofed. */
  private readonly peekMouth = { x: 0, z: 0, roofed: false };
  private readonly peekMouthBase = { x: 0, z: 0, roofed: false };
  /** P4-055: the way round (+1 / -1) the orbit turns to the plan, picked once per plan (the side with room for the arm). */
  private peekTurn = 0;
  /** P4-055: seconds the peek's turn has waited for room (`PEEK.wait`). */
  private peekHold = 0;
  /** P4-055: the transit height and arm the camera turns at (`peekStep`), and the arm the peek wants now. */
  private readonly peekTransit = { on: false, elev: 0, arm: 0 };
  private peekArm = 0;
  /** P4-055: a cut to the peek spot is due / happened this step (no interpolation, `peekInfo.cut`), and cuts this hide. */
  private peekCutNow = false;
  private peekCut = false;
  private peekCuts = 0;
  /** P4-055: sim seconds since the last peek cut. */
  private sinceCut = 99;
  /** P4-055: the camera spot of the last step (the peek's speed cap) and a scratch vector. */
  private readonly peekPrev = new THREE.Vector3();
  private peekPrevOk = false;
  private peekStay = 0;
  /** P4-055: where the target was at the last solve (a moving target is solved again sooner). */
  private readonly peekSolvedAt = { x: Number.NaN, z: Number.NaN };
  /** P4-055 attempt 3: the rat's feet at the last solve (a rat still sliding into its spot gets a new solve). */
  private readonly peekSolvedFeet = { x: Number.NaN, z: Number.NaN };
  private readonly peekV = new THREE.Vector3();
  private readonly peekV2 = new THREE.Vector3();
  private readonly peekGoal = new THREE.Vector3();
  private readonly peekBest = new THREE.Vector3();
  private peekTurnTo = Number.NaN;
  private peekElev: number = CAMERA.pitch.default;
  private peekYawOff = 0;
  /**
   * P4-075: look input since the hide began (only that holds the peek off for `PEEK.afterLook` s: a look just before hiding,
   * the bot's or the player's, no longer kept the camera behind the rat for the first 3 s of the hide), whether the peek was
   * on last step, and the view's eased turn off the centred pair (`peekFrame` shift: the HUD's push, eased, never a pop).
   */
  private peekLooked = false;
  /** P4-075: whether a subtitle line was up at the last solve. */
  private peekSolvedSub = false;
  /** P4-075: a solve waiting for its far pass on the next step (`solvePeekFar`). */
  private peekFarDue: { plan: PeekPlan; q: PeekQuery; finish: (plan: PeekPlan | null, q?: PeekQuery) => void } | null = null;
  /** P4-075 (probe): the peek view's last frame (the rat's and the target's boxes, the fit, the HUD's turn). */
  private peekLast: PeekFrameResult | null = null;
  private peekWasOn = false;
  /** P4-075 debug: the hide peek's last decisions (solve, adopt, cut), on the hide's clock (`region('peekLog')`). */
  private readonly peekLogRing: string[] = [];
  private peekClock = 0;
  private readonly peekShift = { x: 0, y: 0 };
  private peekShiftOk = false;
  /** P4-055: the drawn occluder index's segment test (umbrellas, signs, cloth without colliders), set by the player. */
  drawnBlocked: ((a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => boolean) | null = null;

  constructor(
    private readonly probe: CameraProbe,
    yaw = 0,
  ) {
    this.yaw = yaw;
    this.sYaw = yaw;
    this.sPitch = this.pitch;
  }

  /** Raw look input (before sensitivity and invert) applied so far, for frame rate free checks (`cameraInfo.lookIn`). */
  readonly lookIn = { x: 0, y: 0 };

  /** Applies a look sample (radians) with the player's settings. */
  applyLook(look: { x: number; y: number }, cam: CameraSettings): void {
    this.lookIn.x += look.x;
    this.lookIn.y += look.y;
    const d = lookDelta(look, cam);
    // Any look input wins over auto follow at once, and turns a held move direction with the camera.
    if (Math.abs(look.x) > 1e-7 || Math.abs(look.y) > 1e-7) {
      // P4-055: the hide peek lets go of the elevation at once, rebased so the look goes on from where the camera is.
      if (this.peekW > 0) {
        this.pitch = Math.min(CAMERA.pitch.max, Math.max(CAMERA.pitch.min, this.pitch + (this.peekElev - this.pitch) * this.peekW));
        this.peekW = 0;
      }
      this.sinceLook = 0;
      this.peekLooked = true;
      this.lookOwn = true;
      this.follow.look();
      this.openingArm = 0;
      this.squeezeTo = null;
    }
    if (this.onRail) {
      // P2-076 attempt 3: in a tube the look is a small offset from the rail yaw (CAMERA.tube.look, it springs back) and
      // never turns the move direction (that stays along the pipe, `moveYaw`).
      const T = CAMERA.tube;
      this.tubeLook = Math.max(-T.look, Math.min(T.look, this.tubeLook + d.dyaw));
    } else {
      this.moveRef.look(d.dyaw);
      this.yaw = wrapAngle(this.yaw + d.dyaw);
      this.lookYaw += Math.abs(d.dyaw);
    }
    // P2-168: in a ledge overlook the look moves its tilt first (raising the view takes it off, lowering puts it back),
    // then the orbit pitch: the player can always lift the view (the den to kitchen shelf's grate overhead).
    let dp = d.dpitch;
    if (this.overS > 0 && dp !== 0) {
      const T = CAMERA.overlook.tilt;
      const take = dp < 0 ? -Math.min(this.tiltK * T, -dp) : Math.min((1 - this.tiltK) * T, dp);
      this.tiltK = Math.min(1, Math.max(0, this.tiltK + take / T));
      dp -= take;
    }
    this.pitch = Math.min(CAMERA.pitch.max, Math.max(CAMERA.pitch.min, this.pitch + dp));
  }

  /** The yaw move input (stick x right, y forward) is relative to this step: the camera yaw, locked while a direction is held. */
  moveYaw(stickX: number, stickY: number): number {
    this.stickMag = Math.hypot(stickX, stickY);
    // P7-231: the move stick hands the yaw back to the follow rules.
    if (this.stickMag >= CAMERA.overlook.stickIdle) this.lookOwn = false;
    // P2-163: in a ledge overlook the view is turned toward the rat's facing (`sideS`): move input follows the view.
    // P4-055: in a hide peek the view is turned toward the threat (`peekYawOff`): move input follows the view too.
    const ref = this.moveRef.yawFor(stickX, stickY, wrapAngle(this.yaw + this.sideS + this.peekYawOff + this.bossYawOff));
    if (this.tubeHeading === null) return ref;
    // P2-076 attempt 3: in a tube, along the pipe (the direction nearest the reference); a held reference follows the bends.
    const along = nearestAlong(this.tubeHeading, ref);
    this.moveRef.hold(along);
    return along;
  }

  /** The yaw move input is relative to right now (debug `cameraYaw`: the held reference, else what `moveYaw` would take). */
  get moveBase(): number {
    const ref = this.moveRef.locked ?? wrapAngle(this.yaw + this.sideS + this.peekYawOff + this.bossYawOff);
    return this.tubeHeading === null ? ref : nearestAlong(this.tubeHeading, ref);
  }

  /** P2-076 attempt 3 (probe): the last step rode a tube rail, and the view's look offset there (rad, eased). */
  get railOn(): boolean {
    return this.onRail;
  }
  get tubeView(): number {
    return this.tubeLookS;
  }
  get tubeRail(): { heading: number | null; rail: [number, number] | null } {
    return { heading: this.tubeHeading, rail: this.tubeRailIn };
  }

  /** P2-076 attempt 3: the rat was in a tube last step (move input runs along the pipe). */
  get tubeAimed(): boolean {
    return this.tubeHeading !== null;
  }

  /** P2-076 attempt 3: the yaw the tube rail is judged against (the pipe direction the camera looked along last step). */
  get tubeAim(): number {
    return this.tubeHeading ?? this.yaw;
  }

  /** The visible camera yaw (smoothed), as opposed to the target `yaw`. */
  get camYaw(): number {
    return this.sYaw;
  }

  /** A story dialogue line is (true) or is not on screen: auto follow holds still while it is. */
  setDialogue(on: boolean): void {
    this.dialogue = on;
  }

  /** Sets the target yaw and pitch without snapping the smoothed state (debug: a camera offset the follow then closes). */
  aim(yaw?: number, pitch?: number): void {
    this.swingTo = null;
    this.swingBack = false;
    this.lookOwn = false;
    this.guideHeld = false;
    this.faceLift = 0;
    this.squeezeTo = null;
    if (yaw !== undefined) this.yaw = wrapAngle(yaw);
    if (pitch !== undefined) this.pitch = Math.min(CAMERA.pitch.max, Math.max(CAMERA.pitch.min, pitch));
  }

  /** Jumps the smoothed state to the targets (respawn, tests); the next frame starts from there. */
  snap(yaw?: number, pitch?: number): void {
    if (yaw !== undefined) this.yaw = yaw;
    if (pitch !== undefined) this.pitch = Math.min(CAMERA.pitch.max, Math.max(CAMERA.pitch.min, pitch));
    this.sYaw = this.yaw;
    this.sPitch = this.pitch;
    this.lift = 0;
    this.length = CAMERA.distance.walk * this.armK;
    this.openingArm = 0;
    this.tunnelS = 0;
    this.tightS = 0;
    this.tubeLook = 0;
    this.tubeLookS = 0;
    this.onRail = false;
    this.tubeArmS = 0;
    this.tubeHeading = null;
    this.rearS = 0;
    this.followerS = 0;
    this.foeS = 0;
    this.guideS = 0;
    this.followerD.x = this.followerD.z = 0;
    this.leanCutK = 1;
    this.bossS = 0;
    this.bossPlan = null;
    this.bossAge = 0;
    this.bossDy = this.bossDp = this.bossYawOff = 0;
    this.bossViewPitch = Number.NaN;
    this.bossWide = 0;
    this.bossLast = null;
    this.bossIds = '';
    this.bossVel.clear();
    this.shotW = this.shot ? 1 : 0;
    this.shotOut = null;
    this.offS.set(0, 0, 0);
    this.offEaseOn = false;
    this.subtitleS = this.subtitleOn;
    this.subtitleHold = this.subtitleOn ? CAMERA.subtitleHold : 0;
    this.ahead.reset();
    this.deadzone.reset();
    this.follow.reset();
    this.moveRef.reset();
    this.pullK = 0;
    this.guardS = 0;
    this.dropOn = false;
    this.dropS = 0;
    this.liftKeep = 0;
    this.armHeld = false;
    this.chanS = 0;
    this.rimS = 0;
    this.deckTop = null;
    this.viewS = Number.NaN;
    this.calmTrail = false;
    this.dropLeadS = 0;
    this.prevPivotOk = false;
    this.sinceSnap = 0;
    this.lagReset();
    this.swingTo = null;
    this.swingBack = false;
    this.lookOwn = false;
    this.guideHeld = false;
    this.pullOn = false;
    this.pullS = 0;
    this.tipS = 0;
    this.tipBy = 0;
    this.aimS = this.aimWant = this.aimW = this.aimLookW = 0;
    this.faceLift = 0;
    this.squeezeTo = null;
    this.apexS = this.apexFovS = 0;
    this.overOn = false;
    this.overS = this.sideS = 0;
    this.backOn = false;
    this.backS = 0;
    this.tiltK = 1;
    this.lookYaw = 0;
    this.peekPlan = null;
    this.peekQuery = null;
    this.peekBiasS = 0;
    this.peekAge = 0;
    this.peekTarget = null;
    this.peekExit = null;
    this.peekExitAt.x = this.peekExitAt.z = Number.NaN;
    this.peekS = 0;
    this.peekW = 0;
    this.peekMouth.x = this.peekMouth.z = this.peekMouthBase.x = this.peekMouthBase.z = 0;
    this.peekMouthBase.roofed = false;
    this.peekMouth.roofed = false;
    this.peekTurn = 0;
    this.peekTurnTo = Number.NaN;
    this.peekHold = 0;
    this.peekTransit.on = false;
    this.peekArm = 0;
    this.peekCutNow = this.peekCut = false;
    this.peekCuts = 0;
    this.peekPrevOk = false;
    this.peekStay = 0;
    this.peekElev = this.pitch;
    this.peekYawOff = 0;
    this.peekShiftOk = false;
    this.peekWasOn = false;
    this.peekLooked = false;
    this.peekFarDue = null;
    this.shakeAge = 9;
    // P2-151: every eased value starts from the same place, so a respawn frames bit for bit the same whatever came before
    // (the settle's 40 steps leave a residue of the old value, and move_feel's runs after it read it).
    this.shakeK = 0;
    this.anchorS = 0;
    this.swoopS = 1;
    this.lensS = CAMERA.fov.base;
    this.desiredS = CAMERA.distance.walk * this.armK;
    // P7-334: the clocks and side choices the wall swings and nudges read start fresh too. The idle swing's judgement clock
    // (`faceAge`, up to `faceSwing.rest` s left from the last pose) decided on which step of the settle the first judgement
    // ran, so at back_alley denki_vent the camera came out east (yaw 0.9) or west (-1.0) of the rat by what came before.
    this.faceAge = 0;
    this.faceNow = this.wallNow = 0;
    this.faceTrace = { why: '', yaws: [] };
    this.sinceLook = 99;
    this.sinceCut = 99;
    this.stickMag = 0;
    this.attending = false;
    this.attendTurn = 0;
    this.lineS = 0;
    this.swingArm = 0;
    this.swingTurn = 0;
    this.swingTilt = 0;
    this.poleYaw = null;
    this.poleCut = false;
    // The last frame's "held out past a thin thing" belongs to the old camera spot.
    this.state.through = false;
    this.fresh = true;
  }

  private lagReset(): void {
    this.lagD.x = this.lagD.z = 0;
    this.lagV.x = this.lagV.z = 0;
    this.lagInit = false;
  }

  /**
   * One step of the camera weight lag (CAMERA.lag) after the feet at (gx, gz); updates `lagD`. `allowed` false or a preset
   * without lag eases the trail out.
   */
  private lagStep(step: number, gx: number, gz: number, allowed: boolean): void {
    if (step <= 0) return;
    const L = CAMERA.lag;
    if (!this.lagInit || Math.hypot(gx - this.lagPrev.x, gz - this.lagPrev.z) > L.jump) {
      this.lagReset();
      this.lagInit = true;
      this.lagPrev.x = gx;
      this.lagPrev.z = gz;
      return;
    }
    const vx = (gx - this.lagPrev.x) / step;
    const vz = (gz - this.lagPrev.z) / step;
    this.lagPrev.x = gx;
    this.lagPrev.z = gz;
    const tau = activeMove().cam.lag;
    const V = this.lagV;
    const D = this.lagD;
    if (!(tau > 0) || !allowed) {
      V.x = vx;
      V.z = vz;
      const k = Math.exp(-step / L.tauOff);
      D.x *= k;
      D.z *= k;
      return;
    }
    // Slow downs at once: the part of the change that brakes along the smoothed velocity.
    let dx = vx - V.x;
    let dz = vz - V.z;
    const sp = Math.hypot(V.x, V.z);
    if (sp > 1e-4) {
      const along = (dx * V.x + dz * V.z) / sp;
      if (along < 0) {
        V.x += (along * V.x) / sp;
        V.z += (along * V.z) / sp;
        dx = vx - V.x;
        dz = vz - V.z;
      }
    }
    const e = 1 - Math.exp(-step / tau);
    V.x += dx * e;
    V.z += dz * e;
    const off = Math.hypot(vx - V.x, vz - V.z);
    const gate = Math.max(0, 1 - off / L.tol) ** 2;
    const cx = V.x + L.k * gate * D.x;
    const cz = V.z + L.k * gate * D.z;
    D.x += (vx - cx) * step;
    D.z += (vz - cz) * step;
    const len = Math.hypot(D.x, D.z);
    if (len > L.max) {
      D.x *= L.max / len;
      D.z *= L.max / len;
    }
  }

  /**
   * P7-196: the subtitle tilt's scale, the UI text size as a factor (1, 1.25, 1.5): a bigger text size makes a taller box, so
   * the view tips down further (the box's top moves up about in step with its text).
   */
  subtitleTiltScale = 1;

  /** A subtitle box is (true) or is not (false) covering the bottom of the screen: the view eases down so the rat stays clear of it. Returns whether it changed. */
  setSubtitleFraming(on: boolean): boolean {
    const was = this.subtitleOn;
    this.subtitleOn = on ? 1 : 0;
    return was !== this.subtitleOn;
  }

  /**
   * Opening framing after a `snap` (P2-114): starts the arm at `arm` m and keeps it there until the player looks or the
   * rat moves; then the normal arm takes over (eased like any arm change).
   */
  setOpening(arm: number): void {
    this.openingArm = Math.max(0, arm);
    if (this.openingArm > 0) {
      this.desiredS = this.openingArm;
      this.length = this.openingArm;
    }
  }

  /** The opening arm still held (0 when none). */
  get opening(): number {
    return this.openingArm;
  }

  /** Cutscene framing; pass null to return to the follow camera. */
  setShot(shot: CameraShot | null): void {
    if (!shot && this.shot?.easeOut && this.shot.lookAt) {
      this.shotOut = [...this.shot.lookAt];
      this.shotOutTau = this.shot.outTau ?? CAMERA.tau.shot;
    } else if (shot) this.shotOut = null;
    this.shot = shot;
  }

  /** The probe plus the drawn occluder index, as the peek solver sees the world (P4-055). */
  private readonly peekWorld = {
    castSphere: (o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, max: number, r: number): number | null => this.probe.castSphere(o, d, max, r),
    sphereTouchesWorld: (p: { x: number; y: number; z: number }, r: number): boolean => this.probe.sphereTouchesWorld?.(p, r) ?? false,
    drawnBlocked: (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): boolean => this.drawnBlocked?.(a, b) ?? false,
  };

  /**
   * P4-055 hide peek, one step (`PEEK`, hidePeek.ts): while hidden (and not in a cutscene or a tube) the target is the
   * input's `frame` (the threat) or the way out of the spot; every `PEEK.resolve` s the solver picks the camera spot, and
   * unless the player looked within `PEEK.afterLook` s the orbit yaw turns there at a capped rate and the elevation eases
   * there (`peekW`). Returns whether it steers this step. The view's turn toward the target (`peekS`) is applied after the arm.
   */
  private peekStep(step: number, input: CameraFrameInput, hide: number, sq: number): boolean {
    const on = hide > 0.3 && !this.shot && !this.onRail && !(typeof input.tube === 'object');
    this.sinceCut += step;
    // P4-075: solved round where the rat comes to rest in its spot, not where it is on its slide in.
    const feet = input.hideRest ?? input.feet;
    let steer = false;
    // P4-075: a new hide: only look input from now on holds the peek off (`peekLooked`), and its first plan is cut to.
    const first = on && !this.peekWasOn;
    if (first) {
      this.peekLooked = false;
      this.peekShiftOk = false;
      this.peekCuts = 0;
      this.peekClock = 0;
      this.peekLogRing.length = 0;
      this.peekLast = null;
    }
    if (on) this.peekClock += step;
    // P4-075: out of the hide with the peek's camera far off (the far pass's 2 to 3 m arms): a cut back to the follow camera
    // (counted in `peekInfo.cuts`), not seconds of the arm closing in at its rate cap through the spot's cover.
    if (!on && this.peekWasOn && this.peekW > 0.5 && this.length > PEEK.exitCutArm) {
      this.fresh = true;
      this.peekW = 0;
      this.peekS = 0;
      this.peekCuts++;
      this.sinceCut = 0;
    }
    this.peekWasOn = on;
    // The player looked round during this hide: the peek lets him for `afterLook` s.
    const lookFree = !this.peekLooked || this.sinceLook > PEEK.afterLook;
    if (on) {
      if (!this.peekExit || !(Math.hypot(feet.x - this.peekExitAt.x, feet.z - this.peekExitAt.z) < 0.05)) {
        this.peekExit = exitTarget(this.peekWorld, feet);
        this.peekExitAt.x = feet.x;
        this.peekExitAt.z = feet.z;
        Object.assign(this.peekMouthBase, mouthOf(this.peekWorld, feet, this.peekExit));
        Object.assign(this.peekMouth, this.peekMouthBase);
      }
      const target = input.frame ?? this.peekExit;
      this.peekTarget = target;
      if (target) {
        this.peekAge -= step;
        // About 2 to 3 ms a solve: every `resolve` s while the target moves, every `resolveStill` s while it stands.
        // P4-055 attempt 3: also when the rat itself moved (the first solve comes as the hide starts, with the rat still
        // sliding into its spot: at the kitchen trash bin that plan pointed into the bin for a second).
        // P4-075: also when a subtitle line comes up or goes (its box is HUD the frame keeps clear).
        const sub = this.subtitleOn > 0 || this.subtitleHold > 0;
        // And when someone walks up to the camera (M26: the attendant's legs filled the frame's side between two solves).
        const cam = this.state.position;
        const crowded = !!input.people?.some((h) => Math.hypot(cam.x - h.x, cam.z - h.z) < PEEK.personClear + 0.15 + Math.max(0, (h.r ?? PEEK.personR) - PEEK.personR) && cam.y < h.y + 1.8);
        // P4-075 attempt 2: and when the live view has lost the threat (not whole, under the HUD, out of frame): a walking man
        // moved 0.25 m only every 0.6 s, the view meanwhile under the subtitle.
        const bad = this.peekBadView(target);
        const moved = Math.hypot(target.x - this.peekSolvedAt.x, target.z - this.peekSolvedAt.z) > 0.25 || Math.hypot(feet.x - this.peekSolvedFeet.x, feet.z - this.peekSolvedFeet.z) > PEEK.feetMoved || sub !== this.peekSolvedSub || crowded || bad;
        const H = input.peekHold;
        if (H) {
          // P7-184: the spot's held framing (`HideSpot.peek`): one plan a hide, never solved again (no swing or cut to chase the
          // threat round the spot); the view still pans toward him every step (`peekFrame`, after the arm).
          this.peekFarDue = null;
          if (first || !this.peekPlan) {
            const B = this.peekMouthBase;
            const py = feet.y + CAMERA.pivotHeight - CAMERA.squeezeDrop * sq;
            const d = armDirection(H.yaw, H.elev, this.peekHoldDir);
            const cam = { x: feet.x + B.x + d.x * H.arm, y: py + d.y * H.arm, z: feet.z + B.z + d.z * H.arm };
            this.peekAdopt({ yaw: H.yaw, elev: H.elev, arm: H.arm, score: 0, seen: 1, rat: true, fit: 1, cam, bias: 0 }, null, B, feet, py, lookFree, first);
          }
        } else if (this.peekAge <= 0 || !this.peekPlan || (moved && this.peekAge < PEEK.resolveStill - PEEK.resolve)) {
          this.peekAge = PEEK.resolveStill;
          this.peekSolvedAt.x = target.x;
          this.peekSolvedAt.z = target.z;
          this.peekSolvedFeet.x = feet.x;
          this.peekSolvedFeet.z = feet.z;
          this.peekSolvedSub = sub;
          // Judged with the peek's own lens (PEEK.fov, the widest the rubric allows outside a sprint).
          const halfV = (PEEK.fov * Math.PI) / 360;
          const halfH = Math.atan(Math.tan(halfV) * this.aspect);
          const B = this.peekMouthBase;
          const py = feet.y + CAMERA.pivotHeight - CAMERA.squeezeDrop * sq;
          const queries = new Map<PeekPlan, PeekQuery>();
          const solveAt = (mx: number, mz: number, roofed: boolean, noFar: boolean): PeekPlan | null => {
            const q: PeekQuery = {
              subtitle: sub,
              pivot: { x: feet.x + mx, y: py, z: feet.z + mz },
              rat: { x: feet.x, y: feet.y + 0.05, z: feet.z },
              target,
              second: target.kind !== 'exit' ? this.peekExit : null,
              people: input.people ?? null,
              wallOut: this.peekExit?.dir ?? null,
              yaw: this.yaw,
              prefer: this.peekPlan?.yaw ?? null,
              halfH,
              halfV,
              tight: roofed,
              noFar,
              keepFar: !!this.peekPlan?.out && (this.peekPlan?.arm ?? 0) > 1.5,
            };
            const p = solvePeek(this.peekWorld, q);
            if (p) queries.set(p, q);
            return p;
          };
          // The spot's own pivot first (P4-075: its far pass at once on the first solve of a hide, else on the next step: a
          // solve's cost split over two frames; the plan is adopted only once both are in, never one for a step and the other
          // the next). Then, when that still frames little of the target, the other pivots (`finish`), with no far pass of
          // their own: the same pipeline on every solve, so the second solve does not swap the first one's plan for a spot it
          // could have had then (the umbrella stand: a 2.5 m plan swapped for a step out pivot's 1.2 m one, Mori lost for 1 s).
          const E = this.peekExit;
          const finish = (base: PeekPlan | null, baseQ?: PeekQuery): void => {
            if (base && baseQ && !queries.has(base)) queries.set(base, baseQ);
            let plan = base;
            let use: { x: number; z: number; roofed: boolean } = B;
            // Nothing of the target from round the spot itself (the umbrella stand hems the arm in along the shutter): also
            // try swinging round a point a step out along the way out (`PEEK.stepOut`), where the arm has the room.
            if ((!plan || plan.seen * plan.fit < 0.5) && !B.roofed && E?.dir && (E.open ?? 0) > PEEK.stepOut + 0.1) {
              const sx = E.dir.x * PEEK.stepOut;
              const sz = E.dir.z * PEEK.stepOut;
              if (!this.probe.sphereTouchesWorld?.({ x: feet.x + sx, y: py, z: feet.z + sz }, PEEK.radius)) {
                const alt = solveAt(sx, sz, false, true);
                if (alt && (!plan || alt.score > plan.score + 0.3)) {
                  plan = alt;
                  use = { x: sx, z: sz, roofed: false };
                }
              }
            }
            // P4-055 attempt 2: still no frame with the target in it (the M18 roof vent: the worker straight along the walkway
            // past the mouth, the good spots behind the vent box from the mouth): also swing round a point to either side of the
            // mouth (square to the way out, `PEEK.sideOut` m), where it is open.
            if ((!plan || plan.seen * plan.fit < 0.5) && !B.roofed && E?.dir) {
              for (const sgn of [1, -1]) {
                const dx = -E.dir.z * sgn;
                const dz = E.dir.x * sgn;
                const open = this.probe.castSphere({ x: feet.x + B.x, y: feet.y + 0.045, z: feet.z + B.z }, { x: dx, y: 0, z: dz }, PEEK.sideOut + 0.15, 0.02);
                if (open !== null) continue;
                const sx = B.x + dx * PEEK.sideOut;
                const sz = B.z + dz * PEEK.sideOut;
                // (The tight radius: in tunnel framing the pivot sits 3.5 cm over the floor.)
                if (this.probe.sphereTouchesWorld?.({ x: feet.x + sx, y: py, z: feet.z + sz }, PEEK.tightRadius)) continue;
                const alt = solveAt(sx, sz, false, true);
                if (alt && (!plan || alt.score > plan.score + 0.3)) {
                  plan = alt;
                  use = { x: sx, z: sz, roofed: false };
                }
              }
            }
            this.peekAdopt(plan, plan ? (queries.get(plan) ?? null) : null, use, feet, py, lookFree, first);
          };
          const plan = solveAt(B.x, B.z, B.roofed, !first);
          const q = plan ? (queries.get(plan) ?? null) : null;
          if (plan && q && !first && peekNeedsFar(q, plan)) this.peekFarDue = { plan, q, finish };
          else {
            this.peekFarDue = null;
            finish(plan);
          }
        } else if (this.peekFarDue) {
          const due = this.peekFarDue;
          this.peekFarDue = null;
          due.finish(solvePeekFar(this.peekWorld, due.q, due.plan), due.q);
        }
        steer = !!this.peekPlan && lookFree;
      } else this.peekPlan = null;
    } else {
      this.peekPlan = null;
      this.peekFarDue = null;
      this.peekQuery = null;
      this.peekTarget = null;
      this.peekExit = null;
      this.peekAge = 0;
      this.peekCutNow = false;
    }
    const plan = this.peekPlan;
    // P4-075 attempt 2: the live view has lost the threat and the camera is still far from the plan's spot (swinging round to
    // a new plan, or the first plan's cut came before the man walked up): cut there now, not seconds of a view that shows
    // nothing (M02: the camera 0.8 m from the cook facing the fridge at 0.5 s; the cook under the Leave prompt mid swing).
    // Cuts are fine while the rat is hidden; at most `PEEK.badCut.max` a hide, `badCut.gap` s apart.
    if (steer && plan && !input.peekHold && !this.peekCutNow && this.peekTarget && this.peekBadView(this.peekTarget) && this.sinceCut > PEEK.badCut.gap && this.peekCuts < PEEK.badCut.max) {
      // (Far: the plan's spot over `badCut.dist` m from the camera; a step in or out or up at the same yaw eases there.)
      const c = this.state.position;
      if (Math.hypot(plan.cam.x - c.x, plan.cam.y - c.y, plan.cam.z - c.z) > PEEK.badCut.dist) {
        this.peekCutNow = true;
        this.peekNote('bad view', plan);
      }
    }
    if (steer && plan && this.peekCutNow) {
      this.peekNote('cut', plan);
      this.peekCutNow = false;
      this.peekCuts++;
      this.sinceCut = 0;
      this.yaw = this.sYaw = plan.yaw;
      this.peekElev = plan.elev;
      this.peekW = 1;
      this.peekS = 1;
      this.peekArm = plan.arm;
      this.peekTransit.on = false;
      this.length = this.desiredS = plan.arm;
      this.lift = 0;
      this.state.through = false;
      this.armHeld = false;
      this.peekPrevOk = false;
      this.peekCut = true;
      this.peekBiasS = plan.bias ?? 0;
      this.peekShiftOk = false;
    }
    if (steer && plan) {
      const diff = wrapAngle(plan.yaw - this.yaw);
      const T = this.peekTransit;
      if (Math.abs(diff) < 0.05) T.on = false;
      if (this.peekW < 1e-3) this.peekElev = this.sPitch;
      // Transit first (height and arm where the camera is), then the turn, then the plan's own height and arm.
      const elevGoal = T.on ? T.elev : plan.elev;
      this.peekArm = T.on ? T.arm : plan.arm;
      this.peekElev = approach(this.peekElev, elevGoal, step, PEEK.tau);
      const ready = !T.on || (Math.abs(this.peekElev - T.elev) < 0.06 && this.length <= T.arm + 0.06);
      if (ready) {
        // Along the way round picked for this plan (the long way when the short one passes through something).
        const togo = this.peekTurn * Math.sign(diff) >= 0 || Math.abs(diff) < 0.05 ? Math.abs(diff) : Math.PI * 2 - Math.abs(diff);
        const d = Math.min(togo, PEEK.rate * step, togo * (1 - Math.exp(-step / PEEK.tau)) + 0.15 * step);
        this.yaw = wrapAngle(this.yaw + (Math.abs(diff) < 0.05 ? Math.sign(diff) : this.peekTurn) * d);
        this.peekHold = 0;
      } else {
        // Waiting for the transit height: at most `PEEK.wait` s, then it turns anyway.
        this.peekHold += step;
        if (this.peekHold > PEEK.wait) T.on = false;
      }
    }
    this.peekW = approach(this.peekW, steer ? 1 : 0, step, steer ? PEEK.viewTau : PEEK.viewTau * 1.4);
    this.peekS = approach(this.peekS, steer ? 1 : 0, step, PEEK.viewTau);
    this.peekBiasS = steer && plan ? approach(this.peekBiasS, plan.bias ?? 0, step, PEEK.viewTau) : this.peekS > 1e-4 ? this.peekBiasS : 0;
    if (this.peekW < 1e-4 && !steer) this.peekW = 0;
    if (this.peekS < 1e-4 && !steer) this.peekS = 0;
    return steer;
  }

  /**
   * P4-055 / P4-075: takes `plan` (solved with `q` round the pivot offset `use`) as the peek's plan and works out the way round
   * to it. The way round (P4-055): for each side, the lowest transit elevation and the longest transit arm
   * (`PEEK.transitElev`, `transitArm`) whose arc (12 samples) and whose rise at the yaw now are clear; the side needing the
   * least wins (the short way on a tie). The camera first goes to the transit height and arm where it is, then turns, then
   * settles to the plan: it never swings through the stand or the bin it is turning round.
   */
  private peekAdopt(plan: PeekPlan | null, q: PeekQuery | null, use: { x: number; z: number; roofed: boolean }, feet: { x: number; y: number; z: number }, py: number, lookFree: boolean, first: boolean): void {
    Object.assign(this.peekMouth, use);
    const M = this.peekMouth;
    this.peekNote(`adopt${first ? ' first' : ''}${this.peekSolvedSub ? ' sub' : ''} lastfit ${this.peekLast ? this.peekLast.fit.toFixed(2) : '-'}`, plan);
    const pivot = { x: feet.x + M.x, y: py, z: feet.z + M.z };
    this.peekPlan = plan;
    this.peekQuery = plan ? q : null;
    // The way round to a new plan (P4-055): for each side, the lowest transit elevation and the longest transit arm
    // (`PEEK.transitElev`, `transitArm`) whose arc (12 samples) and whose rise at the yaw now are clear; the side
    // needing the least wins (the short way on a tie). The camera first goes to the transit height and arm where it
    // is, then turns, then settles to the plan: it never swings through the stand or the bin it is turning round.
    // P4-075: the first plan of a hide is cut to at once (unless the camera is nearly there): the threat is framed
    // from the first second, not after a 2 to 5 s swing round (M09: Mori under the card, then the floor, then Mori).
    const firstPlan = !!plan && this.peekCuts === 0 && !this.peekCut && lookFree && (first || this.peekW < 0.05);
    if (plan && !(Math.abs(wrapAngle(plan.yaw - this.peekTurnTo)) < 1e-3)) {
      this.peekTurnTo = plan.yaw;
      const diff = wrapAngle(plan.yaw - this.yaw);
      const r = M.roofed ? PEEK.tightRadius : PEEK.radius;
      const e0 = Math.min(CAMERA.maxElevation, this.sPitch + this.lift);
      const elevs = [Math.max(plan.elev, e0), ...PEEK.transitElev.filter((e) => e > Math.max(plan.elev, e0) + 0.05)];
      const arms = [Math.min(Math.max(this.length, PEEK.minArm), plan.arm), ...PEEK.transitArm.filter((l) => l < Math.min(this.length, plan.arm) - 0.05)];
      let best: { cost: number; sgn: number; elev: number; arm: number } | null = null;
      for (const sgn of [Math.sign(diff) || 1, -(Math.sign(diff) || 1)]) {
        const span = sgn * Math.sign(diff) >= 0 ? Math.abs(diff) : Math.PI * 2 - Math.abs(diff);
        let found: { elev: number; arm: number; k: number } | null = null;
        for (let i = 0; i < elevs.length && !found; i++) {
          for (const L of arms) {
            const e = elevs[i] as number;
            let ok = this.clearLengthFrom(pivot, this.yaw, e, L, r) >= L - 0.02;
            for (let k = 1; ok && k <= 12; k++) ok = this.clearLengthFrom(pivot, this.yaw + (sgn * span * k) / 12, e, L, r) >= L - 0.02;
            if (ok) {
              found = { elev: e, arm: L, k: i };
              break;
            }
          }
        }
        const cost = found ? found.k + (plan.arm - found.arm) + (span > Math.PI ? 0.5 : 0) : 99;
        if (!best || cost < best.cost) best = { cost, sgn, elev: found?.elev ?? plan.elev, arm: found?.arm ?? plan.arm };
      }
      this.peekTurn = best?.sgn ?? 1;
      this.peekTransit.elev = best?.elev ?? plan.elev;
      this.peekTransit.arm = best?.arm ?? plan.arm;
      this.peekTransit.on = Math.abs(diff) > 0.05;
      // No way round either side at any transit height (the umbrella stand between the shutter and the arcade): a
      // clean cut to the spot, once per hide, rather than a camera dragged through the stand or stuck against it.
      // Also a swing round to the far side of the rat (the man walked across the front of the spot): a cut, not a second
      // of camera dragged through the arcade with him out of frame. At most `maxCuts` a hide, `cutGap` s apart.
      const span = best ? (best.sgn * Math.sign(diff) >= 0 ? Math.abs(diff) : Math.PI * 2 - Math.abs(diff)) : Math.abs(diff);
      const noWay = (best?.cost ?? 99) >= 99 && Math.abs(diff) > PEEK.cutFrom;
      if ((noWay || span > PEEK.swingMax) && this.peekCuts < PEEK.maxCuts && this.sinceCut > PEEK.cutGap && lookFree) this.peekCutNow = true;
      if (firstPlan && (Math.abs(diff) > PEEK.firstCut.yaw || Math.abs(plan.elev - Math.min(CAMERA.maxElevation, this.sPitch + this.lift)) > PEEK.firstCut.elev || Math.abs(plan.arm - this.length) > PEEK.firstCut.arm)) this.peekCutNow = true;
    }
  }

  /**
   * P4-075 attempt 2: the live peek view (last step's frame) has lost a threat: his box out of frame or not whole, under the
   * HUD, or the camera within `PEEK.nearCam` m of him (his box swells past the frame as he walks).
   */
  private peekBadView(target: PeekTarget): boolean {
    const f = this.peekLast;
    if (target.kind !== 'threat' || !f || this.peekS < 0.5) return false;
    const c = this.state.position;
    if (Math.hypot(c.x - target.x, c.z - target.z) < PEEK.nearCam && c.y < target.y + PEEK.personH + 0.3) return true;
    return !f.targetBox || f.fit < PEEK.wholeFit || (f.hud ?? 0) > PEEK.badHud;
  }

  /** P4-075 debug: notes one peek decision with the live camera's orbit (yaw, elevation, arm) and the hide's clock. */
  private peekNote(ev: string, p: PeekPlan | null): void {
    const f = (v: number): string => v.toFixed(2);
    const live = `${f(this.sYaw)}/${f(Math.min(CAMERA.maxElevation, this.sPitch + this.lift))}/${f(this.length)}`;
    this.peekLogRing.push(`${f(this.peekClock)} ${ev} ${p ? `${f(p.yaw)}/${f(p.elev)}/${f(p.arm)} fit ${f(p.fit)} seen ${f(p.seen)} sc ${f(p.score)}` : 'none'} live ${live} w ${f(this.peekW)}`);
    if (this.peekLogRing.length > 24) this.peekLogRing.shift();
  }

  /** P4-075 debug: the hide peek's last decisions (`region('peekLog')`). */
  get peekLog(): readonly string[] {
    return this.peekLogRing;
  }

  /** P4-055: the hide peek has reached its spot (or is off): screenshot timing for the autopilot's hide stills. */
  get peekSettled(): boolean {
    const p = this.peekPlan;
    if (this.peekW < 0.02 || !p) return true;
    return this.peekW > 0.95 && !this.peekTransit.on && this.peekStay === 0 && Math.abs(wrapAngle(p.yaw - this.sYaw)) < 0.05 && Math.abs(this.length - this.peekArm) < 0.1;
  }

  /**
   * P4-055 attempt 3: a peek cut lands on the plan's own spot (its yaw, height and arm), not on the orbit's spot on its way
   * round. Why: at the kitchen trash bin the stuck cut put the camera 8 cm from the rat against the bin (the orbit still
   * pointing into it), where it waited a second for the turn and took the rest of the hide to swing out. Only when the plan's
   * spot is free and its arm clear from the pivot; else the cut stays where the rig put it.
   */
  private cutToPlan(pos: THREE.Vector3): void {
    const P = this.peekPlan;
    if (!P || P.arm < PEEK.minArm) return;
    const e = Math.min(CAMERA.maxElevation, P.elev);
    const r = this.peekMouth.roofed ? PEEK.tightRadius : PEEK.radius;
    if (this.clearLength(P.yaw, e, P.arm, r) < P.arm - 1e-3) return;
    armDirection(P.yaw, e, this.dir);
    const c = this.peekV2.copy(this.pivot).addScaledVector(this.dir, P.arm);
    if (this.probe.sphereTouchesWorld?.(c, PEEK.tightRadius)) return;
    pos.copy(c);
    this.yaw = this.sYaw = P.yaw;
    this.peekTurnTo = P.yaw;
    this.peekElev = e;
    this.peekW = 1;
    this.peekS = 1;
    this.peekArm = P.arm;
    this.peekTransit.on = false;
    this.length = this.desiredS = P.arm;
    this.lift = 0;
    this.state.through = false;
    this.armHeld = false;
    this.peekBiasS = P.bias ?? 0;
  }

  /** P4-055 debug: every spot the peek solver judges right now (`region('peekTrace')`), with the pivot it swings round. */
  peekTrace(feet: { x: number; y: number; z: number }, all = false): { pivot: { x: number; y: number; z: number }; mouth: { x: number; z: number; roofed: boolean }; spots: PeekPlan[] } | null {
    const target = this.peekTarget;
    if (!target) return null;
    const M = this.peekMouth;
    const pivot = { x: feet.x + M.x, y: feet.y + CAMERA.pivotHeight - CAMERA.squeezeDrop * this.tunnelS, z: feet.z + M.z };
    const halfV = (PEEK.fov * Math.PI) / 360;
    const trace: PeekPlan[] = [];
    // The last real solve's query when there is one (the second target, the people, the wall), else a plain one from here.
    if (this.peekQuery) solvePeek(this.peekWorld, { ...this.peekQuery, trace });
    else solvePeek(this.peekWorld, { pivot, rat: { x: feet.x, y: feet.y + 0.05, z: feet.z }, target, yaw: this.yaw, halfH: Math.atan(Math.tan(halfV) * this.aspect), halfV, tight: M.roofed, trace });
    // `all`: the wall face share of every spot's own view too (the solver judges it only on the best few).
    if (all)
      for (const p of trace) {
        if (!p.view || p.wall !== undefined) continue;
        const rat = { x: feet.x, y: feet.y + 0.05, z: feet.z };
        const halfH = Math.atan(Math.tan(halfV) * this.aspect);
        p.wall = wallShare(this.peekWorld, p.cam, p.view.yaw, p.view.pitch, rat, feet.y, halfH, halfV);
        p.face = faceShare(this.peekWorld, p.cam, p.view.yaw, p.view.pitch, rat, feet.y, halfH, halfV);
      }
    return { pivot, mouth: { ...M }, spots: trace.sort((a, b) => b.score - a.score) };
  }

  /** P4-055 (probe): the hide peek: weights, the target framed, the plan, the view's yaw turn off the orbit, cuts this hide. */
  get peekInfo(): { on: boolean; view: number; elev: number; target: PeekTarget | null; plan: Omit<PeekPlan, 'cam'> | null; yawOff: number; cuts: number; frame: { fit: number; ratLoss: number; ratBox: number[]; targetBox: number[] | null; shift: number[] } | null } {
    const p = this.peekPlan;
    const f = this.peekS > 1e-4 ? this.peekLast : null;
    const r = (v: number): number => Number(v.toFixed(4));
    return {
      on: this.peekW > 0.5,
      view: r(this.peekS),
      elev: r(this.peekW),
      target: this.peekTarget,
      plan: p ? { yaw: r(p.yaw), elev: r(p.elev), arm: r(p.arm), score: r(p.score), seen: r(p.seen), rat: p.rat, fit: r(p.fit), bias: r(p.bias ?? 0), face: r(p.face ?? 0), out: !!p.out } : null,
      yawOff: r(this.peekYawOff),
      cuts: this.peekCuts,
      frame: f ? { fit: r(f.fit), ratLoss: r(f.ratLoss), ratBox: [f.ratBox.x0, f.ratBox.y0, f.ratBox.x1, f.ratBox.y1].map(r), targetBox: f.targetBox ? [f.targetBox.x0, f.targetBox.y0, f.targetBox.x1, f.targetBox.y1].map(r) : null, shift: [r(f.shift.x), r(f.shift.y)] } : null,
    };
  }

  /** Like `clearLength` from any origin (P4-055: the peek's way round from the pocket's mouth). */
  private clearLengthFrom(o: { x: number; y: number; z: number }, yaw: number, pitch: number, maxDist: number, radius: number): number {
    armDirection(yaw, pitch, this.dir);
    const d = this.probe.castSphere(o, this.dir, maxDist, radius);
    return d === null ? maxDist : Math.max(0, d);
  }

  /** P6-033: the orbit turning by `d` from where it is passes the camera through this box, on the floor plan (never for a rat inside it). */
  private swingCrosses(b: { x0: number; x1: number; z0: number; z1: number }, feet: { x: number; z: number }, d: number): boolean {
    const inBox = (x: number, z: number): boolean => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1;
    if (inBox(feet.x, feet.z)) return false;
    const r = this.length * Math.cos(this.sPitch);
    for (let k = 1; k <= 8; k++) {
      const y = this.yaw + (d * k) / 8;
      if (inBox(feet.x - Math.sin(y) * r, feet.z - Math.cos(y) * r)) return true;
    }
    return false;
  }

  /**
   * P6-061: the orbit's swing from its yaw to `to` (the way the boss swing takes, the long way round an `avoid` box) runs the
   * camera into something solid at its arm and elevation now (sampled `BOSS_CAM.swingStep` rad apart, from last step's pivot).
   */
  private bossSwingBlocked(to: number, avoid: { x0: number; x1: number; z0: number; z1: number } | undefined, feet: { x: number; z: number }): boolean {
    if (!this.probe.sphereTouchesWorld) return false;
    let d = wrapAngle(to - this.yaw);
    if (avoid && Math.abs(d) > 0.1 && this.swingCrosses(avoid, feet, d)) d -= Math.sign(d) * Math.PI * 2;
    const n = Math.ceil(Math.abs(d) / BOSS_CAM.swingStep);
    if (n === 0) return false;
    const elev = Math.min(CAMERA.maxElevation, Math.max(CAMERA.pitch.min, this.sPitch + this.lift));
    const arm = Math.max(CAMERA.minArm, this.length);
    for (let i = 1; i <= n; i++) if (!this.freeAt(this.yaw + (d * i) / n, elev, arm, CAMERA.probeRadius)) return true;
    return false;
  }

  /** Distance to the nearest hit sweeping the arm at `pitch`, or `maxDist` when clear. */
  private clearLength(yaw: number, pitch: number, maxDist: number, radius: number): number {
    armDirection(yaw, pitch, this.dir);
    const d = this.probe.castSphere(this.pivot, this.dir, maxDist, radius);
    return d === null ? maxDist : Math.max(0, d);
  }

  /** Per render frame. Returns a reused state object (position, orientation, fov, arm length). */
  update(dt: number, input: CameraFrameInput): CameraFrameState {
    const step = Math.min(0.1, Math.max(0, dt));
    if (!this.fresh) {
      this.prev.position.copy(this.state.position);
      this.prev.quaternion.copy(this.state.quaternion);
      this.prev.fov = this.state.fov;
    }
    this.shakeAge += step;
    this.sinceSnap += step;
    const m = input.motion;
    const hide = Math.min(1, Math.max(0, input.hide ?? 0));
    // A low ceiling over a tucked rat (the pocket under a fridge): frame it like a squeeze gap.
    // (Also while standing in it after coming out of hiding: the same arm would collapse against the underside.)
    this.pivot.set(input.feet.x, input.feet.y + 0.03, input.feet.z);
    const tightTarget = this.probe.castSphere(this.pivot, { x: 0, y: 1, z: 0 }, CAMERA.tightHide.ceiling, CAMERA.tight.radius) !== null ? 1 : 0;
    this.tightS = approach(this.tightS, tightTarget, step, CAMERA.tightHide.tau);
    const tight = this.tightS;
    // The tunnel framing also holds while the camera itself is still under the ceiling (the rat just left a pipe or a slot):
    // the camera follows it out of the mouth instead of popping up over the top.
    let camCeil = 0;
    if (this.tunnelS > 0.3 && this.length < CAMERA.distance.walk) {
      camCeil = this.probe.castSphere(this.state.position, { x: 0, y: 1, z: 0 }, CAMERA.tightHide.ceiling, CAMERA.tight.radius) !== null ? 1 : 0;
      // P2-157: also anywhere along the arm the tunnel framing would use (the squeeze arm at the tunnel pitch from the
      // dropped pivot), so a rat standing just out of a slot keeps it: judged only at the camera's last spot, the arm
      // collapsing out of the slot let the framing go, the normal arm then ran into the lintel and collapsed, and the
      // framing came back (a limit cycle: arm 0.05 to 0.36 m and back every 0.4 s at the test_course door).
      if (!camCeil && this.probe.sphereTouchesWorld) {
        armDirection(this.sYaw, CAMERA.tunnel.pitch, this.dir);
        const y0 = input.feet.y + CAMERA.pivotHeight - CAMERA.squeezeDrop;
        const r = CAMERA.tight.radius;
        for (const d of CAMERA.tunnel.holdAlong) {
          const p = { x: input.feet.x + this.dir.x * d, y: y0 + this.dir.y * d, z: input.feet.z + this.dir.z * d };
          if (!this.probe.sphereTouchesWorld(p, r) && this.probe.castSphere(p, { x: 0, y: 1, z: 0 }, CAMERA.tightHide.ceiling, r) !== null) {
            camCeil = 1;
            break;
          }
        }
      }
    }
    this.tunnelS = approach(this.tunnelS, Math.min(1, Math.max(0, input.squeeze ?? 0, tight, camCeil)), step, CAMERA.tunnel.tau);
    const sq = this.tunnelS;
    // Auto follow (P2-059): only while moving freely in the open, never hidden, squeezed, in a tunnel, a dialogue or a cutscene.
    const followOk = !!m && m.free && hide < 0.02 && sq < 0.05 && tight < 0.05 && !this.shot && !this.dialogue && (input.rear ?? 0) < 0.5 && this.foeS < 0.5 && this.bossS < 0.5;
    this.yaw = wrapAngle(this.yaw + this.follow.step(step, { yaw: this.yaw, vx: m?.vx ?? 0, vz: m?.vz ?? 0, allowed: followOk, mode: input.follow ?? 'off' }));
    // P2-076: a region's guide (along a connector's pipe) turns the yaw at a capped rate when nobody looked for a while.
    this.sinceLook += step;
    // P2-076 attempt 3: the tube rail (CAMERA.tube). The yaw looks from the rail point at the rat, plus the look offset.
    const tubeIn = typeof input.tube === 'object' ? input.tube : null;
    this.tubeHeading = tubeIn ? tubeIn.heading : null;
    this.tubeRailIn = tubeIn?.rail ?? null;
    const tube = !!input.tube && sq > 0.5 && !this.shot;
    const rail = tube && tubeIn?.rail ? tubeIn.rail : null;
    this.onRail = !!rail;
    if (rail) {
      const rx = rail[0] - input.feet.x;
      const rz = rail[1] - input.feet.z;
      // The arm direction (pivot to camera) is (-sin yaw, -cos yaw).
      const railYaw = Math.hypot(rx, rz) > 0.05 ? Math.atan2(-rx, -rz) : (tubeIn as { heading: number }).heading;
      this.yaw = railYaw;
    }
    // The view offset springs back (in a tube after `hold` s without look input; out of one at once), so leaving the pipe
    // never jumps the view.
    {
      const T = CAMERA.tube;
      if (!rail || this.sinceLook > T.hold) this.tubeLook *= Math.exp(-step / T.back);
      this.tubeLookS += (this.tubeLook - this.tubeLookS) * (1 - Math.exp(-step / T.view));
      if (Math.abs(this.tubeLook) < 1e-5 && Math.abs(this.tubeLookS) < 1e-5) this.tubeLook = this.tubeLookS = 0;
    }
    // P5-029: in a boss fight the boss framing owns the orbit (the valve camera's guide is for the arena without the fight).
    const bossOn = !!input.boss && !bossCamDebug.off && !!m && hide < 0.02 && (input.squeeze ?? 0) < 0.05 && !this.shot && (input.rear ?? 0) < 0.5;
    const guided = !tube && input.guide !== undefined && input.guide !== null && this.sinceLook > CAMERA.guide.afterLook && !this.shot && !bossOn;
    this.guideHeld = guided && input.guideHold === true;
    if (guided) {
      const diff = wrapAngle((input.guide as number) - this.yaw);
      this.yaw = wrapAngle(this.yaw + Math.sign(diff) * Math.min(Math.abs(diff), (input.guideFrame?.rate ?? CAMERA.guide.rate) * step));
    }
    // P5-083: the guide's frame (a longer arm, a lower orbit) eases in while it guides and out after (look input releases it).
    const gFrame = guided && input.guideFrame ? input.guideFrame : null;
    if (gFrame) {
      this.guideArm = gFrame.arm;
      this.guidePitch = gFrame.pitch;
      this.guideClose = gFrame.close ?? 0;
    }
    this.guideS = this.fresh ? (gFrame ? 1 : 0) : approach(this.guideS, gFrame ? 1 : 0, step, CAMERA.guide.tau);
    if (!gFrame && this.guideS < 1e-4) this.guideS = 0;
    // P4-055: hidden, the orbit turns to the peek spot (hidePeek.ts) that shows the rat and the threat or the way out.
    const peeking = this.peekStep(step, input, hide, this.tunnelS);
    // Ledge overlook (CAMERA.overlook, last step's state): the camera cannot go round behind the rat into the wall; the yaw
    // (look input included) stops at the side, `out` rad toward the front where that arm is clear, else straight at the side.
    // P2-168: eased at `yawRate` as the limit moves with a turning rat; look input into the wall is undone at once.
    // P7-231: never while the player owns the yaw (look input since the stick was last pushed): look always wins.
    if (this.overOn && input.facing !== undefined && !this.shot && (wallCamDebug.old || !this.owned)) {
      const O = CAMERA.overlook;
      const diff = wrapAngle(this.overlookYaw(this.yaw, input.feet, input.facing) - this.yaw);
      const d = Math.min(Math.abs(diff), Math.max(this.lookYaw, Math.min(O.yawRate * step, Math.abs(diff) * (1 - Math.exp(-step / O.yawTau)))) + (step > 0 ? 0 : Math.abs(diff)));
      this.yaw = wrapAngle(this.yaw + Math.sign(diff) * d);
    }
    this.lookYaw = 0;
    {
      const was = this.sYaw;
      this.sYaw += wrapAngle(this.yaw - this.sYaw) * (1 - Math.exp(-step / CAMERA.tau.orbit));
      // P6-061: in a boss fight the orbit's swing stops short of a solid (the camera at its arm would be inside the tank): the
      // arm would cut in at once there. The plan's swing cost (`bossSwingBlocked`) then picks a way the camera can go.
      if (BOSS_CAM.holdThrough && this.bossS > 0.5 && !this.fresh && !bossCamDebug.raw && this.sinceLook > BOSS_CAM.afterLook && this.probe.sphereTouchesWorld) {
        const elev = Math.min(CAMERA.maxElevation, Math.max(CAMERA.pitch.min, this.sPitch + this.lift));
        if (!this.freeAt(this.sYaw, elev, this.length, CAMERA.probeRadius) && this.freeAt(was, elev, this.length, CAMERA.probeRadius)) {
          this.sYaw = was;
          this.yaw = was;
          this.bossSwingHeld++;
        }
      }
    }
    if (input.avoid && hide > 0.3 && tight < 0.5 && !peeking) {
      // Arm direction (pivot to camera) is (-sin yaw, -cos yaw): keep it within a limited angle of "away from the human".
      const ax = input.feet.x - input.avoid.x;
      const az = input.feet.z - input.avoid.z;
      if (Math.hypot(ax, az) > 0.02) {
        const away = Math.atan2(-ax, -az);
        const diff = wrapAngle(this.yaw - away);
        const lim = HIDE.cameraAvoidAngle;
        if (Math.abs(diff) > lim) this.yaw = wrapAngle(away + Math.sign(diff) * lim);
      }
    }
    this.rearS = approach(this.rearS, Math.min(1, Math.max(0, input.rear ?? 0)) * (1 - sq), step, CAMERA.rear.tau);
    const rear = this.rearS;
    // P3-034: on a line over a drop the orbit pitch lifts (CAMERA.line), unless the player looked lately.
    const Ln = CAMERA.line;
    const overDrop = !!input.line && this.sinceLook > Ln.afterLook && !this.shot && this.probe.castSphere(this.pivot, { x: 0, y: -1, z: 0 }, Ln.minDrop, CAMERA.probeRadius) === null;
    this.lineS = approach(this.lineS, overDrop ? 1 : 0, step, Ln.tau);
    const linePitch = this.pitch + Math.max(0, Ln.pitch - this.pitch) * this.lineS;
    // P7-364: a swing (CAMERA.swingCam): the yaw onto a steered plane's axis, the arm past the arc's reach back.
    const Sw = CAMERA.swingCam;
    const swIn = input.swing && !this.shot && !bossOn && hide < 0.02 && sq < 0.05 ? input.swing : null;
    if (swIn?.steers && this.sinceLook > Sw.afterLook) {
      let goal = swIn.yaw;
      if (Math.abs(wrapAngle(goal - this.yaw)) > Math.PI / 2) goal = wrapAngle(goal + Math.PI);
      const d = wrapAngle(goal - this.yaw);
      this.yaw = wrapAngle(this.yaw + Math.sign(d) * Math.min(Math.abs(d), Sw.rate * step));
    }
    const swingArmGoal = swIn ? (swIn.reach + Sw.margin) / Math.cos(Sw.pitch) : 0;
    this.swingArm = this.fresh ? swingArmGoal : approach(this.swingArm, swingArmGoal, step, Sw.tau);
    if (!swIn && this.swingArm < 1e-3) this.swingArm = 0;
    // P4-029: a follower in view (CAMERA.follower): its weight and the pivot's shift toward it, eased (at once on a fresh frame).
    const F = CAMERA.follower;
    const fIn = input.follower && m && m.free && hide < 0.02 && sq < 0.05 && !this.shot && rear < 0.5 ? input.follower : null;
    // P4-067: the rival Haru fights (CAMERA.foe), framed the same way when there is no follower.
    const Fo = CAMERA.foe;
    // P5-029: a boss fight (bossCam.ts): Haru, Gonzo, the grunts near Haru and the valve he turns share the frame. It takes
    // the fight framing's place (an orbit plan a few times a second, the pivot leaning toward the danger, a view turn).
    // Under a low ceiling (the side of a ramp) it holds on; in a squeeze gap or a hide spot their own framings win.
    const bossIn = bossOn && input.boss && rear < 0.5 ? input.boss : null;
    if (bossIn) {
      this.bossHudExtra = bossIn.hud ?? [];
      this.bossSubs = [{ id: 'haru', x: input.feet.x, y: input.feet.y + BOSS_CAM.haruY, z: input.feet.z, r: BOSS_CAM.haruR, w: 1, must: true, hud: true }, ...bossIn.subjects];
      // Each subject's velocity (eased, from its last step's place): the plan also frames where the movers will be.
      const seen = new Map<string, { x: number; z: number; vx: number; vz: number }>();
      for (const b of this.bossSubs) {
        const o = this.bossVel.get(b.id);
        const k = 1 - Math.exp(-step / 0.15);
        const vx = o && step > 0 ? o.vx + ((b.x - o.x) / step - o.vx) * k : 0;
        const vz = o && step > 0 ? o.vz + ((b.z - o.z) / step - o.vz) * k : 0;
        seen.set(b.id, { x: b.x, z: b.z, vx: Math.abs(vx) < 20 ? vx : 0, vz: Math.abs(vz) < 20 ? vz : 0 });
      }
      this.bossVel = seen;
      this.bossAge += step;
      // A new subject (a grunt coming in) is planned for at once, not at the next solve.
      const ids = this.bossSubs.map((b) => b.id).join(',');
      // P6-033: after a cut the plan holds until the frame lets go: re-planning a 5 m arm swung the view faster than the camera's rate cap can follow.
      const heldCut = bossIn.cut === true && this.bossCutOn && !!this.bossPlan;
      if (!heldCut && (!this.bossPlan || this.bossAge >= BOSS_CAM.every - 1e-9 || ids !== this.bossIds)) {
        this.bossIds = ids;
        this.bossAge = 0;
        const sh = bossShift(input.feet, bossIn.danger);
        const mid = groupLean(input.feet, this.bossSubs);
        // Behind Haru toward the danger (and a little to each side of it: the two side by side) are always tried.
        const toward = bossIn.danger ? yawToward(input.feet, bossIn.danger) : null;
        const extraYaws = toward === null ? [] : [toward, toward + 0.45, toward - 0.45];
        // Judged from where the pivot really was last step (its height on a ramp or a rim), less its lean.
        const base = this.prevPivotOk ? { x: input.feet.x, y: this.prevPivot.y - CAMERA.pivotHeight, z: input.feet.z } : input.feet;
        this.bossPlan = solveBossOrbit({
          hud: this.bossHudNow(),
          feet: base,
          pivotH: CAMERA.pivotHeight,
          leans: [
            { x: sh.x, z: sh.z, cost: 0 },
            { x: mid.x, z: mid.z, cost: BOSS_CAM.groupCost },
          ],
          subjects: [
            ...this.bossSubs,
            ...this.bossSubs.flatMap((b) => {
              const v = this.bossVel.get(b.id);
              if (!v || Math.hypot(v.vx, v.vz) < 0.5) return [];
              const t = BOSS_CAM.ahead;
              return [{ ...b, id: `${b.id}+`, x: b.x + v.vx * t, z: b.z + v.vz * t, w: b.w * 0.5, must: false, hud: false }];
            }),
          ],
          yaw: this.yaw,
          plan: this.bossPlan,
          fov: this.fov,
          aspect: this.aspect,
          lookUp: CAMERA.lookUp,
          // The rig's sphere, along the yaw and a little to each side of it: a plan holds while the orbit swings to it past
          // a pillar (a wider sphere started inside the ramp beside Haru and read every arm as 0).
          clear: (pv, y, e, max) => Math.min(...[0, -BOSS_CAM.clearSide, BOSS_CAM.clearSide].map((d) => this.clearLengthFrom(pv, y + d, e, max, CAMERA.probeRadius))),
          swim: bossIn.swim ?? null,
          extraYaws,
          farArms: bossIn.farArms,
          avoid: bossIn.avoid,
          swingBlocked: bossCamDebug.raw ? undefined : (y) => this.bossSwingBlocked(y, bossIn.avoid, input.feet),
        });
      }
      // P6-033: a cut on purpose (the letter's creak): the plan at once, like a pole's cut (`fresh`). The check's no snap record starts again here.
      if (bossIn.cut === true && !this.bossCutOn && this.bossPlan) {
        this.yaw = this.sYaw = this.bossPlan.yaw;
        this.sPitch = this.bossPlan.elev;
        this.desiredS = this.length = this.bossPlan.arm;
        this.bossDy = this.bossDp = 0;
        this.fresh = true;
        this.bossCuts++;
      }
      this.bossCutOn = bossIn.cut === true;
    } else this.bossSubs = [];
    this.bossS = this.fresh ? (bossIn ? 1 : 0) : approach(this.bossS, bossIn ? 1 : 0, step, BOSS_CAM.tau);
    if (!bossIn && this.bossS < 1e-4) {
      this.bossS = 0;
      this.bossPlan = null;
      this.bossLast = null;
    }
    const foeIn = !fIn && !bossIn && input.foe && m && m.free && hide < 0.02 && sq < 0.05 && tight < 0.05 && !this.shot && rear < 0.5 && Math.hypot(input.foe.x - input.feet.x, input.foe.z - input.feet.z) <= Fo.near ? input.foe : null;
    {
      let tx = 0;
      let tz = 0;
      if (fIn) {
        const dx = fIn.x - input.feet.x;
        const dz = fIn.z - input.feet.z;
        const d = Math.hypot(dx, dz);
        const k = d > 1e-3 ? Math.min(F.maxBack, d * F.back) / d : 0;
        tx = dx * k;
        tz = dz * k;
      } else if (foeIn) {
        const dx = foeIn.x - input.feet.x;
        const dz = foeIn.z - input.feet.z;
        const d = Math.hypot(dx, dz);
        const k = d > 1e-3 ? Math.min(Fo.maxShift, d * Fo.shift) / d : 0;
        tx = dx * k;
        tz = dz * k;
      } else if (bossIn) {
        // The plan's lean (toward the danger, or a spread group's middle). A region guide (the valve camera, P5-027) owns
        // the orbit while it guides: no lean then.
        const sh = this.bossPlan ? { x: this.bossPlan.sx, z: this.bossPlan.sz } : bossShift(input.feet, bossIn.danger);
        tx = sh.x * (1 - this.guideS);
        tz = sh.z * (1 - this.guideS);
      }
      const a = this.fresh ? 1 : 1 - Math.exp(-step / (foeIn && !fIn ? Fo.tau : bossIn && !fIn ? BOSS_CAM.tau : F.tau));
      this.followerS += ((fIn ? 1 : 0) - this.followerS) * a;
      this.foeS += ((foeIn ? 1 : 0) - this.foeS) * a;
      this.followerD.x += (tx - this.followerD.x) * a;
      this.followerD.z += (tz - this.followerD.z) * a;
      if (!fIn && this.followerS < 1e-4) this.followerS = 0;
      if (!foeIn && this.foeS < 1e-4) this.foeS = 0;
      if (!fIn && !foeIn && !bossIn && this.followerS === 0 && this.foeS === 0 && this.bossS === 0) this.followerD.x = this.followerD.z = 0;
    }
    // P7-203: aiming at a hook overhead (CAMERA.hookAim) the arm grows and the orbit pitch comes down (look input wins).
    {
      const A = CAMERA.hookAim;
      const on = !!input.aim && !this.shot && !bossIn && hide < 0.02 && sq < 0.05 && input.aim.y - input.feet.y >= A.rise;
      this.aimW = this.fresh ? (on ? 1 : 0) : approach(this.aimW, on ? 1 : 0, step, A.tau);
      const lookOn = on && this.sinceLook > A.afterLook;
      this.aimLookW = this.fresh ? (lookOn ? 1 : 0) : approach(this.aimLookW, lookOn ? 1 : 0, step, A.tau);
      if (!on && this.aimW < 1e-3) this.aimW = 0;
      if (!lookOn && this.aimLookW < 1e-3) this.aimLookW = 0;
    }
    const orbitPitchF1 = linePitch + Math.max(0, F.pitch - linePitch) * this.followerS + Math.max(0, Fo.pitch - linePitch) * this.foeS;
    const orbitPitchF = orbitPitchF1 + (Math.min(orbitPitchF1, CAMERA.hookAim.pitch) - orbitPitchF1) * this.aimLookW;
    // P5-029: the boss plan's elevation (it wins over the player's look pitch, as the fight framing's does).
    // A region guide (the valve camera, P5-027) owns the orbit while it guides: the boss framing keeps only its view turn.
    const bossOrbitK = this.bossS * (1 - this.guideS);
    const orbitPitchB = this.bossPlan ? orbitPitchF + (this.bossPlan.elev - orbitPitchF) * bossOrbitK : orbitPitchF;
    const orbitPitch0 = orbitPitchB + (this.guidePitch - orbitPitchB) * this.guideS;
    const pitchGoal = orbitPitch0 * (1 - sq) + CAMERA.tunnel.pitch * sq + CAMERA.rear.pitch * rear;
    // P4-055: the hide peek's elevation wins over the tunnel framing's too (its plan was judged in the pocket).
    {
      const was = this.sPitch;
      this.sPitch = this.peekCut ? this.peekElev : approach(this.sPitch, pitchGoal + (this.peekElev - pitchGoal) * this.peekW, step, CAMERA.tau.orbit);
      // P5-098 attempt 2: in a boss fight the elevation swings to a new plan's at a capped rate (as the orbit yaw does).
      if (this.bossS > 0.02 && !this.fresh && !this.peekCut && !bossCamDebug.raw) {
        const cap = BOSS_CAM.elevRate * step;
        this.sPitch = was + Math.max(-cap, Math.min(cap, this.sPitch - was));
        // P6-061: and stops short of a solid as the swing does (rising under the gallery's deck the arm cut 1.49 to 1.0 m in a step).
        if (BOSS_CAM.holdThrough && this.sinceLook > BOSS_CAM.afterLook && this.probe.sphereTouchesWorld) {
          const e = (p: number): number => Math.min(CAMERA.maxElevation, Math.max(CAMERA.pitch.min, p + this.lift));
          if (!this.freeAt(this.sYaw, e(this.sPitch), this.length, CAMERA.probeRadius) && this.freeAt(this.sYaw, e(was), this.length, CAMERA.probeRadius)) {
            this.sPitch = was;
            this.bossSwingHeld++;
          }
        }
      }
    }

    let off = this.shot?.pivotOffset;
    if (this.shot?.easeOffset || (this.offEaseOn && !this.shot)) {
      const tgt = this.shot?.easeOffset && this.shot.pivotOffset ? this.shot.pivotOffset : ([0, 0, 0] as const);
      const k = 1 - Math.exp(-step / CAMERA.tau.shotOffset);
      this.offS.set(this.offS.x + (tgt[0] - this.offS.x) * k, this.offS.y + (tgt[1] - this.offS.y) * k, this.offS.z + (tgt[2] - this.offS.z) * k);
      this.offEaseOn = this.shot?.easeOffset === true || this.offS.lengthSq() > 1e-6;
      if (!this.offEaseOn) this.offS.set(0, 0, 0);
      off = [this.offS.x, this.offS.y, this.offS.z];
    }
    // Behind the shoulder in tunnels: the pivot moves to the view's right (-cos yaw, sin yaw), so the rat sits a little left.
    // On a tube rail none: the camera stays on the pipe's centre line (P2-076 attempt 3).
    const sh = this.shot || rail ? 0 : CAMERA.tunnel.shoulder * sq;
    // Vertical deadzone: the pivot sits on the last support height, not on the jumping rat.
    const yOff = CAMERA.pivotHeight - CAMERA.squeezeDrop * sq + CAMERA.rear.rise * rear;
    const ratY = input.feet.y + yOff;
    let baseY = m ? this.deadzone.step(step, input.feet.y, m.vy, m.supported) : input.feet.y;
    if (m && !m.supported) baseY = this.riseOver(step, input.feet, m, baseY, yOff);
    // The low pivot must be in free space: the rat over a box it jumped onto has the box under it. Then the pivot takes
    // the lowest free point on the way up to the rat's own pivot (only when the rise above did not get there in time).
    let py = baseY + yOff;
    if (py < ratY - 1e-3 && this.probe.sphereTouchesWorld) {
      this.pivot.set(input.feet.x, py, input.feet.z);
      if (this.probe.sphereTouchesWorld(this.pivot, CAMERA.pivotFree)) {
        let lo = py;
        let hi = ratY;
        for (let k = 0; k < 10; k++) {
          const mid = (lo + hi) / 2;
          this.pivot.y = mid;
          if (this.probe.sphereTouchesWorld(this.pivot, CAMERA.pivotFree)) lo = mid;
          else hi = mid;
        }
        py = hi;
      }
    }
    // Channel (CAMERA.channel): in a shallow trench the pivot rises to the rim, so the camera stays on the bank above it.
    {
      const C = CAMERA.channel;
      const want = m && !this.shot && hide < 0.02 && sq < 0.05 && (input.rear ?? 0) < 0.5 ? this.channelAt(input.feet.x, input.feet.z, input.feet.y) : 0;
      this.chanS = want >= this.chanS || this.fresh ? want : approach(this.chanS, want, step, C.tau);
      py += this.chanS;
    }
    // Low rim behind (CAMERA.rim): the pivot rises over a low face right behind the rat when the arm has no room below it.
    {
      const R = CAMERA.rim;
      let want = 0;
      const intoWater = !!m && !m.supported && input.water !== undefined && input.feet.y - input.water < R.water;
      // About to land (falling, ground within `land` m under the feet, a 3 cm probe: the rat lands on the raft's very edge,
      // past its collider by up to the ride margin): the step before the touch down at a raft's edge.
      // The face is measured from the ground it lands on (a drop off a 20 cm step keeps its drop framing: move_feel s_drop_020).
      const landHit = !!m && !m.supported && m.vy < 0 ? this.probe.castSphere({ x: input.feet.x, y: input.feet.y + 0.04, z: input.feet.z }, { x: 0, y: -1, z: 0 }, R.land + 0.04, 0.03) : null;
      const landing = landHit !== null;
      const baseFeet = landHit !== null && !intoWater ? Math.min(input.feet.y, input.feet.y + 0.01 - landHit) : input.feet.y;
      if (!rimDebug.off && m && ((m.free && (m.supported || intoWater || landing)) || input.swim === true) && !this.shot && hide < 0.02 && sq < 0.05 && rear < 0.5 && !tube) {
        const top = this.rimBehind(input.feet.x, input.feet.z, baseFeet, input.swim === true || intoWater ? R.max : R.dryMax);
        const need = top === null ? 0 : baseFeet + top + R.over - py;
        if (need > 1e-3 && this.clearLengthFrom({ x: input.feet.x, y: py, z: input.feet.z }, this.sYaw, this.sPitch, R.block, CAMERA.probeRadius) < R.block - 1e-3) want = need;
      }
      this.rimS = want >= this.rimS || this.fresh ? want : approach(this.rimS, want, step, R.tau);
      py += this.rimS;
    }
    py = this.deckStep(input, py, hide, sq);
    // Lookahead along the velocity, cut short by a wall in front (the pivot never goes into geometry).
    // P5-029: none in a boss fight (the boss plan's pivot is the feet plus its lean, so its frames hold as Haru runs).
    this.ahead.step(step, m?.vx ?? 0, m?.vz ?? 0, !!m && m.free && hide < 0.02 && sq < 0.05 && !this.shot && rear < 0.5 && this.bossS < 0.5);
    this.lead.x = this.ahead.x;
    this.lead.z = this.ahead.z;
    // Falling in a ledge drop the pivot leads further along the fall (CAMERA.drop.lead), away from the face it dropped from,
    // so the camera behind it has room for a longer arm; eased out after the touch down (P2-132).
    this.dropLeadS = approach(this.dropLeadS, this.dropOn && !!m && !m.supported ? 1 : 0, step, CAMERA.drop.tauLead);
    {
      const sp = m ? Math.hypot(m.vx, m.vz) : 0;
      if (m && !m.supported && sp > 0.05) {
        this.dropLeadDir.x = m.vx / sp;
        this.dropLeadDir.z = m.vz / sp;
      }
      if (this.dropLeadS > 1e-3) {
        this.lead.x += this.dropLeadDir.x * CAMERA.drop.lead * this.dropLeadS;
        this.lead.z += this.dropLeadDir.z * CAMERA.drop.lead * this.dropLeadS;
      }
    }
    const leadLen = Math.hypot(this.lead.x, this.lead.z);
    if (leadLen > 1e-3) {
      this.pivot.set(input.feet.x, py, input.feet.z);
      const hit = this.probe.castSphere(this.pivot, { x: this.lead.x / leadLen, y: 0, z: this.lead.z / leadLen }, leadLen, CAMERA.probeRadius);
      if (hit !== null) {
        const k = Math.max(0, hit - 0.005) / leadLen;
        this.lead.x *= k;
        this.lead.z *= k;
      }
    }
    // Camera weight lag (CAMERA.lag): the pivot trails its goal (feet plus lookahead) on the rat's speed and direction
    // changes (the feet are lagged, the lookahead keeps its own ease, so its shrinking at a stop never reads as a reversal).
    // The lagged point is kept on the free side of anything between it and the goal (it never cuts a corner into a wall).
    const gx = input.feet.x + this.lead.x;
    const gz = input.feet.z + this.lead.z;
    this.lagStep(step, input.feet.x, input.feet.z, !!m && m.free && hide < 0.02 && sq < 0.05 && !this.shot && rear < 0.5 && this.dropS < 0.5 && this.bossS < 0.5);
    const lagLen = Math.hypot(this.lagD.x, this.lagD.z);
    if (lagLen > 1e-4) {
      this.pivot.set(gx, py, gz);
      const hit = this.probe.castSphere(this.pivot, { x: -this.lagD.x / lagLen, y: 0, z: -this.lagD.z / lagLen }, lagLen, CAMERA.pivotFree);
      if (hit !== null) {
        const k = Math.max(0, hit - 0.005) / lagLen;
        this.lagD.x *= k;
        this.lagD.z *= k;
      }
    }
    let lx = gx - this.lagD.x;
    let lz = gz - this.lagD.z;
    // P4-029: toward the follower (CAMERA.follower), cut short by anything on the way (the pivot stays in free space).
    {
      const fx = this.followerD.x;
      const fz = this.followerD.z;
      const fl = Math.hypot(fx, fz);
      if (fl > 1e-4) {
        this.pivot.set(lx, py, lz);
        const hit = this.probe.castSphere(this.pivot, { x: fx / fl, y: 0, z: fz / fl }, fl, CAMERA.pivotFree);
        let k = hit === null ? 1 : Math.max(0, hit - 0.005) / fl;
        // P5-098: in a boss fight a cut lean eases back out (Haru past the ramp that cut it popped the pivot 0.55 m in one
        // step), and eases in too while the eased pivot is still in free space (Haru lunging at a stunned Gonzo cut it by
        // his body: a 0.2 m pop); it comes in at once only when the eased pivot would touch the world.
        if (this.bossS > 0.02 && !this.fresh) {
          if (k > this.leanCutK) k = approach(this.leanCutK, k, step, BOSS_CAM.leanOut);
          else if (k < this.leanCutK && this.probe.sphereTouchesWorld) {
            const kIn = approach(this.leanCutK, k, step, BOSS_CAM.leanIn);
            this.pivot.set(lx + fx * kIn, py, lz + fz * kIn);
            if (!this.probe.sphereTouchesWorld(this.pivot, CAMERA.pivotFree)) k = kIn;
            // P6-061: and eases in through a thing that cut it too (the tank's leg between Haru and Shiro: a 0.25 m pop; the
            // falling letter): the arm holds past whatever then sits on its line (`holdThrough`), so a pivot in it no longer collapses the arm.
            else if (BOSS_CAM.holdThrough && !bossCamDebug.raw) k = kIn;
          }
        }
        this.leanCutK = k;
        lx += fx * k;
        lz += fz * k;
      }
    }
    // Apex headroom: in the air above the base the pivot slides back level along the arm (cut short by anything behind).
    let back = 0;
    let apexH = 0;
    if (m && !m.supported && m.free && !this.shot && hide < 0.02 && sq < 0.05) {
      apexH = Math.max(0, input.feet.y - baseY);
      back = Math.min(CAMERA.apexBack.max, apexH * CAMERA.apexBack.perM, Math.max(0, CAMERA.apexBack.maxReach - this.length));
    }
    // Rising it follows the height; going out (the touch down) it eases back in, so a landing never jolts the camera.
    if (back >= this.apexS || this.shot || hide >= 0.02 || sq >= 0.05) this.apexS = back;
    else this.apexS = approach(this.apexS, back, step, CAMERA.apexBack.tauOut);
    back = this.apexS;
    if (apexH * CAMERA.apexBack.fovPerM >= this.apexFovS || this.shot || hide >= 0.02 || sq >= 0.05) this.apexFovS = apexH * CAMERA.apexBack.fovPerM;
    else this.apexFovS = approach(this.apexFovS, apexH * CAMERA.apexBack.fovPerM, step, CAMERA.apexBack.tauOut);
    if (back > 1e-4) {
      const bx = -Math.sin(this.sYaw);
      const bz = -Math.cos(this.sYaw);
      this.pivot.set(lx, py, lz);
      const hit = this.probe.castSphere(this.pivot, { x: bx, y: 0, z: bz }, back, CAMERA.probeRadius);
      if (hit !== null) back = Math.max(0, hit - 0.005);
    }
    // P4-055: in a hide peek the arm swings round the pocket's mouth (`peekMouth`), eased in with the peek.
    const mx = this.peekMouth.x * this.peekW;
    const mz = this.peekMouth.z * this.peekW;
    this.pivot.set(
      lx + mx + (off?.[0] ?? 0) - Math.cos(this.sYaw) * sh - Math.sin(this.sYaw) * back,
      py + (off?.[1] ?? 0),
      lz + mz + (off?.[2] ?? 0) + Math.sin(this.sYaw) * sh - Math.cos(this.sYaw) * back,
    );
    this.state.goal.set(this.pivot.x + this.lagD.x, this.pivot.y, this.pivot.z + this.lagD.z);
    // P2-076 attempt 2: in a tube the yaw is held where the arm fits along the pipe (CAMERA.tube); no lift, no swing.
    // Attempt 3: on the rail the yaw is the rail's own (from the pipe's centre line at the rat): never swung off it.
    if (tube && !rail) {
      this.yaw = this.tubeFit(this.yaw);
      this.sYaw = this.tubeFit(this.sYaw);
    }

    // P4-029: stopped with the follower on the camera's line to the rat: swing round to its side (CAMERA.follower).
    if (fIn && this.followerS > 0.5 && this.sinceLook > F.afterLook && this.stickMag < CAMERA.overlook.stickIdle && (!m || Math.hypot(m.vx, m.vz) < F.still)) {
      const fx = fIn.x - input.feet.x;
      const fz = fIn.z - input.feet.z;
      if (Math.hypot(fx, fz) > 0.05) {
        // The yaw whose arm (pivot to camera: -sin yaw, -cos yaw) points at the follower.
        const toward = Math.atan2(-fx, -fz);
        const diff = wrapAngle(this.yaw - toward);
        if (Math.abs(diff) < F.side - 1e-3) {
          const a = wrapAngle(toward + F.side);
          const b = wrapAngle(toward - F.side);
          const e = Math.min(CAMERA.maxElevation, this.sPitch + this.lift);
          const la = this.clearLength(a, e, F.arm, CAMERA.probeRadius);
          const lb = this.clearLength(b, e, F.arm, CAMERA.probeRadius);
          const goal = Math.abs(la - lb) > 0.05 ? (la > lb ? a : b) : diff >= 0 ? a : b;
          const d = wrapAngle(goal - this.yaw);
          this.yaw = wrapAngle(this.yaw + Math.sign(d) * Math.min(Math.abs(d), F.swingRate * step));
        }
      }
    }
    // P4-067: a rival out of the view's middle (no look input lately): the yaw swings until it is within `cone` of it, so the
    // camera looks at the fight over Haru's shoulder.
    if (foeIn && this.foeS > 0.3 && this.sinceLook > Fo.afterLook) {
      const toward = Math.atan2(foeIn.x - input.feet.x, foeIn.z - input.feet.z);
      const diff = wrapAngle(toward - this.yaw);
      if (Math.abs(diff) > Fo.cone) {
        const want = wrapAngle(toward - Math.sign(diff) * Fo.cone);
        const d = wrapAngle(want - this.yaw);
        this.yaw = wrapAngle(this.yaw + Math.sign(d) * Math.min(Math.abs(d), Fo.swingRate * step * Math.min(1, this.foeS * 1.5)));
      }
    }
    // P7-294: a watcher's scan began off screen: a short nudge that brings him into the view's edge (never against look input).
    this.attendTurn = 0;
    const At = CAMERA.attend;
    if (input.attend && !foeIn && !bossIn && !guided && !tube && !this.shot && hide < 0.02 && sq < 0.05 && !this.lookOwn && this.sinceLook > At.afterLook && Math.hypot(input.attend.x - input.feet.x, input.attend.z - input.feet.z) > 0.2) {
      const toward = Math.atan2(input.attend.x - input.feet.x, input.attend.z - input.feet.z);
      const diff = wrapAngle(toward - this.yaw);
      if (Math.abs(diff) > At.off || (this.attending && Math.abs(diff) > At.cone)) {
        const want = wrapAngle(toward - Math.sign(diff) * At.cone);
        const d = wrapAngle(want - this.yaw);
        const turn = Math.sign(d) * Math.min(Math.abs(d), At.rate * step);
        this.yaw = wrapAngle(this.yaw + turn);
        this.attendTurn = turn;
        this.attending = true;
      } else this.attending = false;
    } else this.attending = false;
    // P5-029: the orbit swings to the boss plan's yaw (no look input lately), capped and eased near it: never a cut.
    if (bossIn && this.bossPlan && this.bossS > 0.02 && !guided && this.sinceLook > BOSS_CAM.afterLook) {
      let d = wrapAngle(this.bossPlan.yaw - this.yaw);
      // P6-033: the short way round would take the camera through the frame's `avoid` box (behind the sign): the long way round.
      if (bossIn.avoid && Math.abs(d) > 0.1 && this.swingCrosses(bossIn.avoid, input.feet, d)) d -= Math.sign(d) * Math.PI * 2;
      const rate = Math.min(BOSS_CAM.swingRate, Math.abs(d) / BOSS_CAM.yawTau) * Math.min(1, this.bossS * 1.5);
      this.yaw = wrapAngle(this.yaw + Math.sign(d) * Math.min(Math.abs(d), rate * step));
    }
    if (tight > 0.5 && hide > 0.3 && !this.shot && !peeking) {
      // Pointing into a wall of the pocket: swing to the nearest direction with room (the player's look keeps steering from there).
      const th = CAMERA.tightHide;
      if (this.clearLength(this.yaw, 0, th.goodArm, CAMERA.tight.radius) < th.minArm) {
        let bestYaw = this.yaw;
        let bestLen = -1;
        for (let k = 1; k <= 8 && bestLen < th.goodArm; k++) {
          for (const sgn of [1, -1]) {
            const y = wrapAngle(this.yaw + (sgn * k * Math.PI) / 8);
            const len = this.clearLength(y, 0, th.goodArm, CAMERA.tight.radius);
            if (len > bestLen + 1e-4) {
              bestLen = len;
              bestYaw = y;
            }
            if (bestLen >= th.goodArm) break;
          }
        }
        this.yaw = bestYaw;
      }
    }
    // P6-017 (CAMERA.poleSwing): going down a pole with no room behind the rat (M43's hose, a rack's end 3 cm at his back): the arm collapsed
    // onto him and the hose filled the frame. The yaw eases round to the nearest side with room; the stick stays latched at the grab.
    if (input.poleDown && !this.shot && !peeking) {
      const pc = CAMERA.poleSwing;
      const elevNow = Math.min(CAMERA.maxElevation, Math.max(0, this.sPitch + this.lift));
      // P6-054: never judged below where the pivot will stop: under the floor every arm reads 0 (a swing, now a cut, at the pole's foot).
      const below = this.probe.castSphere(this.pivot, { x: 0, y: -1, z: 0 }, pc.ahead + pc.floorGap, 0.01);
      const maxDrop = below === null ? pc.ahead : Math.max(0, below - pc.floorGap);
      // Also judged `ahead` m lower: a slide down a pole passes a blocked stretch faster than the swing turns.
      const arm = (y: number): number => {
        // The small sphere: on a pole by a wall the pivot is closer to it than the arm's own probe, which would read 0 every way.
        const here = this.clearLength(y, 0, pc.goodArm, CAMERA.tight.radius);
        const py = this.pivot.y;
        this.pivot.y = py - Math.min(pc.ahead, maxDrop);
        let low = this.clearLength(y, 0, pc.goodArm, CAMERA.tight.radius);
        // P6-054: the arm as it rises now, here and on the way down.
        for (const d of pc.depths) {
          this.pivot.y = py - Math.min(d, maxDrop);
          low = Math.min(low, this.clearLength(y, elevNow, pc.goodArm, CAMERA.tight.radius));
        }
        this.pivot.y = py;
        return Math.min(here, low);
      };
      if (this.poleYaw === null && arm(this.yaw) < pc.minArm) {
        let bestLen = -1;
        let bestYaw = this.yaw;
        for (let k = 1; k <= 8 && bestLen < pc.goodArm; k++) {
          for (const sgn of [1, -1]) {
            const y = wrapAngle(this.yaw + (sgn * k * Math.PI) / 8);
            const len = arm(y);
            if (len > bestLen + 1e-4) {
              bestLen = len;
              bestYaw = y;
            }
            if (bestLen >= pc.goodArm) break;
          }
        }
        // Nothing better (the pole's foot under the pivot, a floor in the way): leave the yaw to the player.
        if (bestLen >= pc.minArm) this.poleYaw = bestYaw;
      }
      if (this.poleYaw !== null) {
        const d = wrapAngle(this.poleYaw - this.yaw);
        if (!this.poleCut && !poleCamDebug.noCut && this.poleOrbitBlocked(d, elevNow, Math.max(pc.fall, -(input.motion?.vy ?? 0)), maxDrop)) {
          // P6-054: a clean cut, as a hide peek's (the first step's blend is off, the arm takes its room at once).
          this.yaw = this.sYaw = this.poleYaw;
          this.poleYaw = null;
          this.poleCut = true;
          this.fresh = true;
          this.sinceCut = 0;
          this.poleCuts++;
        } else {
          this.yaw = wrapAngle(this.yaw + Math.sign(d) * Math.min(Math.abs(d), pc.rate * step));
          if (Math.abs(d) < 0.02) this.poleYaw = null;
        }
      }
    } else {
      this.poleYaw = null;
      this.poleCut = false;
    }
    // Squeeze swing (CAMERA.squeezeSwing): in a squeeze gap the yaw turns to where the arm has room along the gap.
    if (!this.shot && !guided && !tube && (input.squeeze ?? 0) > CAMERA.squeezeSwing.from) this.squeezeSwing(step, input.facing);
    else this.squeezeTo = null;
    // Fast run pull back: 0 at walk speed, 1 at sprint top speed (eased in over 0.4 s, out over 0.6 s).
    const kWant = m ? (m.free ? speedK(Math.hypot(m.vx, m.vz)) : 0) : input.sprint ? 1 : 0;
    this.pullK = approach(this.pullK, kWant, step, kWant > this.pullK ? activeMove().cam.pullTauIn : activeMove().cam.pullTauOut);
    // P7-237: the Camera distance setting scales the free arms (Far: walk 0.85 m, sneak 0.73 m, sprint 1.15 m).
    this.armK = Math.min(1.3, Math.max(0.7, input.armScale ?? 1));
    const armK = this.armK;
    const normal0 = (input.sneak && this.pullK < 0.01 ? CAMERA.distance.sneak : CAMERA.distance.walk) * armK;
    // P4-029: a follower in view takes the longer arm (CAMERA.follower).
    const normalF0 = normal0 + Math.max(0, CAMERA.follower.arm - normal0) * this.followerS + Math.max(0, CAMERA.foe.arm - normal0) * this.foeS + Math.max(0, this.guideArm - normal0) * this.guideS + Math.max(0, CAMERA.hookAim.arm - normal0) * this.aimW + Math.max(0, this.swingArm - normal0);
    // P5-029: the boss plan's arm (up to `BOSS_CAM.maxArm`).
    const normalF = this.bossPlan ? normalF0 + (this.bossPlan.arm - normalF0) * this.bossS * (1 - this.guideS) : normalF0;
    const normalG = this.guideClose > 0 ? normalF + (this.guideClose - normalF) * this.guideS : normalF;
    const normal = normalG + (CAMERA.rear.arm - normalG) * rear;
    const hideArm0 = CAMERA.distance.hide + (CAMERA.tightHide.arm - CAMERA.distance.hide) * tight;
    // P4-055: the peek plan's arm (already cut to the room it has) while it steers.
    const hideArm = peeking && this.peekPlan ? hideArm0 + (this.peekArm - hideArm0) * this.peekS : hideArm0;
    // The opening arm ends the moment the rat moves, hides or squeezes (a spawn's first steps may still be settling onto
    // the floor, so support is not part of the test).
    if (this.openingArm > 0 && ((m && Math.hypot(m.vx, m.vz) > 0.05) || hide > 0.02 || sq > 0.05)) this.openingArm = 0;
    // P2-076 attempt 3: on the tube rail the arm is the rail's length; after it the arm keeps that length while the
    // camera is still in tunnel framing (the rat stepping out of the pipe, the camera still in it), then eases out over
    // `tube.armTau`, so the arm never closes in on the rat at the hand over.
    this.tubeArmS = rail || (this.tubeArmS > 0 && sq > 0.5) ? (rail ? 1 : this.tubeArmS) : approach(this.tubeArmS, 0, step, CAMERA.tube.armTau);
    const squeezeArm = CAMERA.distance.squeeze + (CAMERA.tube.length - CAMERA.distance.squeeze) * this.tubeArmS;
    // P4-075 attempt 2: while the peek steers, its plan's arm counts in full from the cut (the hide blend still easing in over
    // its first 0.3 s pulled a 3.5 m cut in to 2.9 m and back: the man's box swelled under the subtitle).
    const hideK = peeking && this.peekPlan ? Math.max(hide, this.peekS) : hide;
    const want = this.shot?.distance ?? (this.openingArm > 0 ? this.openingArm : (normal + (squeezeArm - normal) * sq) * (1 - hideK) + hideArm * hideK);
    this.desiredS = approach(this.desiredS, want, step, CAMERA.tau.distOut);
    const pull = this.shot ? 0 : (CAMERA.distance.sprint - CAMERA.distance.walk) * armK * this.pullK * (1 - sq) * (1 - hide) * (1 - rear) * (1 - this.bossS);
    // A ledge drop holds a shorter arm, so the camera passes over the edge it hugs without a long jump (CAMERA.drop).
    const desired0 = this.desiredS + pull;
    const dropArm = CAMERA.drop.arm;
    const desired = desired0 + (Math.min(desired0, dropArm) - desired0) * this.dropS;

    // Tight space: if the arm is cut short, find the smallest change of pitch that gives (nearly) full length. In a tunnel
    // the level arm is tried before lifting (a top down view is wrong in a pipe); in the open, lifting comes first.
    const elev = (l: number): number => Math.min(CAMERA.maxElevation, Math.max(CAMERA.pitch.min, this.sPitch + l));
    const offsets: number[] = [0];
    const level = -this.sPitch;
    if (sq > 0.5 && level < -1e-3) offsets.push(level);
    // In a tube (CAMERA.tube) never lifted over the rat: level or the tunnel pitch only.
    // P5-029: in a boss fight only small lifts (`BOSS_CAM.maxLift`): a cut arm comes in (or holds out past a thin thing)
    // instead of tipping the view top down over Haru; the plan's yaws have clear arms, this is for the steps before.
    if (!tube) for (const l of CAMERA.lifts) if (l > 0 && (this.bossS < 0.5 || l <= BOSS_CAM.maxLift)) offsets.push(l);
    if (sq <= 0.5 && level < -1e-3) offsets.push(level);
    const search = (radius: number): { lift: number; len: number } => {
      let best = 0;
      let bestLen = -1;
      for (const l of offsets) {
        const len = this.clearLength(this.sYaw, elev(l), desired, radius);
        if (len > bestLen + 1e-4) {
          bestLen = len;
          best = l;
        }
        if (len >= desired * 0.9) break;
      }
      return { lift: best, len: bestLen };
    };
    const minWant = Math.min(desired, CAMERA.minArm);
    // Wall hugging framing (CAMERA.wallSwing): set below when the arm has no room where it points.
    let cramped = false;
    // P2-163: the best lift left the arm short or steep (before any through spot): with a ledge overlook the swing turns a still rat's camera too.
    let steepArm = false;
    let swingArm = desired;
    let liftTarget = 0;
    // P2-157: under a tunnel ceiling (the pivot in a 9 cm slot) the 4 cm sphere touches the lintel at the pivot and every
    // sweep read 0 (the arm snapped onto the rat as the rat entered): the small sphere from the first tunnel step.
    let radius: number = sq > CAMERA.squeezeSwing.from ? CAMERA.tight.radius : CAMERA.probeRadius;
    let throughWanted = false;
    // P7-231: where the wall pull may act (CAMERA.wallPull (2)): in the open on the ground or in the air (not climbing, on a
    // pole or a line: their own framings), not in a ledge drop.
    const pullAllowed = !wallCamDebug.old && !!m && m.free && sq < 0.05 && hide < 0.02 && !tube && rear < 0.5 && this.bossS < 0.5 && !this.shot && !this.dropOn && this.dropS < 0.01 && !!this.probe.sphereTouchesWorld;
    const blocked = this.clearLength(this.sYaw, this.sPitch, desired, radius) < desired * 0.75;
    // The drop framing's own test uses the normal arm (the drop arm is shorter and would let it go too soon).
    const blocked0 = desired0 > desired + 1e-4 ? this.clearLength(this.sYaw, this.sPitch, desired0, radius) < desired0 * 0.75 : blocked;
    // Ledge drop (CAMERA.drop): on when the rat drops below the support it left with the normal arm blocked; off once
    // the normal arm is clear (the rat walked on, or the player turned the camera to open space) or in a framing of its
    // own (hide, squeeze, tunnel, cutscene, climbing).
    // P5-098: none in a boss fight (the plan holds the arm and the elevation; Haru off the walkway into the flood cut the arm
    // 1.6 to 1.15 m and lifted the view 0.27 rad in one step).
    const dropAllowed = !!m && m.free && !this.shot && hide < 0.02 && sq < 0.05 && (this.bossS < 0.5 || bossCamDebug.raw);
    // Where the dropping rat's pivot will be on the way down (CAMERA.drop.path), so the camera starts to rise before the
    // pivot passes the edge rather than after the arm is already cut short.
    const path = m && !m.supported && this.deadzone.dropping && dropAllowed ? this.fallPath(input.feet, m, yOff) : 0;
    let pathBlocked = false;
    // A drop into a channel (CAMERA.channel at the landing spot) is no ledge drop: the raised pivot keeps the camera up.
    const lastFall = path > 0 ? (this.fallPts[path - 1] as THREE.Vector3) : null;
    const intoChannel = !!lastFall && this.channelAt(lastFall.x, lastFall.z, lastFall.y - yOff) > 0;
    // P5-060: nor is a drop that lands right in front of a low face (CAMERA.rim, the quay behind a raft's edge): the rim lift
    // holds the pivot over it there. (The drop framing's last air step put the pivot under the quay's top and the arm
    // collapsed to 3 cm, then took half a second to ease back out.)
    const intoRim = !!lastFall && !rimDebug.off && this.rimBehind(lastFall.x, lastFall.z, lastFall.y - yOff, CAMERA.rim.dryMax) !== null;
    if (path > 0 && !this.dropOn && !blocked0 && !intoChannel && !intoRim) {
      this.keepPivot.copy(this.pivot);
      for (let i = 0; i < path && !pathBlocked; i++) {
        this.pivot.copy(this.fallPts[i] as THREE.Vector3);
        pathBlocked = this.clearLength(this.sYaw, this.sPitch, desired0, radius) < desired0 * 0.75;
      }
      this.pivot.copy(this.keepPivot);
    }
    // Landed, it holds until the normal arm is clear with a margin (CAMERA.drop.clearOff), so it never lets go onto a
    // blocked arm that would lift at once.
    // It is judged once the extra lead along the fall has eased out (the pivot is back on the rat).
    const landedHold = this.dropOn && dropAllowed && !!m && m.supported && (this.dropLeadS > 0.05 || this.clearLength(this.sYaw, this.sPitch, desired0, radius) < desired0 * CAMERA.drop.clearOff);
    // P5-060: a drop past a low face the rim lift holds the pivot over (CAMERA.rim, off the quay into the water or onto a raft's
    // edge) is no ledge drop either: the pivot stays up there, and the drop framing would only drop the feet anchoring.
    const rimHolds = this.rimS > CAMERA.rim.dropOff;
    if (!dropAllowed || rimHolds || (!blocked0 && !pathBlocked && !(path > 0 && this.dropOn) && !landedHold)) this.dropOn = false;
    else if (path > 0 && !intoRim) this.dropOn = true;
    this.dropS = approach(this.dropS, this.dropOn ? 1 : 0, step, this.dropOn || rimHolds ? CAMERA.drop.tauIn : CAMERA.drop.tauOut);
    // Ledge overlook (CAMERA.overlook, P2-163): on a ledge with the back to a wall, facing a drop.
    // P2-168: back to a wall without a drop ahead (`backOn` alone): the swing for a still rat and the view cap only. Also
    // under a low ceiling that is no squeeze gap (tunnel framing from `tightHide.ceiling`: the counter A nook under the
    // spice board, its back to the range's riser, lifted the camera over the riser to a -1.5 view).
    const squeezed = (input.squeeze ?? 0) >= 0.05;
    this.backOn = !!m && m.supported && m.free && !this.shot && !tube && hide < 0.02 && !squeezed && rear < 0.5 && this.bossS < 0.5 && !this.dropOn && input.facing !== undefined && this.wallBehind(input.feet, input.facing);
    this.overOn = this.backOn && sq < 0.05 && this.dropAhead(input.feet, input.facing as number);
    this.overS = approach(this.overS, this.overOn ? 1 : 0, step, CAMERA.overlook.tau);
    if (this.overS < 1e-4) {
      this.overS = 0;
      this.tiltK = 1;
    }
    this.backS = approach(this.backS, this.backOn ? 1 : 0, step, CAMERA.overlook.tau);
    if (this.backS < 1e-4) this.backS = 0;
    // In a tunnel the small sphere along the level arm comes first: a 9 cm slot only fits the 2.2 cm sphere, and lifting
    // straight up the face of the furniture would win otherwise (the camera popping up over the chest as the rat comes out).
    const tunnelArm = (): { lift: number; len: number } | null => {
      if (sq <= 0.5) return null;
      for (const l of [0, level]) {
        if (l === level && level >= -1e-3) continue;
        const len = this.clearLength(this.sYaw, elev(l), desired, CAMERA.tight.radius);
        if (len >= desired * 0.9) return { lift: l, len };
      }
      return null;
    };
    if (this.dropOn && m) {
      // Behind and above: the lowest lift up to the elevation cap that gives the drop arm, here and at every point of the
      // fall still to come (the most any of them needs). Where none does, the longest arm within the cap; where the rat
      // stands or lands, unless that is shorter than `minArm` (right at the foot of the wall): then the lowest higher lift
      // that has `minArm`. In the air on the way down a short arm for a few steps is better than a top down swing.
      const cap = Math.max(0, CAMERA.drop.maxElev - this.sPitch);
      const lifts = [...offsets.filter((l) => l >= 0 && l < cap - 1e-6), cap];
      const above = offsets.filter((l) => l > cap + 1e-6);
      const want = Math.min(desired, dropArm) * 0.9;
      const capped = (stand: boolean): number => {
        let best = 0;
        let bestLen = -1;
        for (const l of lifts) {
          const len = this.clearLength(this.sYaw, elev(l), desired, radius);
          if (len > bestLen + 1e-4) {
            bestLen = len;
            best = l;
          }
          if (len >= want) return l;
        }
        if (!stand || bestLen >= minWant - 1e-3) return best;
        for (const l of above) {
          const len = this.clearLength(this.sYaw, elev(l), desired, radius);
          if (len > bestLen + 1e-4) {
            bestLen = len;
            best = l;
          }
          if (len >= minWant - 1e-3) return l;
        }
        return best;
      };
      let lift = capped(m.supported);
      if (path > 0) {
        this.keepPivot.copy(this.pivot);
        for (let i = 0; i < path; i++) {
          this.pivot.copy(this.fallPts[i] as THREE.Vector3);
          lift = Math.max(lift, capped(i === path - 1));
        }
        this.pivot.copy(this.keepPivot);
      }
      liftTarget = lift;
      // Landed in a pocket (P2-108: the alley between the shrine dais and the pier): when even the drop framing finds less
      // than the minimum arm, the wall hugging swing turns the camera to open space, which also lets the drop framing go.
      if (m.supported && this.clearLength(this.sYaw, elev(lift), desired, radius) < minWant - 1e-3) {
        cramped = true;
        swingArm = desired0;
      }
    } else if (blocked) {
      const tun = tunnelArm();
      let r = tun ?? search(radius);
      if (tun) radius = CAMERA.tight.radius;
      if (!tun && r.len < CAMERA.tight.below) {
        const t = search(CAMERA.tight.radius);
        if (t.len > r.len) {
          r = t;
          radius = CAMERA.tight.radius;
        }
      }
      steepArm = !tun && (r.len < CAMERA.wallSwing.below || r.lift >= CAMERA.wallSwing.steep);
      if (r.len < minWant - 1e-3 && this.probe.sphereTouchesWorld) {
        // No direction has room for the minimum arm: keep the arm out beyond the obstacle where the spot is free (dithered).
        for (const l of offsets) {
          const e = elev(l);
          const thin = sq > 0.3 || this.freeAt(this.sYaw, e, this.clearLength(this.sYaw, e, desired, radius) + 2 * radius + CAMERA.thinOccluder, radius);
          if (thin && (this.freeAt(this.sYaw, e, desired, radius) || this.freeAt(this.sYaw, e, minWant, radius))) {
            r = { lift: l, len: minWant };
            throughWanted = true;
            break;
          }
        }
      }
      // The wall hugging swing (a moving rat's camera turns to open space) is judged on the full lift search, as before.
      if (!tun && !throughWanted && (r.len < CAMERA.wallSwing.below || r.lift >= CAMERA.wallSwing.steep)) cramped = true;
      // P7-231 wall pull (CAMERA.wallPull): in the open the arm pulls in before it lifts. The lowest lift whose arm reaches
      // `arm` m (or the wanted arm, if shorter) wins over a higher one with the whole arm, else the lowest with `minArm`.
      // A camera turned into a wall slides in along it and rises only as far as it must: never a top down view it can avoid.
      if (pullAllowed && !tun && !throughWanted) {
        const want1 = Math.min(desired * 0.9, Math.max(minWant, CAMERA.wallPull.arm));
        let pick: { lift: number; len: number } | null = null;
        for (const goal of [want1, minWant]) {
          for (const l of offsets) {
            if (l < 0) continue;
            const len = this.clearLength(this.sYaw, elev(l), desired, radius);
            if (len >= goal - 1e-3) {
              pick = { lift: l, len };
              break;
            }
          }
          if (pick) break;
        }
        if (pick && pick.lift < r.lift - 1e-6) r = pick;
        // Only a short arm (under `arm`: the rat would fill the frame, a camera right over a rat on a shelf under a board):
        // beyond a thin thing (the board) at the lowest lift that has a free spot past it is better (dithered, P2-108).
        if ((!pick || pick.len < want1 - 1e-3) && r.len < want1 - 1e-3) {
          for (const l of offsets) {
            if (l < 0) continue;
            const e = elev(l);
            const hit = this.clearLength(this.sYaw, e, desired, radius);
            if (hit >= desired - 1e-3 || (pick && hit >= pick.len - 1e-3 && l <= pick.lift)) continue;
            const thin = this.freeAt(this.sYaw, e, hit + 2 * radius + CAMERA.thinOccluder, radius);
            if (thin && (this.freeAt(this.sYaw, e, desired, radius) || this.freeAt(this.sYaw, e, want1, radius))) {
              r = { lift: l, len: minWant };
              throughWanted = true;
              break;
            }
          }
        }
      }
      liftTarget = r.lift;
    }
    {
      const f = input.facing;
      const o = CAMERA.overlook.out;
      const H = Math.PI / 2;
      // P2-168: back to a wall on plain floor, the same for a still rat (a moving one keeps the nearest open direction).
      // P2-180: still means no move input too, and move input drops a back to a wall swing that has begun.
      const moveIn = this.stickMag >= CAMERA.overlook.stickIdle;
      const still = (!m || Math.hypot(m.vx, m.vz) <= CAMERA.wallSwing.minSpeed) && !moveIn;
      if (this.swingBack && moveIn && !this.overOn) {
        this.swingTo = null;
        this.swingBack = false;
      }
      // P7-231: none of the swings below turn a yaw the player owns (look input since the stick was last pushed).
      const own = !wallCamDebug.old && this.owned;
      const side = !own && (this.overOn || (this.backOn && still));
      const prefer = side && f !== undefined ? [[f + H + o, f - H - o], [f + H, f - H]].map((g) => g.map(wrapAngle)) : null;
      // P4-076: a still rat with its back to a wall (not the ledge overlook) may also get the views from behind its side, along
      // its facing (`CAMERA.backView.turns`); every clear one is judged by its near wall share (the kitchen's range side behind
      // the rat and the counter front beside it: the side view looked into the corner, 80% wall).
      if (prefer && !this.overOn && f !== undefined) for (const t of CAMERA.backView.turns) prefer.push([f + H - t, f - H + t].map(wrapAngle));
      // P4-055 attempt 3: a still rat beside a wall face the lens runs along (CAMERA.faceSwing).
      if (own || !still || side || this.follow.lookIdle < CAMERA.wallSwing.idle || hide > 0.02 || sq > 0.05 || tight > 0.05) this.faceLift = 0;
      if (!own && still && !side && !cramped && this.swingTo === null && this.bossS < 0.5) this.faceSwing(step, desired, hide, sq, tight, input.feet, input.follow ?? 'off');
      else this.faceAge = 0;
      // P4-076: the idle swing's lift (a still rat in a corner: the view looks down on it and the floor, not into the corner).
      if (this.faceLift > 0) liftTarget = Math.max(liftTarget, this.faceLift);
      this.wallSwing(step, swingArm, cramped || (side && steepArm), hide, side ? 0 : sq, m, input.follow ?? 'off', prefer, prefer && !this.overOn ? input.feet : null);
    }
    // P4-055: the hide peek's spot was judged with a clear arm at its own elevation: no lift search on top of it (the lift
    // moving under a held arm popped it in, 0.4 m in a step at the kitchen bin).
    if (this.peekW > 0.5) liftTarget = 0;
    else if (this.peekW > 0.02) liftTarget = Math.min(liftTarget, this.lift);
    // Held out past a thin thing last step (see the final sweep): no lift while it passes, it is dithered.
    // (Not when the rate cap held it: then the arm lifts over the thing as it closes in.)
    if (this.state.through && !this.armHeld && !throughWanted && !this.dropOn) liftTarget = Math.min(liftTarget, this.lift);
    // Bumped over an edge (CAMERA.armRate.bump): the lift stays up a moment so it does not sink back onto the edge.
    if (this.liftKeep > 0) {
      this.liftKeep = Math.max(0, this.liftKeep - step);
      liftTarget = Math.max(liftTarget, this.lift);
    }
    const lift1 = approach(this.lift, liftTarget, step, liftTarget > this.lift ? (this.dropOn ? CAMERA.drop.tauLift : CAMERA.tau.liftUp) : CAMERA.tau.liftDown);
    // Landed from a ledge drop until its framing has faded: the lift cranes at a capped rate (CAMERA.drop.liftRate).
    const calm = this.dropS > 0.01 && !!m && m.supported && !this.shot;
    const liftCap = CAMERA.drop.liftRate * step;
    // P6-033: a fight may cap the lift's rate (`liftRate`): under the gallery's edge on the ladder it pitched the view 0.13 rad in a step.
    // P6-061: and never faster than the boss camera's move cap at this arm (a far arm's 3 rad/s lift moved the camera 0.25 m a step).
    const bossLift = bossIn?.liftRate !== undefined && !this.fresh ? Math.min(bossIn.liftRate, bossCamDebug.raw ? Infinity : BOSS_CAM.moveRate / Math.max(1, this.length)) * step : null;
    this.lift = calm ? this.lift + Math.min(liftCap, Math.max(-liftCap, lift1 - this.lift)) : bossLift !== null ? this.lift + Math.min(bossLift, Math.max(-bossLift, lift1 - this.lift)) : lift1;

    let elevation = Math.min(CAMERA.maxElevation, Math.max(CAMERA.pitch.min, this.sPitch + this.lift));
    // Final sweep along the actual direction: pull in at once, ease back out. The tight sphere is kept while the arm is still short.
    if (this.length < CAMERA.tight.below && radius === CAMERA.probeRadius && this.clearLength(this.sYaw, elevation, desired, radius) < CAMERA.tight.below) radius = CAMERA.tight.radius;
    const clear = this.clearLength(this.sYaw, elevation, desired, radius);
    let through = false;
    // P4-055: also in a hide peek (the orbit turning to its spot must never pop the arm in).
    const capArm = !this.fresh && (hide < 0.02 || this.peekW > 0.01) && !this.shot && this.dropS < 0.01 && !!this.probe.sphereTouchesWorld;
    // Beyond the thing in the way (dithered) at the wanted arm, else the minimum. Snap: points between the obstacle and here
    // may be inside it, so the arm never eases through them.
    // P7-231: in the open the longest free spot past the thing, not only the wanted arm or the minimum (a rat on the spice
    // shelf under the upper board: past the board only 0.3 m was tried, the rat filled half the frame from right over it).
    const throughArms = pullAllowed ? [desired, ...CAMERA.wallPull.through.filter((L) => L < desired - 1e-3 && L > minWant + 1e-3), minWant] : [desired, minWant];
    const snapThrough = (): boolean => {
      for (const L of throughArms) {
        if (L > clear && this.freeAt(this.sYaw, elevation, L, radius)) {
          this.length = L;
          through = true;
          return true;
        }
      }
      return false;
    };
    // P2-157: a camera that was already beyond the thing (held or through last step) goes through the rate cap below first
    // (keep, close in at the capped rate, a small lift), and snaps only when none of those is free: the snap to `minWant`
    // was a one step 0.2 m jump while the rat entered the chest slot.
    const wasBeyond = capArm && (this.state.through || this.armHeld);
    if (throughWanted && clear < minWant - 1e-3 && !wasBeyond) snapThrough();
    // In the air in a ledge drop the arm cut short as it passed the edge eases back out faster (CAMERA.drop.tauArm), so the
    // landing below is not a close-up.
    const tauArm = this.dropOn && !!m && !m.supported ? CAMERA.drop.tauArm : CAMERA.tau.distOut;
    // P2-140: in the open the arm never snaps in while the camera can stay free (CAMERA.armRate). Something comes between
    // the camera and the rat: a thin thing (a rack post, a table leg, a cord: free again just past it along the arm, P2-108)
    // holds the arm where it is and is dithered (`through`, no lift while it passes); anything else pulls the arm in at
    // `armRate.in` while the camera sphere there is free and its move from last step's spot passes through nothing (the
    // lift goes on). Where the sphere does not fit it tries the small one (CAMERA.tight, closer near plane), and only then
    // pulls in at once (a camera reaching a post it trails has to get in front of it).
    // P2-157: also in tunnel framing (a squeeze gap): the arm closing from the walk length to the squeeze length as the rat
    // enters a slot snapped 0.66 to 0.23 m; the held camera is dithered and kept on its side of every wall as in the open.
    this.armHeld = false;
    if (!through && capArm && clear < this.length - 1e-3) {
      // P6-061: in a boss fight anything counts as thin while the camera's own spot stays free (the hold below checks it).
      const bossHold = BOSS_CAM.holdThrough && this.bossS > 0.5 && !bossCamDebug.raw;
      const thin = this.length > clear + 0.05 && (bossHold || this.freeAt(this.sYaw, elevation, clear + 2 * radius + CAMERA.thinOccluder, radius));
      const hold = Math.min(this.length, desired);
      const capped = Math.max(clear, this.length - CAMERA.armRate.in * step);
      const cands = thin ? [hold, capped] : [capped];
      // P6-061: in a boss fight a shorter wanted arm that would put the camera in the thing it is held past keeps the arm it has.
      const stay = this.length;
      if (bossHold && hold < stay - 1e-4) cands.push(stay);
      // P2-157: beyond the thing where a through spot is wanted (tunnel framing, no room in front): toward that spot (the
      // wanted arm, else the minimum) at the capped rate, not on in toward the rat.
      if (throughWanted && clear < minWant - 1e-3) {
        const goal = throughArms.find((L) => L > clear && this.freeAt(this.sYaw, elevation, L, radius));
        if (goal !== undefined) cands.unshift(Math.min(Math.max(goal, this.length - CAMERA.armRate.in * step), this.length + CAMERA.armRate.out * step));
      }
      for (const r of radius === CAMERA.tight.radius ? [radius] : [radius, CAMERA.tight.radius]) {
        for (const L of cands) {
          if (L <= clear + 1e-4 && r === radius) {
            this.length = clear;
            through = false;
            break;
          }
          if (this.freeAt(this.sYaw, elevation, L, r) && this.moveFree(elevation, L, r)) {
            this.length = L;
            through = L > clear + 1e-4;
            this.armHeld = through && !(thin && (L === hold || (bossHold && L === stay)));
            if (r !== radius) radius = r;
            break;
          }
        }
        if (this.length <= clear + 1e-4 || through) break;
      }
      if (!through && this.length > clear) {
        // No free spot on the way in: a small lift at the same arm first (riding over an edge the camera trails into).
        let bumped = false;
        // P6-061: in a boss fight a small move only (`BOSS_CAM.slideMax` m from last step's camera): 0.06 rad at the letter's 5 m arm moved it 0.3 m.
        const bossSlide = BOSS_CAM.holdThrough && this.bossS > 0.5 && !bossCamDebug.raw;
        const near = (e: number): boolean => {
          if (!bossSlide) return true;
          armDirection(this.sYaw, e, this.dir);
          return Math.hypot(this.pivot.x + this.dir.x * this.length - this.prev.position.x, this.pivot.y + this.dir.y * this.length - this.prev.position.y, this.pivot.z + this.dir.z * this.length - this.prev.position.z) <= BOSS_CAM.slideMax;
        };
        for (const d of tube ? [] : CAMERA.armRate.bump) {
          const e = elevation + d;
          if (e > CAMERA.armRate.bumpMax) break;
          if (near(e) && this.freeAt(this.sYaw, e, this.length, radius) && this.moveFree(e, this.length, radius)) {
            this.lift += d;
            elevation = e;
            through = this.clearLength(this.sYaw, e, this.length, radius) < this.length - 1e-3;
            this.armHeld = through;
            this.liftKeep = CAMERA.armRate.keep;
            bumped = true;
            break;
          }
        }
        // P6-061: in a boss fight a camera the pivot's move pushed into a post (the tank's leg) first slides round it: the
        // nearest small turn of the orbit (or a dip) at the same arm whose spot and move are free, never the cut in to the near side.
        if (!bumped && bossSlide && !tube) {
          const y0 = this.sYaw;
          for (const [dy, de] of BOSS_CAM.slide) {
            const e = elevation + de;
            this.sYaw = y0 + dy;
            if (e >= CAMERA.pitch.min && near(e) && this.freeAt(this.sYaw, e, this.length, radius) && this.moveFree(e, this.length, radius)) {
              this.yaw = wrapAngle(this.yaw + dy);
              this.sPitch += de;
              elevation = e;
              through = this.clearLength(this.sYaw, e, this.length, radius) < this.length - 1e-3;
              this.armHeld = through;
              this.bossSwingHeld++;
              bumped = true;
              break;
            }
            this.sYaw = y0;
          }
        }
        // P6-061: else the camera stays where it was last step when that spot is still free and the arm there is no longer
        // than the one it had (the pivot moved a little; the orbit takes it on from there next step).
        if (!bumped && bossSlide && !tube && this.probe.sphereTouchesWorld && !this.probe.sphereTouchesWorld(this.prev.position, radius)) {
          const v = this.bossMv.copy(this.prev.position).sub(this.pivot);
          const L = v.length();
          if (L >= CAMERA.minArm && L <= Math.max(this.length, desired) + 0.05) {
            const e = Math.asin(Math.max(-1, Math.min(1, v.y / L)));
            const y = Math.atan2(-v.x, -v.z);
            this.yaw = wrapAngle(this.yaw + wrapAngle(y - this.sYaw));
            this.sYaw = y;
            this.sPitch += e - elevation;
            elevation = e;
            this.length = L;
            through = this.clearLength(this.sYaw, e, L, radius) < L - 1e-3;
            this.armHeld = false;
            this.bossSwingHeld++;
            bumped = true;
          }
        }
        if (!bumped && !(throughWanted && clear < minWant - 1e-3 && snapThrough())) {
          // Else in front of the thing at once, with the small sphere (the smaller jump).
          const ct = this.clearLength(this.sYaw, elevation, desired, CAMERA.tight.radius);
          if (ct > clear + 1e-4 && ct < this.length) radius = CAMERA.tight.radius;
          this.length = Math.max(clear, Math.min(ct, this.length));
        }
      }
    } else if (!through) {
      // Landed in a drop framing (calm) the arm eases back out at most `drop.armRate` m/s, so the camera never rises with a jump.
      let next = calm ? Math.min(this.length + CAMERA.drop.armRate * step, approach(this.length, desired, step, tauArm)) : approach(this.length, desired, step, tauArm);
      if (capArm) next = Math.min(next, this.length + CAMERA.armRate.out * step);
      this.length = clear < this.length ? clear : Math.min(clear, next);
    }
    // P7-231: in the open the arm never ends on the rat (under `minArm`) while a higher lift has room: a camera turned fast
    // into a wall takes the lowest such lift at once instead of easing up to it with the arm collapsed.
    if (pullAllowed && !through && this.length < minWant - 1e-3) {
      for (const l of CAMERA.lifts) {
        if (l <= this.lift + 1e-4) continue;
        const e = elev(l);
        const len = this.clearLength(this.sYaw, e, desired, radius);
        if (len >= minWant - 1e-3) {
          this.lift = l;
          elevation = e;
          this.length = Math.min(len, Math.max(this.length, minWant));
          break;
        }
      }
    }
    this.pullOn = pullAllowed && !through && this.length < CAMERA.wallPull.near && this.length < desired - 0.05;

    // Lens: 62, narrowing as the arm closes in, widening to 68 with the fast run pull back.
    this.lensS = approach(this.lensS, lensFor(this.length), step, CAMERA.tau.fov);
    const lens = this.lensS + (CAMERA.fov.sprint - CAMERA.fov.base) * this.pullK + this.apexFovS;
    // A ledge drop widens the lens (CAMERA.drop.fov): the close behind and above framing keeps the whole rat small enough.
    this.fov = Math.min(CAMERA.fov.sprint, lens + Math.max(0, CAMERA.drop.fov - lens) * this.dropS);
    // P4-055: the hide peek opens the lens to `PEEK.fov` (65 degrees, rubric 14) so the rat and the threat share the frame.
    if (this.peekS > 0) this.fov += (PEEK.fov - this.fov) * this.peekS;
    // P7-231: pulled in against a wall in the open the lens opens a little (`CAMERA.wallPull.fov`), more room round the rat.
    {
      const WP = CAMERA.wallPull;
      const k = this.pullOn ? Math.min(1, Math.max(0, (WP.near - this.length) / (WP.near - CAMERA.minArm))) : 0;
      this.pullS = this.fresh ? k : approach(this.pullS, k, step, WP.tau);
      if (k === 0 && this.pullS < 1e-3) this.pullS = 0;
      if (this.pullS > 0) this.fov = Math.min(CAMERA.fov.sprint, this.fov + Math.max(0, WP.fov - this.fov) * this.pullS);
    }
    // P7-271: high over a rat the player turned the camera round in a corner, the view tips out (`CAMERA.tipOut`, the pitch
    // below); its weight is judged on this step's elevation and the lens opens with it.
    {
      const T = CAMERA.tipOut;
      const on = !wallCamDebug.old && !tipOutDebug.off && pullAllowed && this.owned && input.facing !== undefined;
      const x = Math.min(1, Math.max(0, (elevation - T.from) / (T.full - T.from)));
      // Only toward room: a wall close ahead of the rat along the view (the 45 cm nook between the den's corner and the
      // shrine dais) would fill a tipped frame with an unlit wall face, so the weight fades out as the free run there
      // (measured from the feet, `room` m) shortens.
      let room = 0;
      this.tipRays.length = 0;
      if (on && x > 0) {
        for (const dy of T.roomYaws) {
          const y = this.sYaw + dy;
          const d = this.probe.castSphere({ x: input.feet.x, y: input.feet.y + T.roomY, z: input.feet.z }, { x: Math.sin(y), y: 0, z: Math.cos(y) }, T.room[1], 0.02);
          this.tipRays.push(Math.round((d ?? T.room[1]) * 100) / 100);
          room = Math.max(room, Math.min(1, Math.max(0, ((d ?? T.room[1]) - T.room[0]) / (T.room[1] - T.room[0]))));
        }
      }
      this.tipRoom = room;
      const k = on ? x * x * (3 - 2 * x) * room * (1 - this.subtitleS) : 0;
      this.tipS = this.fresh ? k : approach(this.tipS, k, step, T.tau);
      if (k === 0 && this.tipS < 1e-3) this.tipS = 0;
      if (this.tipS > 0) this.fov += Math.max(0, T.fov - this.fov) * this.tipS;
      // P7-203: the hook aim's wider lens (CAMERA.hookAim).
      if (this.aimW > 0) this.fov += Math.max(0, CAMERA.hookAim.fov - this.fov) * this.aimW;
    }
    // P5-099: the boss lens (see the view turn below) widens it toward the 68 degree cap while a subject sits at the edge.
    this.bossFov0 = this.fov;
    if (this.bossWide > 0) this.fov = Math.max(this.fov, Math.min(CAMERA.fov.sprint, this.fov + this.bossWide));
    this.sqS = sq;
    this.state.fovGoal = Math.min(CAMERA.fov.sprint, this.lensS + (CAMERA.fov.sprint - CAMERA.fov.base) * kWant);

    const s = this.state;
    armDirection(this.sYaw, elevation, this.dir);
    s.position.copy(this.pivot).addScaledVector(this.dir, this.length);
    // Ledge drop: the arm's change of length and angle as it passes the edge is eased (the pivot's own move is not),
    // so the camera swoops round the corner instead of jumping; only through free space with a clear line to the pivot.
    // Landed, the swoop lets go with `tauSwoop` (the camera has caught up and the pose is the rig's own, P2-132).
    this.swoopS = m && m.supported ? approach(this.swoopS, 0, step, CAMERA.drop.tauSwoop) : 1;
    if (this.dropS > 0.01 && !this.fresh && this.prevPivotOk) {
      const k = 1 - Math.exp(-step / CAMERA.drop.tauPos);
      const c = this.dropV.copy(this.prev.position).add(this.pivot).sub(this.prevPivot);
      c.lerp(s.position, k + (1 - k) * (1 - this.dropS * this.swoopS));
      const to = this.dropD.copy(c).sub(this.pivot);
      const L = to.length();
      if (L > 1e-3 && this.probe.sphereTouchesWorld && !this.probe.sphereTouchesWorld(c, radius)) {
        to.multiplyScalar(1 / L);
        const hit = this.probe.castSphere(this.pivot, to, L, 0.01);
        if (hit === null) s.position.copy(c);
      }
    }
    this.prevPivot.copy(this.pivot);
    this.prevPivotOk = true;
    // P4-055: in a hide peek the camera moves at most `PEEK.speed` m/s through free space: the rat sliding into its spot
    // moves the pivot under a held arm, and the arm then popped in 0.4 m in a step. Where the way is not free it goes at once.
    if (this.peekW > 0.02 && !this.fresh && this.peekPrevOk && this.probe.sphereTouchesWorld) {
      const v = this.peekV.copy(s.position).sub(this.peekPrev);
      const d = v.length();
      const max = PEEK.speed * step;
      if (d > max && max > 0) {
        v.multiplyScalar(1 / d);
        // Straight toward the new spot; where that is not free, the free step (level, up, down, toward the rat, sideways)
        // that ends nearest the spot (greedy, only when it gets nearer): round the bin it was held beyond, never through it.
        const r = PEEK.tightRadius;
        const lvl = Math.hypot(v.x, v.z);
        const goal = this.peekGoal.copy(s.position);
        const toRat = this.peekV2.set(input.feet.x, input.feet.y + 0.06, input.feet.z).sub(this.peekPrev);
        const tl = toRat.length();
        const ways: THREE.Vector3[] = [v.clone()];
        if (lvl > 1e-3) {
          ways.push(new THREE.Vector3(v.x / lvl, 0, v.z / lvl), new THREE.Vector3(-v.z / lvl, 0, v.x / lvl), new THREE.Vector3(v.z / lvl, 0, -v.x / lvl));
          ways.push(new THREE.Vector3(v.x / lvl, 1, v.z / lvl).normalize());
        }
        ways.push(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0));
        if (tl > 0.32) ways.push(toRat.clone().multiplyScalar(1 / tl));
        let moved = false;
        let bestD = d - 1e-4;
        const best = this.peekBest;
        for (const w of ways) {
          const c = this.dropV.copy(this.peekPrev).addScaledVector(w, max);
          const dd = c.distanceTo(goal);
          if (dd >= bestD) continue;
          if (!this.probe.sphereTouchesWorld(c, r) && this.probe.castSphere(this.peekPrev, w, max, r * 0.5) === null) {
            best.copy(c);
            bestD = dd;
            moved = true;
            if (w === ways[0]) break;
          }
        }
        // Stuck (no free step gets nearer, a stand or a bin between): up over it, at most `PEEK.climb` m over the pivot.
        if (!moved && this.peekPrev.y + max < this.pivot.y + PEEK.climb) {
          const up = this.peekV2.set(0, 1, 0);
          const c = this.dropV.copy(this.peekPrev).addScaledVector(up, max);
          if (!this.probe.sphereTouchesWorld(c, r) && this.probe.castSphere(this.peekPrev, up, max, r * 0.5) === null) {
            best.copy(c);
            moved = true;
          }
        }
        // Slow progress (less than a third of a full step nearer: sliding along a stair stringer) counts as stuck too.
        const slow = !moved || d - best.distanceTo(goal) < max / 3;
        if (moved && !slow) {
          s.position.copy(best);
          this.peekStay = 0;
        } else if (this.peekStay < PEEK.stay && !this.probe.sphereTouchesWorld(this.peekPrev, PEEK.tightRadius)) {
          // No free way there (the new spot is on the far side of the bin it was held beyond): stay where it is (or creep on),
          // still free and dithered, until the orbit comes round to a spot it can reach, at most `PEEK.stay` s.
          s.position.copy(moved ? best : this.peekPrev);
          this.peekStay += step;
        } else {
          // Stuck longer than that: a clean cut to the rig's spot (counted in `peekInfo.cuts`), never a drag through.
          this.peekStay = 0;
          this.peekCuts++;
          this.sinceCut = 0;
          this.peekCut = true;
          this.peekNote('stuck cut', this.peekPlan);
          this.cutToPlan(s.position);
        }
      } else this.peekStay = 0;
    }
    this.peekPrev.copy(s.position);
    this.peekPrevOk = true;
    // P5-098 attempt 2: in a boss fight the camera moves at most `BOSS_CAM.moveRate` m/s, straight toward the rig's spot through
    // free space with a clear line to the pivot (a lean or arm cut as Haru dropped off the walkway popped it 0.3 to 0.42 m in a
    // step). Where that is not free it goes at once. The view keeps the arm's direction; the boss view turn frames from here.
    if (this.bossS > 0.02 && !this.fresh && this.peekW <= 0.02 && !bossCamDebug.raw && this.probe.sphereTouchesWorld) {
      const v = this.bossMv.copy(s.position).sub(this.prev.position);
      const d = v.length();
      v.multiplyScalar(d > 1e-6 ? 1 / d : 0);
      // P6-036: the rate cap first; where its spot is not free (the fallen letter lands on the camera's line) a second try at `BOSS_CAM.stepMax` (just under the snap
      // check's 0.25 m) before the camera goes at once: the rest of the move follows next step.
      // The second try does not need the clear line to the pivot: the fallen letter can lie over the pivot itself (a view blocked for a few steps beats a jump).
      for (const [tier, max] of [BOSS_CAM.moveRate * step, BOSS_CAM.stepMax].entries()) {
        if (!(d > max && max > 0)) break;
        const c = this.dropV.copy(this.prev.position).addScaledVector(v, max);
        const to = this.dropD.copy(c).sub(this.pivot);
        const L = to.length();
        if (L > 1e-3 && !this.probe.sphereTouchesWorld(c, radius) && this.probe.castSphere(this.prev.position, v, max, radius * 0.5) === null && (tier === 1 || this.probe.castSphere(this.pivot, to.multiplyScalar(1 / L), L, 0.01) === null)) {
          s.position.copy(c);
          this.bossHeld++;
          break;
        }
      }
    }

    // View: look at the pivot (down by `elevation`), then tilt up so the world towers.
    this.subtitleHold = this.subtitleOn ? CAMERA.subtitleHold : Math.max(0, this.subtitleHold - step);
    this.subtitleS = this.subtitleOn && this.sinceSnap < CAMERA.subtitleCut ? 1 : approach(this.subtitleS, this.subtitleHold > 0 ? 1 : 0, step, CAMERA.tau.subtitle);
    // Ledge overlook (CAMERA.overlook): the view turns toward the rat's facing (the room below it) and tips down.
    {
      const O = CAMERA.overlook;
      let want = 0;
      if (this.overS > 0 && input.facing !== undefined) {
        const d = wrapAngle(input.facing - this.sYaw);
        const half = Math.atan(Math.tan((this.fov * Math.PI) / 360) * this.aspect);
        const room = Math.max(0, Math.min(O.side, Math.max(half - O.edge, half * O.narrow)));
        const front = Math.min(1, Math.max(0, (O.front[1] - Math.abs(d)) / (O.front[1] - O.front[0])));
        want = Math.sign(d) * Math.min(Math.abs(d), room) * front * this.overS;
      }
      this.sideS = this.fresh ? want : approach(this.sideS, want, step, O.tau);
      if (Math.abs(this.sideS) < 1e-5 && want === 0) this.sideS = 0;
    }
    this.euler.set(CAMERA.lookUp * (1 - 0.75 * sq) - elevation - CAMERA.rear.tilt * rear - CAMERA.subtitleTilt * this.subtitleTiltScale * (1 + CAMERA.subtitleHideBoost * hide * (1 - tight)) * this.subtitleS - CAMERA.overlook.tilt * this.tiltK * this.overS, this.sYaw + Math.PI + this.tubeLookS + this.sideS, 0, 'YXZ');
    // P4-055 hide peek: the view turns off the rat toward the target (the threat, else the way out), from where the camera
    // really is this step. Move input follows that view. P4-075: `peekFrame` frames the rat's box and the target's whole box
    // (a man standing) off the HUD (the subtitle box too while a line is up, instead of the subtitle tilt); the turn the HUD
    // asks for is eased (`PEEK.shiftTau`), so a line coming up or the man walking under the card never pops the view.
    this.peekYawOff = 0;
    if (this.peekS > 1e-4 && this.peekTarget) {
      const halfV = (this.fov * Math.PI) / 360;
      const halfH = Math.atan(Math.tan(halfV) * this.aspect);
      const ratC = { x: input.feet.x, y: input.feet.y + 0.05, z: input.feet.z };
      const subtitle = this.subtitleOn > 0 || this.subtitleHold > 0;
      const want = peekFrame(s.position, ratC, this.peekTarget, halfH, halfV, { bias: this.peekBiasS, subtitle });
      if (!this.peekShiftOk || this.peekCut) {
        this.peekShift.x = want.shift.x;
        this.peekShift.y = want.shift.y;
        this.peekShiftOk = true;
      } else {
        // P4-075 attempt 2: faster while the eased turn leaves the threat under the HUD and the wanted one clears him (a man
        // walking under the subtitle box was framed a quarter second late).
        const late = this.peekLast !== null && (this.peekLast.hud ?? 0) > 0 && (want.hud ?? 0) < (this.peekLast.hud ?? 0) - 1e-3;
        const tau = late ? PEEK.shiftTauLate : PEEK.shiftTau;
        this.peekShift.x = approach(this.peekShift.x, want.shift.x, step, tau);
        this.peekShift.y = approach(this.peekShift.y, want.shift.y, step, tau);
      }
      const v = peekFrame(s.position, ratC, this.peekTarget, halfH, halfV, { bias: this.peekBiasS, subtitle, shift: this.peekShift });
      this.peekLast = v;
      const k = this.peekS;
      const baseY = this.euler.y;
      this.euler.y = baseY + wrapAngle(v.yaw - baseY) * k;
      this.peekYawOff = wrapAngle(this.euler.y - (this.sYaw + Math.PI));
      this.euler.x += (v.pitch - this.euler.x) * k;
    } else this.peekShiftOk = false;
    s.quaternion.setFromEuler(this.euler);
    // Feet anchoring (see CAMERA.anchor): the rat's footprint (the verify rectangle is its 9 x 23 cm box, tail included) must stay in the
    // lower middle. The lowest of a ring of points around the feet decides, so it holds whichever way the rat faces.
    // P2B-101: the ring and the framing guard's box sit on the drawn body, which the nose stop holds back from the feet
    // toward the camera (P2-150, up to 15 cm with the snout in a corner): on the feet, a rat nosing a corner left its tail
    // end under the subtitle box (camera_den, camden_corner_weighty).
    const bodyBack = input.facing !== undefined ? Math.max(0, input.bodyBack ?? 0) : 0;
    const body = bodyBack > 0 ? this.bodyV.set(input.feet.x - Math.sin(input.facing as number) * bodyBack, input.feet.y, input.feet.z - Math.cos(input.facing as number) * bodyBack) : input.feet;
    {
      const a = CAMERA.anchor;
      const limit = this.subtitleHold > 0 ? a.withSubtitle : a.always;
      this.anchorQ.copy(s.quaternion).invert();
      const th = Math.tan((this.fov * Math.PI) / 360);
      let below = -Infinity;
      for (let k = 0; k < 8; k++) {
        const ang = (k / 8) * Math.PI * 2;
        this.anchorV.set(body.x + Math.cos(ang) * a.ring, body.y, body.z + Math.sin(ang) * a.ring).sub(s.position).applyQuaternion(this.anchorQ);
        const depth = -this.anchorV.z;
        if (depth > 0.01) below = Math.max(below, Math.atan2(-this.anchorV.y, depth));
      }
      const target = Math.atan(limit * th);
      // A ledge drop frames the rat from behind and above on purpose: the ring nearest the camera is right under it there,
      // and anchoring it would tip the view straight down (the framing guard still keeps the rat's box in the band).
      // P4-075: none under the hide peek's view (it places the rat's box itself; the tilt pitched M09's view at the floor).
      const want = (below > target ? Math.min(a.maxTilt, below - target) : 0) * (1 - this.dropS) * (1 - this.peekS);
      // In the air (and while the jump headroom eases back after the touch down) the tilt only grows (a fall past an edge), it
      // never eases out: a jump on flat ground leaves the horizon still.
      if (!(m && (!m.supported || this.apexS > 1e-4) && want < this.anchorS && this.dropS < 0.5)) this.anchorS = approach(this.anchorS, want, step, want > this.anchorS ? a.tauIn : a.tauOut);
      if (this.anchorS > 1e-4) {
        this.euler.x -= this.anchorS;
        s.quaternion.setFromEuler(this.euler);
      }
    }
    // Framing guard (see CAMERA.guard): two passes, the box centre is not exactly linear in the tilt.
    if (!this.shot && input.facing !== undefined && hide < 0.02 && sq < 0.05) {
      const g = CAMERA.guard;
      this.guardS = approach(this.guardS, 0, step, g.tauOut);
      const th = Math.tan((this.fov * Math.PI) / 360);
      // A ledge drop narrows the band (`CAMERA.drop.band`): seen from above and close, the whole rat stays in frame.
      const lim = Math.atan((g.band + (CAMERA.drop.band - g.band) * this.dropS) * th);
      const baseX = this.euler.x;
      for (let pass = 0; pass < 2; pass++) {
        this.euler.x = baseX + this.guardS;
        s.quaternion.setFromEuler(this.euler);
        const c = this.ratCentreNdc(s.position, s.quaternion, body, input.facing, th);
        if (c === null) break;
        const ang = Math.atan(c * th);
        if (ang > lim) this.guardS += ang - lim;
        else if (ang < -lim) this.guardS += ang + lim;
        else break;
        this.guardS = Math.min(g.maxTilt, Math.max(-g.maxTilt, this.guardS));
      }
      this.euler.x = baseX + this.guardS;
      s.quaternion.setFromEuler(this.euler);
      // P2-136: in the air the curled tail tip stays in frame too (only ever tips the view up).
      if (input.tail && m && !m.supported && this.dropS < 0.5) {
        this.anchorQ.copy(s.quaternion).invert();
        const t = input.tail;
        const v = this.guardV.set(input.feet.x + t.x - s.position.x, input.feet.y + t.y - s.position.y, input.feet.z + t.z - s.position.z).applyQuaternion(this.anchorQ);
        if (-v.z > 0.01) {
          const over = Math.atan(v.y / -v.z) - Math.atan(g.tailEdge * th);
          if (over > 0) {
            this.guardS = Math.min(g.maxTilt, this.guardS + over);
            this.euler.x = baseX + this.guardS;
            s.quaternion.setFromEuler(this.euler);
          }
        }
      }
    } else {
      this.guardS = approach(this.guardS, 0, step, CAMERA.guard.tauOut);
      if (Math.abs(this.guardS) > 1e-4 && !this.shot) {
        this.euler.x += this.guardS;
        s.quaternion.setFromEuler(this.euler);
      }
    }
    // P7-364 swing guard (CAMERA.swingCam): the hanging rat itself (not the framed point between it and the arc's bottom)
    // stays inside the band on both axes.
    {
      const Sw = CAMERA.swingCam;
      const swIn = input.swing && input.swing.pts.length > 0 && !this.shot && hide < 0.02 && sq < 0.05 ? input.swing : null;
      this.swingTurn = this.fresh ? 0 : approach(this.swingTurn, 0, step, Sw.tauOut);
      this.swingTilt = this.fresh ? 0 : approach(this.swingTilt, 0, step, Sw.tauOut);
      if (!swIn) {
        if (Math.abs(this.swingTurn) < 1e-4) this.swingTurn = 0;
        if (Math.abs(this.swingTilt) < 1e-4) this.swingTilt = 0;
      }
      const baseX = this.euler.x;
      const baseY = this.euler.y;
      if (swIn) {
        const tv = Math.tan((this.fov * Math.PI) / 360);
        const th = tv * this.aspect;
        for (let pass = 0; pass < 3; pass++) {
          this.euler.x = baseX + this.swingTilt;
          this.euler.y = baseY + this.swingTurn;
          s.quaternion.setFromEuler(this.euler);
          const b = this.swingBox(s.position, s.quaternion, swIn.pts, Sw.r, th, tv);
          if (!b) break;
          const fix = (lo: number, hi: number, t: number): number => {
            const lim = Math.atan(Sw.band * t);
            const a0 = Math.atan(lo * t);
            const a1 = Math.atan(hi * t);
            if (a1 - a0 > 2 * lim) return (a0 + a1) / 2;
            if (a1 > lim) return a1 - lim;
            if (a0 < -lim) return a0 + lim;
            return 0;
          };
          const dx = fix(b[0], b[2], th);
          const dy = fix(b[1], b[3], tv);
          if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4) break;
          // Right of the band: the view turns right (euler y down); above it: the view tilts up (euler x up).
          this.swingTurn = Math.min(Sw.max, Math.max(-Sw.max, this.swingTurn - dx));
          this.swingTilt = Math.min(Sw.max, Math.max(-Sw.max, this.swingTilt + dy));
        }
      }
      if (this.swingTurn !== 0 || this.swingTilt !== 0) {
        this.euler.x = baseX + this.swingTilt;
        this.euler.y = baseY + this.swingTurn;
        s.quaternion.setFromEuler(this.euler);
      }
    }
    // A ledge drop looks no steeper than `drop.minView` (rad) while the rat stays inside `drop.floorBand` (P2-132:
    // the extra lead along the fall would otherwise tip the view further down); a camera lifted almost straight over a rat
    // at the foot of a wall still tips down as far as the band needs.
    if (this.dropS > 0.01 && this.euler.x < CAMERA.drop.minView && !this.shot) {
      const want = this.euler.x;
      this.euler.x += (CAMERA.drop.minView - this.euler.x) * this.dropS;
      s.quaternion.setFromEuler(this.euler);
      if (input.facing !== undefined) {
        const th = Math.tan((this.fov * Math.PI) / 360);
        const lim = Math.atan(CAMERA.drop.floorBand * th);
        for (let pass = 0; pass < 2; pass++) {
          const c = this.ratCentreNdc(s.position, s.quaternion, body, input.facing, th);
          if (c === null) break;
          const ang = Math.atan(c * th);
          if (ang >= -lim) break;
          this.euler.x = Math.max(want, this.euler.x + ang + lim);
          s.quaternion.setFromEuler(this.euler);
        }
      }
    }
    // Ledge overlook (CAMERA.overlook): never steeper than `maxView`, whatever the lift, the anchoring or the guard want.
    // P2-168: also with the back to a wall on plain floor (`backOn`, weight `backS`).
    if ((this.backOn || this.backS > 0) && !this.shot) {
      // On: the cap at once (a camera that was already top down when the state began, a teleport onto the ledge); easing out: blended.
      const lim = this.backOn ? CAMERA.overlook.maxView : -Math.PI / 2 + (CAMERA.overlook.maxView + Math.PI / 2) * this.backS;
      if (this.euler.x < lim) {
        this.euler.x = lim;
        s.quaternion.setFromEuler(this.euler);
        // P7-231: a camera the player turned into a wall (high over a rat in a corner) is never held at the cap with the rat
        // sinking off the bottom: the view tips down past the cap just as far as the feet ring needs to stay inside the
        // anchoring limit. Without look input the cap holds while the back to a wall swing takes the camera to the side.
        if (!wallCamDebug.old && this.owned && input.facing !== undefined && hide < 0.02 && sq < 0.05) {
          const a = CAMERA.anchor;
          const th = Math.tan((this.fov * Math.PI) / 360);
          this.anchorQ.copy(s.quaternion).invert();
          let below = -Infinity;
          for (let k = 0; k < 8; k++) {
            const ang = (k / 8) * Math.PI * 2;
            this.anchorV.set(body.x + Math.cos(ang) * a.ring, body.y, body.z + Math.sin(ang) * a.ring).sub(s.position).applyQuaternion(this.anchorQ);
            const depth = -this.anchorV.z;
            if (depth > 0.01) below = Math.max(below, Math.atan2(-this.anchorV.y, depth));
          }
          const target = Math.atan((this.subtitleHold > 0 ? a.withSubtitle : a.always) * th);
          if (below > target) {
            this.euler.x -= Math.min(a.maxTilt, below - target);
            s.quaternion.setFromEuler(this.euler);
          }
        }
      }
    }
    // P7-271 tip out (CAMERA.tipOut): the view pitch rises toward `view` while the rat's drawn body box stays above `bottom`
    // (three passes: a point's angle below the axis moves about one for one with the pitch). Never below the pitch it had.
    this.tipBy = 0;
    if (this.tipS > 1e-4 && input.facing !== undefined && !this.shot) {
      const T = CAMERA.tipOut;
      const th = Math.tan((this.fov * Math.PI) / 360);
      const p0 = this.euler.x;
      const edge = Math.atan(T.bottom * th);
      let goal = Math.max(p0, T.view);
      for (let pass = 0; pass < 3 && goal > p0; pass++) {
        this.euler.x = goal;
        s.quaternion.setFromEuler(this.euler);
        const lo = this.ratBoxLow(s.position, s.quaternion, body, input.facing, th);
        if (lo === null) {
          goal = p0;
          break;
        }
        const ang = Math.atan(-lo * th);
        if (ang <= edge + 1e-4) break;
        goal = Math.max(p0, goal - (ang - edge));
      }
      this.euler.x = p0 + (goal - p0) * this.tipS;
      this.tipBy = this.euler.x - p0;
      s.quaternion.setFromEuler(this.euler);
      this.tipLow = this.ratBoxLow(s.position, s.quaternion, body, input.facing, th) ?? -9;
    }
    // P7-203 hook aim (CAMERA.hookAim): the view tilts up to show the hook the line aims at, keeping the rat's box in frame
    // (three passes, as the tip out). The tilt is eased; off the aim it eases back to none.
    {
      const A = CAMERA.hookAim;
      let want = 0;
      if (input.aim && input.facing !== undefined && !this.shot && !bossIn && hide < 0.02 && sq < 0.05) {
        const th = Math.tan((this.fov * Math.PI) / 360);
        const p0 = this.euler.x;
        this.anchorQ.copy(s.quaternion).invert();
        const v = this.guardV.set(input.aim.x - s.position.x, input.aim.y - s.position.y, input.aim.z - s.position.z).applyQuaternion(this.anchorQ);
        if (-v.z > 0.05) {
          const over = Math.atan2(v.y, -v.z) - Math.atan(A.top * th);
          if (over > 0) {
            const edge = Math.atan((this.subtitleHold > 0 ? CAMERA.anchor.withSubtitle : A.bottom) * th);
            want = Math.min(A.max, over);
            for (let pass = 0; pass < 3 && want > 0; pass++) {
              this.euler.x = p0 + want;
              s.quaternion.setFromEuler(this.euler);
              const lo = this.ratBoxLow(s.position, s.quaternion, body, input.facing, th);
              if (lo === null) {
                want = 0;
                break;
              }
              const ang = Math.atan(-lo * th);
              if (ang <= edge + 1e-4) break;
              want = Math.max(0, want - (ang - edge));
            }
            this.euler.x = p0;
            s.quaternion.setFromEuler(this.euler);
          }
        }
      }
      this.aimWant = want;
      this.aimS = this.fresh ? want : approach(this.aimS, want, step, A.tau);
      if (want === 0 && this.aimS < 1e-4) this.aimS = 0;
      if (this.aimS > 0) {
        this.euler.x += this.aimS;
        s.quaternion.setFromEuler(this.euler);
      }
    }
    s.guard = this.guardS;
    // Drop landing calm (CAMERA.drop): from the touch down until the drop framing has faded (and until the view has caught
    // up), the view pitch moves at most `pitchRate` rad/s, eased over the last `pitchTau` s. Look input is never slowed.
    {
      const D = CAMERA.drop;
      const target = this.euler.x;
      if ((calm || this.calmTrail) && Number.isFinite(this.viewS) && !this.fresh && !this.shot && this.follow.lookIdle >= D.calmLook) {
        const diff = target - this.viewS;
        const d = Math.min(Math.abs(diff) * (1 - Math.exp(-step / D.pitchTau)), D.pitchRate * step);
        this.euler.x = Math.abs(diff) <= 1e-4 ? target : this.viewS + Math.sign(diff) * d;
        this.calmTrail = Math.abs(target - this.euler.x) > 1e-3;
        s.quaternion.setFromEuler(this.euler);
      } else this.calmTrail = false;
      this.viewS = this.euler.x;
    }
    s.drop = this.dropS;
    s.anchor = this.anchorS;
    // P5-029: the boss framing's view turn (bossCam.ts), judged from where the camera really is this step and eased in and
    // out (`BOSS_CAM.viewTau`). Look input wins: none while the player looked within `afterLook` s.
    this.bossYawOff = 0;
    if (bossIn || this.bossDy !== 0 || this.bossDp !== 0) {
      let wy = 0;
      let wp = 0;
      if (bossIn && this.bossSubs.length > 0 && this.sinceLook > BOSS_CAM.afterLook) {
        const tanV = Math.tan((this.fov * Math.PI) / 360);
        // Movers are judged a little ahead (`BOSS_CAM.viewLead`, their eased velocity): the eased turn then keeps up with a
        // charge crossing the frame.
        const led = [
          ...this.bossSubs,
          ...this.bossSubs.flatMap((b) => {
            const v = this.bossVel.get(b.id);
            if (!v || b.id === 'haru' || Math.hypot(v.vx, v.vz) < 0.5) return [];
            return [{ ...b, id: `${b.id}+`, x: b.x + v.vx * BOSS_CAM.viewLead, z: b.z + v.vz * BOSS_CAM.viewLead, w: b.w * 0.5, must: false, hud: false }];
          }),
        ];
        // P5-033: with a line up, Haru and Gonzo keep above the subtitle box too.
        const fit = fitBossView(s.position, this.euler.y, this.euler.x, led, tanV * this.aspect, tanV, { prefer: { dy: this.bossDy, dp: this.bossDp }, hud: this.bossHudNow() });
        wy = fit.dy;
        wp = fit.dp;
        const r = (v: number): number => Math.round(v * 1000) / 1000;
        this.bossLast = { out: fit.out.slice(0, this.bossSubs.length).map(r), hud: fit.hud.slice(0, this.bossSubs.length).map(r), ids: this.bossSubs.map((b) => `${b.id}@${r(b.x)},${r(b.z)}`) };
      }
      // Faster while something is out of the frame at the turn it has (the base view moved on: a new plan's swing).
      let tau: number = BOSS_CAM.viewTau;
      if (bossIn && this.bossSubs.length > 0 && (wy !== this.bossDy || wp !== this.bossDp)) {
        const tanV = Math.tan((this.fov * Math.PI) / 360);
        const tanH = tanV * this.aspect;
        if (this.bossSubs.some((b) => outside(subjectBox(s.position, this.euler.y + this.bossDy, this.euler.x + this.bossDp, b, tanH, tanV), BOSS_CAM.viewBox) > 0)) tau = BOSS_CAM.viewTauOut;
      }
      const k = this.fresh ? 1 : 1 - Math.exp(-step / tau);
      // P5-098: the eased turn moves at most `BOSS_CAM.turnRate` rad/s (a new plan's swing whipped the view 0.17 rad a step).
      const cap = this.fresh ? Infinity : BOSS_CAM.turnRate * step;
      // P7-392: its pitch catches a subject out of the frame faster (`turnRateOut`; the view's pitch cap below still holds).
      const capP = this.fresh ? Infinity : (tau === BOSS_CAM.viewTauOut && !bossCamDebug.raw ? BOSS_CAM.turnRateOut : BOSS_CAM.turnRate) * step;
      this.bossDy += Math.max(-cap, Math.min(cap, (wy - this.bossDy) * k));
      this.bossDp += Math.max(-capP, Math.min(capP, (wp - this.bossDp) * k));
      // P7-392: the view's pitch moves at most `BOSS_CAM.pitchRate` a step whatever the orbit does under it: a bump over an
      // edge (CAMERA.armRate.bump, up to 0.1 rad of elevation in one step) tips the look at the pivot down as far, on top of
      // the eased turn (valve B in gonzo_cam's phase 3 pitched 0.159 rad in a step). The turn takes the rest and eases it out.
      if (bossIn && !this.fresh && !bossCamDebug.raw && Number.isFinite(this.bossViewPitch)) {
        const lim = BOSS_CAM.pitchRate * step;
        const d = this.euler.x + this.bossDp - this.bossViewPitch;
        if (Math.abs(d) > lim) this.bossDp -= d - Math.sign(d) * lim;
      }
      // Haru never leaves the frame while the turn eases: his centre is held inside `BOSS_CAM.haruEdge` at once (he moves
      // continuously, so this tracks him, it never cuts).
      const haru = bossIn ? this.bossSubs[0] : undefined;
      if (haru) {
        const tanV = Math.tan((this.fov * Math.PI) / 360);
        const tanH = tanV * this.aspect;
        const L = BOSS_CAM.haruEdge;
        // P6-033: a fight may hold him higher off the bottom edge than the top (`haruLow`): a line's box comes up over a rat kept low for a far boss.
        const low = bossIn?.haruLow ?? L;
        const at = (dy: number, dp: number): { x: number; y: number } | null => {
          const b = subjectBox(s.position, this.euler.y + dy, this.euler.x + dp, haru, tanH, tanV);
          return b ? { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 } : null;
        };
        for (let pass = 0; pass < 2; pass++) {
          const c = at(this.bossDy, this.bossDp);
          if (!c || (Math.abs(c.x) <= L && c.y <= L && c.y >= -low)) break;
          if (Math.abs(c.x) > L) {
            const c1 = at(this.bossDy + 0.01, this.bossDp);
            const d = c1 ? (c1.x - c.x) / 0.01 : 0;
            if (Math.abs(d) > 1e-3) this.bossDy += (Math.sign(c.x) * L - c.x) / d;
          }
          if (c.y > L || c.y < -low) {
            const c1 = at(this.bossDy, this.bossDp + 0.01);
            const d = c1 ? (c1.y - c.y) / 0.01 : 0;
            if (Math.abs(d) > 1e-3) this.bossDp += ((c.y > 0 ? L : -low) - c.y) / d;
          }
        }
      }
      if (!bossIn && Math.abs(this.bossDy) < 1e-4 && Math.abs(this.bossDp) < 1e-4) this.bossDy = this.bossDp = 0;
      // P5-099 the boss lens: a subject whose centre sits past `BOSS_CAM.wideBox` NDC at the lens without it (a plan's swing
      // or arm still easing in, a ceiling cutting the arm) widens the lens at once, up to the 68 degree cap; it eases back
      // slowly. No new view and no move: the camera only sees a little wider while the orbit catches up.
      {
        let want = 0;
        if (bossIn && this.bossSubs.length > 0) {
          const tanV = Math.tan((this.bossFov0 * Math.PI) / 360);
          const tanH = tanV * this.aspect;
          let need = 0;
          for (const b of this.bossSubs) {
            const bx = subjectBox(s.position, this.euler.y + this.bossDy, this.euler.x + this.bossDp, { ...b, r: 0 }, tanH, tanV);
            if (bx) need = Math.max(need, Math.abs(bx.x0), Math.abs(bx.y0));
          }
          if (need > BOSS_CAM.wideBox) want = (Math.atan(tanV * (need / BOSS_CAM.wideBox)) * 360) / Math.PI - this.bossFov0;
          want = Math.min(want, Math.max(0, CAMERA.fov.sprint - this.bossFov0));
        }
        this.bossWide = this.fresh ? want : approach(this.bossWide, want, step, want > this.bossWide ? BOSS_CAM.wideIn : BOSS_CAM.wideOut);
        if (this.bossWide < 1e-3) this.bossWide = 0;
      }
      this.euler.y += this.bossDy;
      this.euler.x += this.bossDp;
      s.quaternion.setFromEuler(this.euler);
      this.bossYawOff = this.bossDy;
    }
    this.bossViewPitch = bossIn ? this.euler.x : Number.NaN;
    const shotAim = this.shot?.lookAt;
    this.shotW = approach(this.shotW, shotAim ? Math.min(1, Math.max(0, this.shot?.weight ?? 1)) : 0, step, !shotAim && this.shotOut ? this.shotOutTau : CAMERA.tau.shot);
    // P7-178: an `easeOut` shot that was cleared keeps turning the view back from its aim while the weight falls.
    if (!shotAim && this.shotW <= 1e-3) this.shotOut = null;
    const la = shotAim ?? this.shotOut;
    if (la && this.shotW > 1e-3) {
      this.aimM.lookAt(s.position, new THREE.Vector3(la[0], la[1], la[2]), THREE.Object3D.DEFAULT_UP);
      this.aimQ.setFromRotationMatrix(this.aimM);
      s.quaternion.slerp(this.aimQ, this.shotW);
    }

    s.fov = this.fov;
    s.length = this.length;
    s.desired = desired;
    s.lift = this.lift;
    s.near = radius === CAMERA.tight.radius ? CAMERA.tight.near : CAMERA.near;
    s.through = through;
    s.tunnel = sq;
    // P5-098: the boss framing's no snap record (a settle starts it again).
    this.trailClear = clear;
    this.trailDesired = desired;
    if (this.bossS > 0.02 && !this.fresh && !this.peekCut) this.recordBossSnap(s.position, s.quaternion, s.fov, input.feet);
    else this.bossSnapPrev = null;
    // P4-055: a peek cut is a cut (no blend from the last step's frame).
    if (this.fresh || this.peekCut) {
      this.peekCut = false;
      this.prev.position.copy(s.position);
      this.prev.quaternion.copy(s.quaternion);
      this.prev.fov = s.fov;
      this.fresh = false;
    }
    return s;
  }

  private recordBossSnap(pos: THREE.Vector3, q: THREE.Quaternion, fov: number, feet: { x: number; y: number; z: number }): void {
    const e = this.snapEuler.setFromQuaternion(q, 'YXZ');
    const tanV = Math.tan((fov * Math.PI) / 360);
    const b = subjectBox(pos, e.y, e.x, { x: feet.x, y: feet.y + BOSS_CAM.haruY, z: feet.z, r: 0 }, tanV * this.aspect, tanV);
    const cur = { yaw: e.y, pitch: e.x, x: pos.x, y: pos.y, z: pos.z, nx: b ? (b.x0 + b.x1) / 2 : 0, ny: b ? (b.y0 + b.y1) / 2 : 0 };
    const p = this.bossSnapPrev;
    this.bossSnapPrev = cur;
    if (!p) return;
    const S = this.bossSnap;
    S.steps++;
    const mv = Math.hypot(cur.x - p.x, cur.y - p.y, cur.z - p.z);
    const dp = cur.pitch - p.pitch;
    const st = [this.length, this.lift, this.dropS, this.bossDy, this.bossDp, this.pivot.x, this.pivot.y, this.pivot.z, feet.y, this.bossWide, this.sYaw, this.sPitch];
    if ((mv > 0.08 || Math.abs(dp) > 0.05) && (mv > S.cam || Math.abs(dp) > S.pitch)) {
      const r = (v: number): number => Math.round(v * 1000) / 1000;
      const f = (a: number[]): string => `arm ${r(a[0] ?? 0)} lift ${r(a[1] ?? 0)} drop ${r(a[2] ?? 0)} turn ${r(a[3] ?? 0)},${r(a[4] ?? 0)} pivot ${a.slice(5, 8).map(r).join(',')} feet y ${r(a[8] ?? 0)} wide ${r(a[9] ?? 0)} orbit ${r(a[10] ?? 0)},${r(a[11] ?? 0)}`;
      S.why = `${r(mv)} m ${r(dp)} rad: ${f(this.bossSnapState)} -> ${f(st)}; trail ${this.trailText()}`;
    }
    // P6-061: the trail (numbers only; formatted when a step sets `why`).
    const tr = this.bossTrail[this.bossTrailAt % 8] ?? (this.bossTrail[this.bossTrailAt % 8] = new Array<number>(17).fill(0));
    tr[0] = cur.x;
    tr[1] = cur.y;
    tr[2] = cur.z;
    tr[3] = this.length;
    tr[4] = this.trailClear;
    tr[5] = this.trailDesired;
    tr[6] = this.state.through ? 1 : 0;
    tr[7] = this.armHeld ? 1 : 0;
    tr[8] = this.bossHeld;
    tr[9] = this.bossSwingHeld;
    tr[10] = this.lift;
    tr[11] = this.sYaw;
    tr[12] = this.sPitch;
    tr[13] = this.pivot.y;
    tr[14] = 1;
    tr[15] = feet.x;
    tr[16] = feet.z;
    this.bossTrailAt++;
    this.bossSnapState = st;
    S.yaw = Math.max(S.yaw, Math.abs(wrapAngle(cur.yaw - p.yaw)));
    S.pitch = Math.max(S.pitch, Math.abs(dp));
    S.cam = Math.max(S.cam, mv);
    if (b) S.ndc = Math.max(S.ndc, Math.hypot(cur.nx - p.nx, cur.ny - p.ny));
  }

  private trailText(): string {
    const r = (v: number): number => Math.round(v * 1000) / 1000;
    const out: string[] = [];
    for (let i = 0; i < 8; i++) {
      const t = this.bossTrail[(this.bossTrailAt + i) % 8];
      if (!t || t[14] !== 1) continue;
      out.push(`cam ${r(t[0] ?? 0)},${r(t[1] ?? 0)},${r(t[2] ?? 0)} arm ${r(t[3] ?? 0)} clear ${r(t[4] ?? 0)} want ${r(t[5] ?? 0)} thr ${t[6]} held ${t[7]} mv ${t[8]} sw ${t[9]} lift ${r(t[10] ?? 0)} orbit ${r(t[11] ?? 0)},${r(t[12] ?? 0)} piv ${r(t[13] ?? 0)} feet ${r(t[15] ?? 0)},${r(t[16] ?? 0)}`);
    }
    return out.join(' / ');
  }

  /** P5-098 probe: the no snap record's maxima since the last take (per sim step), then a fresh record. */
  takeBossSnap(): { steps: number; yaw: number; pitch: number; cam: number; ndc: number; why: string } {
    const r = (v: number): number => Math.round(v * 10000) / 10000;
    const S = this.bossSnap;
    const out = { steps: S.steps, yaw: r(S.yaw), pitch: r(S.pitch), cam: r(S.cam), ndc: r(S.ndc), why: S.why };
    this.bossSnap = { steps: 0, yaw: 0, pitch: 0, cam: 0, ndc: 0, why: '' };
    return out;
  }

  /**
   * The pivot along a dropping rat's fall still to come (P2-092): the time to the ground under it (a sphere cast straight
   * down, again under the landing spot in case that is lower), the horizontal speed carried, gravity `CAMERA.drop.gravity`;
   * points at `CAMERA.drop.path` fractions of that time, the last on the landing. Writes `fallPts`; returns how many (0
   * with no ground within 10 m).
   */
  private fallPath(feet: { x: number; y: number; z: number }, m: NonNullable<CameraFrameInput['motion']>, yOff: number): number {
    const r = 0.02;
    const g = CAMERA.drop.gravity;
    const groundBelow = (x: number, z: number): number | null => {
      const d = this.probe.castSphere({ x, y: feet.y + r + 0.005, z }, { x: 0, y: -1, z: 0 }, 10, r);
      return d === null ? null : feet.y - Math.max(0, d - 0.005);
    };
    const tFor = (gy: number): number => {
      const h = Math.max(0, feet.y - gy);
      return (m.vy + Math.sqrt(Math.max(0, m.vy * m.vy + 2 * g * h))) / g;
    };
    const g0 = groundBelow(feet.x, feet.z);
    if (g0 === null) return 0;
    let t = tFor(g0);
    const g1 = groundBelow(feet.x + m.vx * t, feet.z + m.vz * t);
    const gy = g1 === null ? g0 : Math.min(g0, g1);
    t = tFor(gy);
    const fr = CAMERA.drop.path;
    for (let i = 0; i < fr.length; i++) {
      const tt = t * (fr[i] as number);
      const y = Math.max(gy, feet.y + m.vy * tt - 0.5 * g * tt * tt);
      (this.fallPts[i] as THREE.Vector3).set(feet.x + m.vx * tt, y + yOff, feet.z + m.vz * tt);
    }
    return fr.length;
  }

  /**
   * Deadzone anticipation (P2-059): in the air, moving, when the low pivot would run into something ahead that the rat is
   * above (the box or counter it is jumping onto), the base rises in time to pass over its top, so the pivot neither goes
   * into it nor pops up as the rat crosses the edge. Returns the base for this step.
   */
  private riseOver(step: number, feet: { x: number; y: number; z: number }, m: NonNullable<CameraFrameInput['motion']>, baseY: number, yOff: number): number {
    const sp = Math.hypot(m.vx, m.vz);
    const py = baseY + yOff;
    // How high the rat's pivot gets on this jump (rising gravity of a held jump: an upper bound).
    const topY = feet.y + yOff + (m.vy > 0 ? (m.vy * m.vy) / (2 * CAMERA.riseGravity) : 0);
    if (sp < 0.3 || topY <= py + 1e-3) return baseY;
    const r = CAMERA.probeRadius;
    const dir = { x: m.vx / sp, y: 0, z: m.vz / sp };
    this.pivot.set(feet.x, py, feet.z);
    const hit = this.probe.castSphere(this.pivot, dir, sp * CAMERA.riseLook + 0.05, r);
    if (hit === null) return baseY;
    // The top of what is ahead: a sphere dropped from the top of the jump just past the face.
    this.pivot.set(feet.x + dir.x * (hit + r + 0.02), topY, feet.z + dir.z * (hit + r + 0.02));
    // A wall taller than the jump (nothing free over it) is not risen over.
    if (!this.probe.sphereTouchesWorld || this.probe.sphereTouchesWorld(this.pivot, r)) return baseY;
    const down = this.probe.castSphere(this.pivot, { x: 0, y: -1, z: 0 }, topY - py, r);
    if (down === null) return baseY;
    const need = topY - down - yOff;
    if (need <= baseY) return baseY;
    // A steady rise that arrives as the pivot reaches the face (no pop as the rat crosses the edge).
    const left = Math.max(step, hit / sp);
    this.deadzone.base = Math.max(this.deadzone.base, baseY + (need - baseY) * Math.min(1, step / left));
    return this.deadzone.base;
  }

  /**
   * Vertical NDC (-1 bottom, 1 top) of the middle of the rat's screen box for a camera at `pos` turned `q` (the same 8
   * corners `RegionRuntime.ratScreen` projects), or null when a corner is behind the camera.
   */
  private ratCentreNdc(pos: THREE.Vector3, q: THREE.Quaternion, feet: { x: number; y: number; z: number }, facing: number, th: number): number | null {
    this.anchorQ.copy(q).invert();
    const sin = Math.sin(facing);
    const cos = Math.cos(facing);
    let lo = Infinity;
    let hi = -Infinity;
    for (const lx of [-0.045, 0.045]) for (const ly of [0, 0.12]) for (const lz of [-0.13, 0.1]) {
      const v = this.guardV.set(feet.x + lx * cos + lz * sin - pos.x, feet.y + ly - pos.y, feet.z - lx * sin + lz * cos - pos.z).applyQuaternion(this.anchorQ);
      if (-v.z < 0.01) return null;
      const y = v.y / -v.z / th;
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    return (lo + hi) / 2;
  }

  /**
   * P7-364: the screen box (NDC x0, y0, x1, y1) of `pts` each grown to a cube of half size `r`, for a view at `pos`, `q`
   * (`th`, `tv` the tangents of the half lens across and up), or null when a corner is behind the lens.
   */
  private swingBox(pos: THREE.Vector3, q: THREE.Quaternion, pts: ReadonlyArray<{ x: number; y: number; z: number }>, r: number, th: number, tv: number): [number, number, number, number] | null {
    this.anchorQ.copy(q).invert();
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of pts)
      for (const ox of [-r, r])
        for (const oy of [-r, r])
          for (const oz of [-r, r]) {
            const v = this.guardV.set(p.x + ox - pos.x, p.y + oy - pos.y, p.z + oz - pos.z).applyQuaternion(this.anchorQ);
            if (-v.z < 0.01) return null;
            const x = v.x / -v.z / th;
            const y = v.y / -v.z / tv;
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
            y0 = Math.min(y0, y);
            y1 = Math.max(y1, y);
          }
    return [x0, y0, x1, y1];
  }

  /** P7-271: the lowest NDC y of the drawn body box (`CAMERA.tipOut.box`, no tail), or null with a corner behind the lens. */
  private ratBoxLow(pos: THREE.Vector3, q: THREE.Quaternion, feet: { x: number; y: number; z: number }, facing: number, th: number): number | null {
    this.anchorQ.copy(q).invert();
    const sin = Math.sin(facing);
    const cos = Math.cos(facing);
    const [hw, h, back, front] = CAMERA.tipOut.box;
    let lo = Infinity;
    for (const lx of [-hw, hw]) for (const ly of [0, h]) for (const lz of [back, front]) {
      const v = this.guardV.set(feet.x + lx * cos + lz * sin - pos.x, feet.y + ly - pos.y, feet.z - lx * sin + lz * cos - pos.z).applyQuaternion(this.anchorQ);
      if (-v.z < 0.01) return null;
      lo = Math.min(lo, v.y / -v.z / th);
    }
    return lo;
  }

  /**
   * Wall hugging framing (CAMERA.wallSwing, P2-108). `cramped`: the best lift left the arm short or steep this step (a rat
   * pressed against a wall with the camera on the wall side), or a landed ledge drop has no room. Then, while the rat
   * moves, a target yaw is picked once (the nearest direction, in steps of PI/8, whose arm is clear `ahead` times further than wanted at the
   * normal pitch, so it stays clear while the rat goes on toward the wall; else just clear) and the yaw turns to it at
   * `minRate` to `rate` rad/s, eased with `tau`, never a snap. Never in a hide spot, squeeze, tunnel, cutscene or rear up,
   * with Camera follow Off, or within `idle` s of look input (look input always wins and drops the target); in a ledge drop
   * only once the rat has landed.
   */
  /** P4-055 attempt 3: seconds to the next wall face judgement (CAMERA.faceSwing), and the last share judged (probe). */
  private faceAge = 0;
  faceNow = 0;
  /** P4-076: the last near wall share judged by the idle swing (`wallShare`, probe). */
  wallNow = 0;
  /** P4-076: the idle swing's lift (rad) over a still rat in a corner (`CAMERA.faceSwing.lifts`); any move or look drops it. */
  private faceLift = 0;
  private readonly fwdV = new THREE.Vector3();

  /**
   * P4-076 probe: the near wall (`wallShare`: faces within the rat's distance plus `PEEK.wallNear`) and near face shares of a
   * view from `cam` along `dir` (unit, world), the rat's feet at `feet`. What a verifier calls "the frame is wall".
   */
  viewShares(cam: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, feet: { x: number; y: number; z: number }): { wall: number; face: number; area: number; fore: number } {
    const yaw = Math.atan2(-dir.x, -dir.z);
    const pitch = Math.asin(Math.max(-1, Math.min(1, dir.y)));
    const halfV = (this.fov * Math.PI) / 360;
    const halfH = Math.atan(Math.tan(halfV) * this.aspect);
    const rat = { x: feet.x, y: feet.y + 0.05, z: feet.z };
    return {
      wall: wallShare(this.peekWorld, cam, yaw, pitch, rat, feet.y, halfH, halfV),
      face: faceShare(this.peekWorld, cam, yaw, pitch, rat, feet.y, halfH, halfV),
      area: wallArea(this.peekWorld, cam, yaw, pitch, rat, feet.y, halfH, halfV),
      // The foreground: faces closer than the rat (what hems the view in: the cabinet face beside the lens).
      fore: wallArea(this.peekWorld, cam, yaw, pitch, rat, feet.y, halfH, halfV, 0),
    };
  }
  /** P4-076 probe: the yaws the last idle swing judged (`[yaw, face, wall, cost]`) and why it stopped short. */
  faceTrace: { why: string; yaws: number[][] } = { why: '', yaws: [] };
  private faceSwing(step: number, arm: number, hide: number, sq: number, tight: number, feet: { x: number; y: number; z: number }, follow: FollowMode): void {
    const F = CAMERA.faceSwing;
    this.faceAge -= step;
    if (this.faceAge > 0) return;
    this.faceAge = F.every;
    this.faceNow = 0;
    this.wallNow = 0;
    const why = (w: string): void => {
      this.faceTrace = { why: w, yaws: [] };
    };
    if (this.shot || this.dialogue || hide > 0.02 || sq > 0.05 || tight > 0.05 || this.rearS > 0.5 || this.dropOn || this.overOn || this.peekW > 0.02) return why('state');
    if (follow === 'off' || this.follow.lookIdle < CAMERA.wallSwing.idle || !this.probe.sphereTouchesWorld) return why('idle');
    // Only in a tight place: something within `nook` m of the rat on two sides at least 135 degrees apart (a corner, a slot,
    // a corridor), not a rat beside one plain wall or a ledge (the sewer channel kept its own view).
    // P4-076: the near wall is judged in a wider nook (`wallNook` m: the counter front beside the rat, the fridge 0.3 m on).
    const hits: number[] = [];
    const wide: number[] = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const d = this.probe.castSphere({ x: feet.x, y: feet.y + 0.05, z: feet.z }, { x: Math.sin(a), y: 0, z: Math.cos(a) }, F.wallNook, 0.02);
      if (d === null) continue;
      wide.push(i);
      if (d <= F.nook) hits.push(i);
    }
    const apartOf = (l: number[]): number => {
      let apart = 0;
      for (const i of l) for (const j of l) apart = Math.max(apart, Math.min(Math.abs(i - j), 8 - Math.abs(i - j)));
      return apart;
    };
    const nook = apartOf(hits) >= 3;
    if (!nook && apartOf(wide) < 3) return why(`open ${wide.join('')}`);
    // (P4-076: the elevation without the idle swing's own lift; the lifts below are judged on top of it.)
    const eAt = (l: number): number => Math.min(CAMERA.maxElevation, Math.max(CAMERA.pitch.min, this.sPitch + Math.max(0, this.lift - this.faceLift) + l));
    const halfV = (this.fov * Math.PI) / 360;
    const halfH = Math.atan(Math.tan(halfV) * this.aspect);
    const rat = { x: feet.x, y: feet.y + 0.05, z: feet.z };
    // P4-076: a view is judged by its near face (a wall the lens runs along) and its near wall (faces round and just behind
    // the rat: the kitchen counter run's corner, the range's side and the counter front filling 85% of the frame).
    const judged: number[][] = [];
    // The drawn view looks higher than straight at the rat (the feet anchoring keeps the rat low in the frame): judge every
    // view with this step's tilt, else a level view of the counters reads as floor.
    const sp = this.state.position;
    this.fwdV.set(0, 0, -1).applyQuaternion(this.state.quaternion);
    // P7-334: not on the first step after a snap (the last frame is the old pose's camera, anywhere in the region).
    const tilt = !this.fresh && sp.lengthSq() > 0 ? Math.max(0, Math.asin(Math.max(-1, Math.min(1, this.fwdV.y))) - lookAngles({ x: sp.x, y: sp.y, z: sp.z }, rat).pitch) : 0;
    const costAt = (yaw: number, lift = this.faceLift): { face: number; wall: number; c: number } | null => {
      const e = eAt(lift);
      const len = this.clearLength(yaw, e, arm, CAMERA.probeRadius);
      if (len < arm * F.clear) return null;
      armDirection(yaw, e, this.dir);
      const cam = { x: this.pivot.x + this.dir.x * len, y: this.pivot.y + this.dir.y * len, z: this.pivot.z + this.dir.z * len };
      const v0 = lookAngles(cam, rat);
      const v = { yaw: v0.yaw, pitch: v0.pitch + tilt };
      const face = faceShare(this.peekWorld, cam, v.yaw, v.pitch, rat, feet.y, halfH, halfV, F.k);
      const wall = wallArea(this.peekWorld, cam, v.yaw, v.pitch, rat, feet.y, halfH, halfV, PEEK.wallNear, F.grid[0], F.grid[1]);
      const c = (nook ? Math.max(0, face - F.from) : 0) + F.wallK * Math.max(0, wall - F.wallFrom);
      judged.push([yaw, lift, face, wall, c].map((x) => Math.round(x * 1000) / 1000));
      return { face, wall, c };
    };
    const now = costAt(this.sYaw);
    if (now === null) return why('arm');
    this.faceNow = now.face;
    this.wallNow = now.wall;
    this.faceTrace = { why: now.c <= 0 ? 'fine' : 'judged', yaws: judged };
    if (now.c <= 0) return;
    let best: number | null = null;
    let bestC = now.c + F.liftCost * this.faceLift - F.gain;
    let bestLift = this.faceLift;
    // The near steps first, then (P4-076) the wide ones: a still rat in a corner gets the view out along the open side.
    for (const k of [...F.steps, ...F.wide]) {
      for (const sgn of [1, -1]) {
        const y = wrapAngle(this.sYaw + sgn * k);
        const f = costAt(y);
        if (f === null) continue;
        const c = f.c + F.cost * k + F.liftCost * this.faceLift;
        if (c < bestC - 1e-6) {
          bestC = c;
          best = y;
        }
      }
    }
    // P4-076: still walled at the best yaw (a corner whose open side the arm cannot reach): look down on the rat from higher.
    const yawAt = best ?? this.sYaw;
    const turn = Math.abs(wrapAngle(yawAt - this.sYaw));
    if (bestC + F.gain > 0) {
      for (const l of F.lifts) {
        if (Math.abs(l - this.faceLift) < 1e-3) continue;
        const f = costAt(yawAt, l);
        if (f === null) continue;
        const c = f.c + F.cost * turn + F.liftCost * l;
        if (c < bestC - 1e-6) {
          bestC = c;
          bestLift = l;
          best = yawAt;
        }
      }
    }
    if (best === null) {
      // Nothing better here: judge again only after `rest` s (a full judgement is about a thousand casts).
      this.faceAge = F.rest;
      return;
    }
    this.faceLift = bestLift;
    if (turn > 1e-3) {
      this.swingTo = best;
      this.swingBack = true;
    }
  }

  /**
   * P4-076: the near wall share (`wallShare`) of the view from the arm at `yaw`, `elev`, `arm` m looking at the rat's feet,
   * or null when the arm is not clear to `clear` of its length.
   */
  private viewWallAt(yaw: number, elev: number, arm: number, clear: number, feet: { x: number; y: number; z: number }): number | null {
    const len = this.clearLength(yaw, elev, arm, CAMERA.probeRadius);
    if (len < arm * clear) return null;
    armDirection(yaw, elev, this.dir);
    const cam = { x: this.pivot.x + this.dir.x * len, y: this.pivot.y + this.dir.y * len, z: this.pivot.z + this.dir.z * len };
    const rat = { x: feet.x, y: feet.y + 0.05, z: feet.z };
    const v = lookAngles(cam, rat);
    const halfV = (this.fov * Math.PI) / 360;
    return wallShare(this.peekWorld, cam, v.yaw, v.pitch, rat, feet.y, Math.atan(Math.tan(halfV) * this.aspect), halfV);
  }

  /** `byView` (P4-076): the rat's feet; the prefer yaws are then judged by their view's near wall share, not in order. */
  private wallSwing(step: number, arm: number, cramped: boolean, hide: number, sq: number, m: CameraFrameInput['motion'], follow: FollowMode, prefer: number[][] | null = null, byView: { x: number; y: number; z: number } | null = null): void {
    const W = CAMERA.wallSwing;
    if (step <= 0) return;
    // P5-029: none in a boss fight (the boss plan picks a yaw whose arm is clear).
    // P7-231: nor while the player owns the yaw (CAMERA.wallPull (1)).
    if (this.shot || hide > 0.02 || sq > 0.05 || this.rearS > 0.5 || (this.dropOn && !m?.supported) || follow === 'off' || this.follow.lookIdle < W.idle || this.bossS > 0.5 || (!wallCamDebug.old && this.owned)) {
      this.swingTo = null;
      this.swingBack = false;
      return;
    }
    // A new target only while the rat moves (like auto follow, the camera keeps still for a rat standing by a wall), or
    // (`prefer`, P2-163) in a ledge overlook, where the only room is to the side: the preferred yaws first (in groups, the
    // longest clear arm of a group wins).
    const sp = m ? Math.hypot(m.vx, m.vz) : 0;
    const fresh = this.swingTo === null;
    if (this.swingTo === null && cramped && prefer && byView) {
      // P4-076: the least walled clear view (a small cost per rad of turn), the first group winning ties.
      const B = CAMERA.backView;
      let bestC = Infinity;
      for (const group of prefer) {
        for (const y of group) {
          const wall = this.viewWallAt(y, this.sPitch, arm * W.ahead, W.clear, byView);
          if (wall === null) continue;
          const c = wall + B.turnCost * Math.abs(wrapAngle(y - this.sYaw));
          if (c < bestC - B.gain) {
            bestC = c;
            this.swingTo = y;
          }
        }
      }
    }
    if (this.swingTo === null && cramped && prefer) {
      for (const group of prefer) {
        let bestLen = arm * W.clear - 1e-4;
        for (const y of group) {
          const len = this.clearLength(y, this.sPitch, arm * W.ahead, CAMERA.probeRadius);
          if (len > bestLen + 1e-3) {
            bestLen = len;
            this.swingTo = y;
          }
        }
        if (this.swingTo !== null) break;
      }
    }
    if (this.swingTo === null && cramped && (sp > W.minSpeed || prefer)) {
      const pick = (len: number): number | null => {
        for (let k = 1; k <= W.steps; k++) {
          for (const sgn of [1, -1]) {
            const y = wrapAngle(this.sYaw + (sgn * k * Math.PI) / 8);
            if (this.clearLength(y, this.sPitch, len, CAMERA.probeRadius) >= len * W.clear) return y;
          }
        }
        return null;
      };
      // Judged from where the rat will be in `predict` s (it is usually still walking into the wall), then from here.
      this.keepPivot.copy(this.pivot);
      let ahead: number | null = null;
      if (sp > 0.2) {
        const want = sp * W.predict;
        const hit = this.probe.castSphere(this.pivot, { x: (m?.vx ?? 0) / sp, y: 0, z: (m?.vz ?? 0) / sp }, want, CAMERA.probeRadius);
        const go = hit === null ? want : Math.max(0, hit - 0.005);
        this.pivot.x += ((m?.vx ?? 0) / sp) * go;
        this.pivot.z += ((m?.vz ?? 0) / sp) * go;
        ahead = pick(arm * W.ahead);
        this.pivot.copy(this.keepPivot);
      }
      this.swingTo = ahead ?? pick(arm * W.ahead) ?? pick(arm);
    }
    // P2-180: a swing begun here for a still rat with its back to a wall (not the ledge overlook) yields to move input.
    if (fresh && this.swingTo !== null) this.swingBack = prefer !== null && !this.overOn;
    if (this.swingTo === null) return;
    const diff = wrapAngle(this.swingTo - this.yaw);
    const d = Math.min(Math.abs(diff), Math.max(W.minRate * step, Math.abs(diff) * (1 - Math.exp(-step / W.tau))), W.rate * step);
    this.yaw = wrapAngle(this.yaw + Math.sign(diff) * d);
    if (Math.abs(diff) - d < 1e-3) {
      this.swingTo = null;
      this.swingBack = false;
    }
  }

  /**
   * Squeeze swing (CAMERA.squeezeSwing): keeps the target yaw where the squeeze arm has room, or turns it there at a
   * capped rate. Judged at the tunnel pitch and level with the small sphere, from the pivot of this step.
   */
  private squeezeSwing(step: number, facing: number | undefined): void {
    const Q = CAMERA.squeezeSwing;
    if (step <= 0) return;
    const arm = CAMERA.distance.squeeze;
    const r = CAMERA.tight.radius;
    const elevs = [CAMERA.tunnel.pitch, 0];
    const room = (yaw: number, len: number): number => Math.max(...elevs.map((e) => this.clearLength(yaw, e, len, r)));
    if (this.squeezeTo === null) {
      // Fine here and where the rat will be a little further along the gap (`ahead` m): a camera only a little off the
      // gap (0.4 rad) still has its arm here and runs into the slot's side a few cm on.
      const e = CAMERA.tunnel.pitch;
      const fine = (): boolean => {
        if (room(this.yaw, arm) >= arm * Q.clear) return true;
        // A thin thing in the way (a pipe wall, a slot cheek at the mouth) is dithered: the camera may stay beyond it.
        const hit = this.clearLength(this.yaw, e, arm, r);
        return this.freeAt(this.yaw, e, hit + 2 * r + CAMERA.thinOccluder, r) && this.freeAt(this.yaw, e, arm, r);
      };
      let ok = fine();
      if (ok && facing !== undefined) {
        const fx = Math.sin(facing);
        const fz = Math.cos(facing);
        const hit = this.probe.castSphere(this.pivot, { x: fx, y: 0, z: fz }, Q.ahead, r);
        const go = hit === null ? Q.ahead : Math.max(0, hit - 0.005);
        this.keepPivot.copy(this.pivot);
        this.pivot.x += fx * go;
        this.pivot.z += fz * go;
        ok = fine();
        this.pivot.copy(this.keepPivot);
      }
      if (ok) return;
      // The roomiest direction (judged out to `Q.look` m, so the open end of the gap wins over a spot that only just has
      // the arm), the rat's own heading first (behind it, along the gap), then the nearest of equals.
      let best = -1;
      const cands = facing === undefined ? [] : [wrapAngle(facing)];
      for (let k = 1; k <= Q.steps; k++) for (const sgn of [1, -1]) cands.push(wrapAngle(this.yaw + (sgn * k * Math.PI) / 16));
      for (const y of cands) {
        const len = room(y, Q.look);
        if (len >= arm * Q.clear && len > best + Q.tie) {
          best = len;
          this.squeezeTo = y;
        }
      }
      if (this.squeezeTo === null) return;
    }
    const diff = wrapAngle(this.squeezeTo - this.yaw);
    const d = Math.min(Math.abs(diff), Math.max(Q.minRate * step, Math.abs(diff) * (1 - Math.exp(-step / Q.tau))), Q.rate * step);
    this.yaw = wrapAngle(this.yaw + Math.sign(diff) * d);
    if (Math.abs(diff) - d < 1e-3) this.squeezeTo = null;
  }

  /**
   * P2-076 attempt 2 (CAMERA.tube): the yaw nearest `yaw` whose arm has `tube.arm` m of room from this step's pivot, level
   * or at the current pitch, with the small sphere; where none has, the roomiest one in the span.
   */
  private tubeFit(yaw: number): number {
    const T = CAMERA.tube;
    const r = CAMERA.tight.radius;
    const elevs = [this.sPitch, 0];
    const room = (y: number): number => {
      let best = 0;
      for (const e of elevs) best = Math.max(best, this.clearLength(y, e, T.arm, r));
      return best;
    };
    let best = room(yaw);
    if (best >= T.arm - 1e-3) return yaw;
    let bestYaw = yaw;
    const n = Math.ceil(T.span / T.step);
    for (let k = 1; k <= n; k++) {
      for (const sgn of [1, -1]) {
        const y = wrapAngle(yaw + sgn * k * T.step);
        const len = room(y);
        if (len >= T.arm - 1e-3) return y;
        if (len > best + 1e-4) {
          best = len;
          bestYaw = y;
        }
      }
    }
    return bestYaw;
  }

  /**
   * P2-140: true when the camera can move from where it was drawn last step to `len` m along this step's arm without
   * passing through geometry (a sphere of half `radius` swept between them). So a held arm stays on the side of every wall
   * it was on: a rat moved round a corner keeps its camera in the room, never on the far side of a room wall.
   */
  private moveFree(elevation: number, len: number, radius: number): boolean {
    armDirection(this.sYaw, elevation, this.dir);
    const from = this.prev.position;
    const dx = this.pivot.x + this.dir.x * len - from.x;
    const dy = this.pivot.y + this.dir.y * len - from.y;
    const dz = this.pivot.z + this.dir.z * len - from.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < 1e-5) return true;
    return this.probe.castSphere(from, { x: dx / d, y: dy / d, z: dz / d }, d, radius * 0.5) === null;
  }

  /**
   * P2-142: the channel rim height for a rat with feet at (x, y, z): the lowest of the highest ground behind it (along the
   * arm) and the highest ground ahead of it, when both are `CAMERA.channel.min` to `max` m above the feet; else 0.
   */
  private channelAt(x: number, z: number, y: number): number {
    const C = CAMERA.channel;
    const bx = -Math.sin(this.sYaw);
    const bz = -Math.cos(this.sYaw);
    const rim = (ds: readonly number[], sgn: number): number => {
      let best = -Infinity;
      for (const d of ds) {
        const o = { x: x + bx * d * sgn, y: y + C.max + 0.05, z: z + bz * d * sgn };
        const hit = this.probe.castSphere(o, { x: 0, y: -1, z: 0 }, C.max + 0.1, 0.01);
        if (hit === null || hit < 1e-3) continue;
        const h = o.y - hit - y;
        if (h <= C.max) best = Math.max(best, h);
      }
      return best;
    };
    const behind = rim(C.behind, 1);
    if (!(behind >= C.min)) return 0;
    const ahead = rim(C.ahead, -1);
    if (!(ahead >= C.min)) return 0;
    return Math.min(behind, ahead);
  }

  /**
   * P5-060 (CAMERA.rim): the height over the feet (x, y, z) of the highest ground `CAMERA.rim.behind` m back along the arm
   * that is `min` to `max` m over them (a low face's top), or null when there is none.
   */
  private rimBehind(x: number, z: number, y: number, max: number): number | null {
    const R = CAMERA.rim;
    const bx = -Math.sin(this.sYaw);
    const bz = -Math.cos(this.sYaw);
    let best: number | null = null;
    for (const d of R.behind) {
      const o = { x: x + bx * d, y: y + R.max + 0.05, z: z + bz * d };
      const hit = this.probe.castSphere(o, { x: 0, y: -1, z: 0 }, R.max + 0.1, 0.01);
      if (hit === null || hit < 1e-3) continue;
      const h = o.y - hit - y;
      if (h >= R.min && h <= max && (best === null || h > best)) best = h;
    }
    return best;
  }

  /**
   * P2-163 (CAMERA.overlook): true when the rat with feet at `feet`, facing `facing`, stands with its back to a wall (a hit
   * within `behind` m behind the pivot, level).
   */
  private wallBehind(feet: { x: number; y: number; z: number }, facing: number): boolean {
    const O = CAMERA.overlook;
    const p = { x: feet.x, y: feet.y + CAMERA.pivotHeight, z: feet.z };
    return this.probe.castSphere(p, { x: -Math.sin(facing), y: 0, z: -Math.cos(facing) }, O.behind, O.radius) !== null;
  }

  /**
   * P2-163 (CAMERA.overlook): true when the rat with feet at `feet` has a drop ahead along `facing` (nothing within `ahead`
   * m in front, and no ground within `drop` m under the feet's height there).
   */
  private dropAhead(feet: { x: number; y: number; z: number }, facing: number): boolean {
    const O = CAMERA.overlook;
    const fx = Math.sin(facing);
    const fz = Math.cos(facing);
    const p = { x: feet.x, y: feet.y + CAMERA.pivotHeight, z: feet.z };
    if (this.probe.castSphere(p, { x: fx, y: 0, z: fz }, O.ahead, O.radius) !== null) return false;
    const q = { x: p.x + fx * O.ahead, y: p.y, z: p.z + fz * O.ahead };
    return this.probe.castSphere(q, { x: 0, y: -1, z: 0 }, CAMERA.pivotHeight + O.drop, O.radius) === null;
  }

  /**
   * P2-163 (CAMERA.overlook): `yaw` limited to the side of the rat (facing `facing`) or in front of it: at least `PI/2 + out`
   * round from straight behind when that arm (the walk arm at the orbit pitch) is clear for `minArm`, else `PI/2` when that
   * one is, else unchanged. The nearer side wins.
   */
  private overlookYaw(yaw: number, feet: { x: number; y: number; z: number }, facing: number): number {
    const d = wrapAngle(yaw - facing);
    const H = Math.PI / 2;
    const sgn = d >= 0 ? 1 : -1;
    for (const lim of [H + CAMERA.overlook.out, H]) {
      if (Math.abs(d) >= lim) return yaw;
      this.pivot.set(feet.x, feet.y + CAMERA.pivotHeight, feet.z);
      const y = wrapAngle(facing + sgn * lim);
      if (this.clearLength(y, this.sPitch, CAMERA.distance.walk, CAMERA.probeRadius) >= CAMERA.minArm) return y;
    }
    return yaw;
  }

  /**
   * P2-163 (probe): the ledge overlook is on this step, its weight and the view's turn toward the facing (rad); P2-168: the
   * back to a wall state (with or without a drop ahead) and the share of the overlook tilt still on.
   */
  /** P2B-101 (debug): the subtitle framing (box up, its eased weight, the hold left in s). */
  get subtitleInfo(): { on: boolean; weight: number; hold: number } {
    return { on: this.subtitleOn > 0, weight: Number(this.subtitleS.toFixed(4)), hold: Number(this.subtitleHold.toFixed(3)) };
  }

  get overlookInfo(): { on: boolean; weight: number; side: number; back: boolean; tilt: number } {
    return { on: this.overOn, weight: this.overS, side: this.sideS, back: this.backOn, tilt: this.tiltK };
  }

  /** True when the camera sphere would be free at `len` m along the arm (yaw, elevation). */
  /**
   * P6-054: the pole swing's orbit (`d` rad from the yaw now, at `CAMERA.poleSwing.rate`) with the pivot falling `fall` m/s: true
   * when somewhere on it the arm would come in under `minArm` or the camera's spot is not free. The pivot falls at most `maxDrop` m.
   */
  /**
   * P6-039 (`CAMERA.deck`): `py` the pivot height as it would be; returns it raised over a thin deck the camera has to get above on the way
   * up a pole. One cut when it takes the deck, none when the rat's own pivot reaches the height; one when it lets go below that.
   */
  private deckStep(input: CameraFrameInput, py: number, hide: number, sq: number): number {
    const D = CAMERA.deck;
    const off = (cut: boolean): void => {
      this.deckTop = null;
      if (cut) {
        this.fresh = true;
        this.sinceCut = 0;
      }
    };
    if (this.deckTop !== null && (input.poleTop === undefined || this.shot)) off(true);
    if (this.deckTop === null && input.poleUp && input.poleTop !== undefined && !this.shot && hide < 0.02 && sq < 0.05) {
      const el = Math.min(CAMERA.maxElevation, Math.max(CAMERA.pitch.min, this.sPitch + this.lift));
      const r = CAMERA.probeRadius;
      this.pivot.set(input.feet.x, py, input.feet.z);
      armDirection(this.sYaw, el, this.dir);
      const L = Math.min(this.length, this.desiredS);
      // The deck is read halfway along the arm: what stands on it over the camera (the landing's vent) would read as a thick thing.
      const spot = { x: this.pivot.x + this.dir.x * L * 0.55, y: this.pivot.y + this.dir.y * L, z: this.pivot.z + this.dir.z * L * 0.55 };
      const up = this.probe.castSphere(spot, { x: 0, y: 1, z: 0 }, D.ahead, r);
      if (up !== null) {
        const under = spot.y + up + r;
        const from = under + D.thin + 0.05;
        const down = this.probe.castSphere({ x: spot.x, y: from, z: spot.z }, { x: 0, y: -1, z: 0 }, D.thin + 0.05, 0.01);
        const top = down !== null && down > 1e-3 ? from - down - 0.01 : null;
        // Only a deck the rat comes out above (its pivot at the pole's top clears it) and that the pivot can be held over.
        if (top !== null && input.poleTop + CAMERA.pivotHeight >= top + D.margin && top + D.margin - py <= D.maxLift) {
          this.pivot.y = top + D.margin;
          const arm = D.arms.find((a) => a <= this.desiredS + 1e-3 && this.clearLength(this.sYaw, el, a, r) >= a - 1e-3 && this.freeAt(this.sYaw, el, a, r));
          if (arm !== undefined) {
            this.deckTop = top;
            this.length = arm;
            this.lift = 0;
            this.fresh = true;
            this.sinceCut = 0;
            this.poleCuts++;
          }
        }
      }
    }
    if (this.deckTop === null) return py;
    const want = this.deckTop + D.margin - py;
    if (want <= 0) {
      off(false);
      return py;
    }
    if (want > D.release) {
      off(true);
      return py;
    }
    return py + want;
  }

  private poleOrbitBlocked(d: number, elevation: number, fall: number, maxDrop: number): boolean {
    const pc = CAMERA.poleSwing;
    const n = Math.max(1, Math.ceil(Math.abs(d) / pc.orbitStep));
    const py = this.pivot.y;
    const len = Math.min(this.length, pc.goodArm);
    let blocked = false;
    for (let i = 1; i <= n && !blocked; i++) {
      const a = (d * i) / n;
      this.pivot.y = py - Math.min(maxDrop, (fall * Math.abs(a)) / pc.rate);
      const y = this.yaw + a;
      blocked = this.clearLength(y, elevation, len, CAMERA.tight.radius) < Math.min(len, pc.minArm) || !this.freeAt(y, elevation, len, CAMERA.tight.radius);
    }
    this.pivot.y = py;
    return blocked;
  }

  private freeAt(yaw: number, elevation: number, len: number, radius: number): boolean {
    armDirection(yaw, elevation, this.dir);
    const p = { x: this.pivot.x + this.dir.x * len, y: this.pivot.y + this.dir.y * len, z: this.pivot.z + this.dir.z * len };
    return this.probe.sphereTouchesWorld?.(p, radius) === false;
  }

  /** Runs several frames at once so smoothing has settled (stills and tests). */
  settle(input: CameraFrameInput, frames = 40): CameraFrameState {
    let s = this.state;
    for (let i = 0; i < frames; i++) s = this.update(0.1, input);
    this.prev.position.copy(s.position);
    this.prev.quaternion.copy(s.quaternion);
    this.prev.fov = s.fov;
    return s;
  }

  /**
   * A short camera shake (landings P2-058 and P2-105, impacts P2-105): `strength` 0 to 1 is about 1.2 degrees of jitter at
   * most, gone in 0.35 s. The caller checks the camera shake setting.
   */
  shake(strength: number): void {
    const k = Math.max(0, Math.min(1, strength));
    // A weaker shake never cuts a stronger one that is still going short.
    if (this.shakeAngle >= k * CAMERA.shake.amp) return;
    this.shakeK = k;
    this.shakeAge = 0;
  }

  /** The shake's current envelope (rad): 0 when none. */
  get shakeAngle(): number {
    const a = this.shakeAge;
    if (a >= CAMERA.shake.time) return 0;
    return this.shakeK * CAMERA.shake.amp * (1 - a / CAMERA.shake.time) ** 2;
  }

  /** The shake rotation at the current age into `out` (identity when none); returns its angle (rad). */
  private shakeRotation(out: THREE.Quaternion): number {
    const amp = this.shakeAngle;
    if (!(amp > 0)) {
      out.identity();
      return 0;
    }
    const w = Math.PI * 2 * CAMERA.shake.hz * this.shakeAge;
    this.shakeE.set(amp * Math.sin(w), amp * 0.6 * Math.sin(w * 1.37 + 1.1), amp * 0.4 * Math.sin(w * 0.73 + 2.3));
    out.setFromEuler(this.shakeE);
    return 2 * Math.acos(Math.min(1, Math.abs(out.w)));
  }

  /** The angle (deg) the shake turns the view this step (the movement probe's `camShake`): 0 when none. */
  get shakeDeg(): number {
    const a = (this.shakeRotation(this.shakeQ) * 180) / Math.PI;
    return a < CAMERA.shakeFloor ? 0 : a;
  }

  /**
   * Writes the camera onto a three camera: `alpha` 1 (default) is the last computed step, smaller values interpolate from
   * the step before (render frames between fixed steps, like the rat's own interpolation).
   */
  applyTo(camera: THREE.PerspectiveCamera, alpha = 1): void {
    const a = Math.min(1, Math.max(0, alpha));
    if (camera.aspect > 0 && Number.isFinite(camera.aspect)) this.aspect = camera.aspect;
    camera.position.lerpVectors(this.prev.position, this.state.position, a);
    camera.quaternion.slerpQuaternions(this.prev.quaternion, this.state.quaternion, a);
    const fov = this.prev.fov + (this.state.fov - this.prev.fov) * a;
    if (this.shakeRotation(this.shakeQ) > 0) camera.quaternion.multiply(this.shakeQ);
    if (Math.abs(camera.fov - fov) > 0.01 || camera.near !== this.state.near) {
      camera.fov = fov;
      camera.near = this.state.near;
      camera.updateProjectionMatrix();
    }
  }

  /** The orbit pivot of the last update (world meters). */
  get pivotPoint(): THREE.Vector3 {
    return this.pivot;
  }

  get last(): CameraFrameState {
    return this.state;
  }
}

/** P2-076 attempt 3: `heading` or its reverse, whichever is nearer `yaw`. */
function nearestAlong(heading: number, yaw: number): number {
  return Math.cos(wrapAngle(yaw - heading)) >= 0 ? wrapAngle(heading) : wrapAngle(heading + Math.PI);
}
