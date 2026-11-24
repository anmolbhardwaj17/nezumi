import type { TailHoldSpot } from '../actors/boss/tailHoldRun';
import type { BossArena } from '../actors/boss/bossArena';
import type { ShiroArena } from '../actors/boss/shiroArena';
import type { CrowdLane } from '../systems/crowd';
import type * as THREE from 'three';
import type { Practical } from '../render/materials';
import type { CardLook, ReflectionCardSpec } from '../render/reflectionCards';
import type { LightVolume } from '../render/volumes';
import type { GlareSource } from '../render/glare';
import type { DripEmitter } from '../render/drips';
import type { LightMotionSet } from '../render/lightMotion';
import type { GustZone } from '../systems/gusts';
import type { WindSet } from '../render/wind';
import type { CreatureSpec } from './creatures/creatureSet';
import type { ClutterSet } from './clutter/clutterSet';
import type { BallField } from './balls/ballSet';
import type { SteamEmitter } from './prefabs/steam';
import type { GasCloudSpec, HeatZone, SmokeVolume } from '../systems/hazards';
import type { GasChamberSpec } from '../systems/gasCycle';
import type { ShadowBounds } from '../render/lightingRig';
import type { QualityPreset } from '../render/quality';
import type { RegionLook, RegionVariant, ResolvedLook } from '../render/look';
import type { BakeLookTweak } from '../render/bake';
import type { ColliderDesc } from '../physics/colliders';
import type { RivalSpec } from '../actors/dobu/rival';
import type { GuardInfo, GuardSeat } from '../actors/ai/guard';
import type { RoutePoint } from '../actors/ai/brain';
import type { EventBus, GameEvents, Vec3Tuple } from '../core/events';
import type { BalanceLine } from '../systems/balance';
import type { Climbable, ClimbPole } from '../systems/climb';
import type { Gnawable } from '../systems/gnaw';
import type { Interactable } from '../systems/interact';
import type { PropSpec } from '../systems/props';
import type { SqueezeGap } from '../systems/squeeze';
import type { SwingCord } from '../systems/swing';
import type { HookPoint, ZipLine } from '../systems/threadLine';
import type { Pullable } from '../systems/magnet';
import type { SlidePath } from '../systems/slide';
import type { Launcher } from '../systems/launcher';
import type { FightTarget } from '../systems/fight';
import type { HideSpot } from '../systems/hide';
import type { LightSource, SkyShade } from '../systems/light';
import type { SfxId } from '../assets/ids.generated';
import type { ReverbSpace } from '../audio/reverb';
import type { ActorSpawn } from '../actors/ai/spawn';
import type { RatParams } from '../actors/rat';
import type { CatSpawn } from '../actors/cat/cat';
import type { CatWalkerSpawn } from '../actors/cat/catWalker';
import type { CatNavSpec } from './nav/catNav';
import type { RegionMaskingZone } from '../systems/noiseWindows';
import type { BeltSpec } from '../systems/facility';
import type { KillVolume } from '../actors/player/verbs';
import type { FlowZone } from '../systems/water';
import type { FlowSpec } from '../systems/currents';
import type { RaftPlacement } from '../systems/rafts';
import type { RisingWaterSpec } from '../systems/waterLevel';
import type { FoleySpot } from '../audio/foley';

export type { RegionVariant } from '../render/look';

export interface CameraPose {
  pos: [number, number, number];
  target: [number, number, number];
}

/**
 * A looping ambience source (a fridge hum, a simmering pot, rain on glass); ids are in sfx.json. The audio bus's ambience
 * mixer (P2B-012, `src/audio/ambience.ts`) plays it: silent at `radius`, full within 20 percent of it.
 */
export interface AmbienceSpec {
  id: SfxId;
  /** World position of the source and the distance (m) it carries. */
  pos: [number, number, number];
  radius: number;
  /** A non-positional bed with a slow pan (rain on a roof). Default: a radius of 15 m or more. */
  bed?: boolean;
  /** Linear gain (default 1). */
  gain?: number;
  /** A swell envelope the loop follows (P3-008: `window:<zone id>`, a noise window's rumble). */
  env?: string;
}

export interface BuildContext {
  quality: QualityPreset;
  /** Switches the look (time, weather, era) of the running game. Only staging and debug regions use it (the art bench). */
  setLook?(partial: Partial<RegionVariant>): void;
  /**
   * P7-098: given only to a build in the background (`RegionManager.preload`, while the game runs): awaiting it ends this
   * frame's share of the work. A region whose build is long awaits it between its stages, so no single frame carries it.
   */
  slice?(): Promise<void>;
}

/**
 * P7-098: work a later feature adds to a region's build that must not land in a swap frame (a grade cross-fade's look, a
 * baked light map's textures, P2B-010 and P2B-006). `RegionRuntime.addBuildHook` runs every hook once per built region,
 * after the build and before anything is drawn: in a connector trip's background build (`prewarm`, before the shader
 * compile and texture upload, so whatever the hook adds under `built.root` is compiled and uploaded with the region), and
 * in a plain load before the swap (behind the loading screen). `slice` ends this frame's share of the work.
 */
export type RegionBuildHook = (job: { id: string; built: BuiltRegion; variant: RegionVariant; background: boolean; slice: () => Promise<void> }) => Promise<void> | void;

/** A portal to another region: standing on the `via` anchor of this region leads to region `to` (a pipe, a door gap, a drain). */
export interface RegionLink {
  to: string;
  via: string;
}

/**
 * A small timed hazard (P2-076, a connector's drip): it strikes at moments the region's clock decides, at `pos`; a rat whose
 * feet are inside `hit` at that moment is splashed (`PlayerSystem.splash`: off a balance line, or a short flinch). The
 * runtime starts its clock on the first step after the load (`start`), asks for the strikes of every step, plays `sfx` at
 * each strike (`hitSfx` on the rat) and emits `hazard:strike` (the autopilot times it from those, as a player hears it).
 */
export interface RegionHazard {
  id: string;
  start(simTime: number): void;
  /** Strikes with a sim time in (t0, t1]: where, the strike's index in its burst and whether it is the burst's last. */
  strikes(t0: number, t1: number): Array<{ pos: [number, number, number]; n: number; last: boolean }>;
  hit: { min: [number, number, number]; max: [number, number, number] };
  sfx?: SfxId;
  hitSfx?: SfxId;
}

/**
 * P2-171: a short context hint (prompt text with `{action}` tokens, "{move} Push into the pipe to climb") the HUD shows in
 * the objective tracker's hint line while the rat's feet are inside the box. For a place whose next move does not read
 * on its own (a connector's climb, an exit into a light).
 */
export interface RegionHint {
  id: string;
  min: [number, number, number];
  max: [number, number, number];
  text: string;
  /** Shown only on a connector trip toward this region (a connector's way up is not its way down); always outside a trip. */
  toward?: string;
}

/** An axis aligned trigger box. Entering it once emits `mission:event` type `checkpoint` with `{id}`. */
export interface CheckpointZone {
  id: string;
  min: [number, number, number];
  max: [number, number, number];
}

/** What the runtime hands a region once its physics world exists (so gates can open and levers can act). */
export interface RegionPhysicsApi {
  bus: EventBus<GameEvents>;
  /** Removes every static collider with this tag; returns how many. */
  removeStatics(tag: string): number;
  /** Adds static colliders (a gate that closes, a pipe that comes back). */
  addStatics(descs: readonly ColliderDesc[]): void;
  /** P5-019: the region's AI humans (its own staff schedule: the koban's officers and Mori). Missing in a region without guards. */
  guards?: RegionGuardsApi;
  /** P5-027: moves the first static collider with this tag (a platform that sinks); false when there is none. */
  moveStatic?(tag: string, pos: readonly [number, number, number], rot: readonly [number, number, number, number]): boolean;
  /** P5-027: the runtime's live water zones (the arena's flood current goes in and out with valve B). */
  water?: { set(zone: FlowZone): void; remove(id: string): boolean };
  /** P6-029: sets the player's gnaw progress on a gnawable (0..1, 1 done): a restart gives back or takes away teeth. */
  gnawAmount?(id: string, k: number): void;
  /** P6-029: Shiro the boss as the roof's hazards see him, or null. */
  shiro?(): ShiroRoofBody | null;
  /** P6-029: compiles programs for objects that start hidden (`RenderSystem.holdPrograms`). */
  warm?(objects: readonly THREE.Object3D[]): void;
}

/** P6-029: Shiro the boss as the region's hazards see him (`ShiroBossActor` is one). */
export interface ShiroRoofBody {
  readonly feet: Vec3Tuple;
  pounce(to: Vec3Tuple, o?: { gust?: boolean; into?: { id: string; x: number; z: number; r: number } }): boolean;
  /** Backward down the slick to the lip `edge`, into the claws' hold. */
  slip(edge: Vec3Tuple): void;
}

/**
 * P5-027: the boss as the region's world sees him (`BuiltRegion.stepBoss`): the arena's flood current carries a staggered
 * Gonzo into the wall. `GonzoActor` is one.
 */
export interface BossBody {
  readonly id: string;
  readonly feet: Vec3Tuple;
  readonly currentAct: string;
  alive(): boolean;
  /** While carried his reaction does not run out (he tumbles in the water until he hits something). */
  carry(on: boolean): void;
  /** Moves the feet by (dx, dz) along the floor: `wall` when his body meets a wall first (he stops against it). */
  shove(dx: number, dz: number): 'moved' | 'wall' | 'blocked';
  /** Knocked out against the wall (the fall: beaten). */
  /** `at`: where he met the wall (the impact's splash; P5-028). */
  knockOut(at?: Vec3Tuple): void;
}

/**
 * P5-019: what a region's own staff schedule may do with the AI humans of the region (the same calls a mission script has:
 * `routeGuard`, `seatGuard`). A guard who is not calm keeps chasing or searching; the new route waits for him.
 */
export interface RegionGuardsApi {
  /** Read only snapshot of every AI human (state, position, meter). */
  info(): readonly GuardInfo[];
  /** A new patrol route (calm: he walks it at once). False when there is no such guard. */
  route(id: string, route: readonly RoutePoint[], mode?: 'loop' | 'pingpong'): boolean;
  /** The seat he sits on while calm at home, or null to stand up. */
  sit(id: string, seat: GuardSeat | null): boolean;
  /** Search these spots now, as if he had lost the rat there (the koban's keypad alarm). Not while he chases. */
  tipOff(id: string, spots: readonly Vec3Tuple[], maxSeconds?: number): boolean;
  /** P6-018: takes a man off the stage (out by the front door). */
  remove(id: string): boolean;
  /** P6-018: the region's cameras (ids, lens points and whether each is off). */
  cameras(): ReadonlyArray<{ id: string; pos: Vec3Tuple; off: boolean }>;
  /** P6-018: fogs a camera's lens: blind for good (its cone off, the fog on the glass). */
  fogCamera(id: string): boolean;
}

/** A named spot with a facing (yaw 0 faces +z). The camera fields only matter where the player is placed. */
export interface RegionAnchor {
  pos: THREE.Vector3;
  yaw: number;
  /** Camera orbit pitch (rad) to start with, higher shows more of a rat hidden behind low cover. */
  pitch?: number;
  /** Camera orbit yaw to start with (rad, the direction the camera looks), when it is not the rat's facing (a three quarter opening shot, P2-114). */
  camYaw?: number;
  /** Opening arm (m): the camera starts this far out and keeps it until the player looks or moves (P2-114). */
  arm?: number;
}

/**
 * What a region hands the world. A subset of the TECH.md BuiltRegion (colliders, nav, hide spots and links arrive with
 * the systems that consume them); everything here is what the render baseline needs.
 */
export interface BuiltRegion {
  id: string;
  root: THREE.Group;
  /**
   * Meshes the human navmesh is built from (`world/nav/navmesh.ts`): `userData.nav` is 'floor' (walkable, the default) or
   * 'obstacle' (a solid volume over its bounding box). Solid colliders taller than a step are added as obstacles. Regions
   * without navSources have no human navmesh. The meshes stay in the scene graph; nothing here is disposed by the nav.
   */
  navSources?: THREE.Mesh[];
  /** Static physics colliders (meters, world space). A region with colliders and a `start` anchor gets a player. */
  colliders: ColliderDesc[];
  anchors: Record<string, THREE.Vector3 | RegionAnchor>;
  /** Named camera poses for visual review (`debug.setCamera('name')`, `screenshotPoses()`). `default` is the start pose. */
  cameraPoses: Record<string, CameraPose>;
  /** Portals to other regions (streaming). Merged with the links in regions.json by the region manager. */
  links?: RegionLink[];
  /** Lights and emissive signs that follow the time of day. */
  practicals: Practical[];
  shadow: ShadowBounds;
  /** Ground height for rain splashes. */
  groundY: number;
  /** Tagged climbable surfaces, squeeze gaps, gnawables, fixed interactables (levers, delivery spots) and loose props. */
  climbables?: Climbable[];
  /**
   * Poles (P2-062, `systems/climb.ts` `ClimbPole`): poles, broom handles, pipes and cables standing free (radius 0.008 to
   * 0.05 m), an axis from `foot` to `top` (it may lean), climbed up and down and circled with left and right; `arc` limits
   * the way round (a broom's back to its cabinet), `exit` is where a mantle at the top lands. Add the collider as usual.
   */
  poles?: ClimbPole[];
  /**
   * Balance lines (P2-061, `systems/balance.ts`): wires, ropes, chopsticks and pipes the rat runs along. Each is a
   * polyline of its centre (world m), a radius (0.002 to 0.03 m), the surface its steps sound on and, for a slack rope,
   * how far it sways (`slack`, at most 0.03 m). The rat snaps onto one landing within 0.07 m sideways and 0.05 m over its
   * top, or walking onto it along it. Add its collider (a thin cylinder) to `colliders` as usual.
   */
  balanceLines?: BalanceLine[];
  /**
   * Swing cords (P2-063, `systems/swing.ts`): cords, ropes and lantern strings hanging from a pivot (length 0.4 to 2.0 m),
   * grabbed in the air, pumped to a 65 degree arc and let go of to fly across a gap. No collider: the region keeps the
   * swing's arc clear and the runtime draws the cord (`world/swingCordView.ts`); do not draw it in the region too.
   */
  swingCords?: SwingCord[];
  /**
   * Thread-Line hook points (P3-017, `systems/threadLine.ts`): a point, the way it faces and an optional reach. Once Haru
   * owns the Thread-Line, a hook within 3 m, over him, in front and with a clear line shows a prompt; `gadget` fires the
   * line and he swings from it as on a cord (0.4 to 2.0 m). Keep the swing's arc clear. The runtime draws the hook (a
   * screw eye with a red tag); the region draws what it hangs from.
   */
  hooks?: HookPoint[];
  /**
   * Thread-Line zip lines (P3-017): a polyline at least 5 degrees down (a laundry line, a cable). `gadget` under it or on
   * its high end hangs Haru 0.12 m under it and he slides down at up to 2.5 m/s. No collider; keep the 0.4 m under it
   * clear. The runtime draws the line unless `drawn` is false (the region draws its posts or brackets).
   */
  zipLines?: ZipLine[];
  /**
   * P5-016 magnet charm pullables (`systems/magnet.ts`): small metal carry props (keys, coins, pins, capsule tubes), each
   * naming its prop in `props`, its kind, an optional grille in front of it (the collider's tag and its bar gap: the line
   * passes when the item fits) and an optional marked drop it flies to instead of the mouth. With the magnet in the slot,
   * one within 3 m (4.5 m with Stronger pull), in front and with a clear line shows a Pull prompt.
   */
  pullables?: Pullable[];
  /**
   * Slides (P2-064, `systems/slide.ts`): gutters and rails tilted 10 to 50 degrees. Each is the line the feet ride from the
   * high end down (a rail's top, the floor of a gutter's channel along its middle), the channel's inner width (0 on a
   * rail), its surface and kind. Stepping onto one moving downhill or landing on it rides it down (2.5 m/s within 1.2 s on
   * 25 degrees, cap 3.2); its low end runs out onto the floor or drops off. Draw it and add its colliders as usual.
   */
  slides?: SlidePath[];
  /**
   * Spring launchers (P2-064, `systems/launcher.ts`): spoons on the edge of a block, chopstick levers, sponges. A landing
   * on the pad from 0.15 m or more, or a jump pressed on it, throws the rat 1.1 m up and the launcher's throw (0.4 to
   * 0.9 m) along its direction. Add the pad's collider (and what it rests on); the runtime draws a spoon launcher and flips
   * it when it fires (`world/launcherView.ts`): do not draw it in the region too.
   */
  launchers?: Launcher[];
  /**
   * P3-013: fight targets the region owns (the debug sparring sack on move_course). Rival rats join at run time through
   * `RegionRuntime.addFightTarget` (P3-014).
   */
  fightTargets?: FightTarget[];
  /**
   * P3-014: the floor area (x, z corners, m) the rat nav grid of the rival rats covers (`world/nav/ratGrid.ts`, built on the
   * first rival spawn). Left out: a 16 m square round the first spawn.
   */
  ratNav?: { min: [number, number]; max: [number, number] };
  /**
   * P5-028: more rat nav areas (x, z corners, the floor height and how high over it the grid looks for a surface): a rival
   * spawned inside one gets the grid of that area (the storm drains arena, away from the reach and the fortress of `ratNav`).
   * One grid at a time: a spawn in another area rebuilds it there.
   */
  ratNavAreas?: ReadonlyArray<{ id: string; min: [number, number]; max: [number, number]; floorY: number; top: number }>;
  /** P6-030: where Shiro's tail hold runs (`actors/boss/tailHoldRun.ts`): the Kurosawa roof's gap. */
  tailHold?: TailHoldSpot;
  /** P6-031: the roof as Shiro's brain reads it (`world/regions/kurosawa_hq/arena.ts`). */
  shiroArena?: ShiroArena;
  /** P5-028: the boss arena Gonzo's brain fights in (`actors/boss/bossArena.ts`): the storm drains arena. */
  bossArena?: BossArena;
  /**
   * P3-015: authored rival runs by name (a thief's scripted route: points with `move` run, hop or drop, `actors/dobu/chase.ts`),
   * used by `region('rivals', {op: 'spawn', rats: [{run: '<name>'}]})` and missions.
   */
  rivalRoutes?: Record<string, ReadonlyArray<{ at: [number, number, number]; move?: 'run' | 'hop' | 'drop' }>>;
  /**
   * P5-006: the region's Dobu-kai camp (sentries on their towers, patrol pairs on their routes) as rival specs, spawned by a
   * mission or by `region('camp', {op: 'spawn'})` (never by the load itself).
   */
  campSpawns?: readonly RivalSpec[];
  squeezeGaps?: SqueezeGap[];
  /** Places the rat can hide (under cloth, in a bag, behind cans). Data only until the hide verb lands in P2. */
  hideSpots?: HideSpot[];
  /** Windowless interior: the render system drops rain and daylight and lights the room from its practicals (`indoorLook`). */
  indoor?: boolean;
  /** P6-024: a roofed shed in an open region (x0, z0, x1, z1): no rain, no splash rings and no lens drops under it; `off`: no rings there; `seaY` (P6-025): `off` is water at that level, the rain falls on to it and its box keeps round the camera's height. */
  rainRoof?: { box: readonly [number, number, number, number]; off?: readonly [number, number, number, number]; seaY?: number; on?: readonly [number, number, number, number] };
  /** P6-024: the region draws its own lightning (on its lamps and skylights), so the render rig's flash stays off. */
  ownLightning?: boolean;
  /** Reflection environment for steel and wet surfaces (default: neon at night, overcast by day). A kitchen asks for `interior`, the den for `lantern`. */
  env?: 'interior' | 'lantern' | 'city';
  /** Multiplier on the look's night exposure for this region (default 1, render only). */
  exposureBoost?: number;
  /**
   * P3-025: factor on the hemisphere (ambient) light at night, dusk and dawn (default 1). The light gem reads it (its ambient
   * floor), so it is set with the lamps (checklist step 1), never in a look pass (`SceneLookSetup.ambientScale`).
   */
  ambientScale?: number;
  /**
   * P4-020: open air sky shade for the light gem (`systems/light.ts` `SkyShade`): the ambient at a point is scaled by how much
   * of the sky it sees through the colliders (rays up to `reach`), down to `floor` fully covered. A gem input like
   * `ambientScale`: set with the lamps and the cover, never in a look pass. Off when left out.
   */
  skyShade?: SkyShade;
  /** Night rim light colour and intensity factor for this region (render only, `SceneSetup.rim`). */
  rim?: { color: number; scale: number };
  /**
   * P2B-009: the region's floor turns wet with the weather (wet streets, the arcade's tiles): the High SSR and the Medium
   * reflection cards mirror on it. Default: not `indoor`. Puddles reflect either way.
   */
  wetFloor?: boolean;
  /**
   * P2B-015: foley-only floor patches (no collider, so the noise radius and the light probes are unchanged): a puddle the
   * claws splash in (`water`), a drain grate that rings (`metal`). Ellipses on the floor; a mat or box on top keeps its own
   * sound. Steps on the floor itself sound wet in rain when `wetFloor` is on.
   */
  foleySpots?: FoleySpot[];
  /**
   * P5-008: the floors are damp in any weather (the storm drains' brick and quays): tile and concrete steps play their wet
   * takes at any height, rain or not. Foley only: no grip change (that is `ColliderDesc.wet`), no reflections.
   */
  foleyDamp?: boolean;
  /** P2B-009: reflection cards for emitters the practicals do not list (a bulb lit only by its light), Medium only. */
  reflectionCards?: ReflectionCardSpec[];
  /** P6-032: this region's cards' blur, over `CARD_LOOK` (a sign's card wide as a letter needs soft sides on a wet floor). */
  cardLook?: Partial<CardLook>;
  /**
   * P6-016: an indoor region with one wet floor (the Kujo cage room): the High SSR's and the cards' floor share, held at this
   * (0..1) in any weather. Only a surface glossy enough mirrors (a wettable spec whose dry roughness is already wet), so the dry
   * rooms stay dry, and `wetFloor` stays off (no wet steps or puddles by the weather).
   */
  reflectFloor?: number;
  /**
   * P2B-024: authored light shafts (`src/render/volumes.ts`): a cone or a box each, a colour, a strength and a noise
   * scroll, drawn as soft additive volumes that stop at geometry, with dust motes inside them (Medium and High). Render
   * only: they never reach the light gem. At most `VOLUME_MAX_REGION`; a region picks them per variant (time of day).
   */
  volumes?: LightVolume[];
  /**
   * P2B-032: glare sources (`src/render/glare.ts`): the bright lamps and the low sun a camera may look into, each a point
   * (or the sun's direction), a colour, a strength and the axis a lamp shines along. Drawn as a faint screen space glare,
   * occlusion tested on the scene depth (High with ghosts, Medium fainter, Low none). Render only.
   */
  glare?: GlareSource[];
  /**
   * P2B-025: leaks that drip (`src/render/drips.ts`): a broken roof pane, a gutter, an AC unit's drip pan, a pipe joint.
   * Drawn as one instanced draw (falling drops, splash rings, trickles in heavy rain), capped by the preset's `dripDrops`;
   * an emitter with `sfx` plays it at each landing near the rat (the region runtime, on the sim step). Render only.
   */
  drips?: DripEmitter[];
  /**
   * P2B-025: steam emitters (`src/world/prefabs/steam.ts`): a stock pot, a shop vent, an exhaust hood. One soft sprite pool a
   * region (one draw), lit by the region's lights, capped by the preset's `steamPuffs`. At most `STEAM_MAX_EMITTERS`.
   */
  steam?: SteamEmitter[];
  /**
   * P2B-026: the living world's light motion (`src/render/lightMotion.ts`): flickers (neon, a vending display, the TV, the
   * failing tube, candles) and light sweeps (headlights, the train), stepped by the region's own update. Render only:
   * never the light gem or perception. Probe `region('lightMotion')`.
   */
  lightMotion?: LightMotionSet;
  /**
   * P3-029: light sources only stealth sees (the light gem, perception): no three.js light, nothing drawn. Each is read live
   * (`intensity`, and a spot's `dir`, can be getters), so a moving or pulsing light the region draws some other way (the M16
   * van's headlights: a light motion sweep card) still lights the rat for the guards while it shines. Added to the region's
   * light registry after its drawn lights.
   */
  stealthLights?: LightSource[];
  /**
   * P2B-027: the region's wind on cloth and paper (`src/render/wind.ts`): the noren, laundry, lanterns, valances, flyers,
   * stepped by the region's own update on its visual clock. Render only: no collider, balance line or climbable moves.
   * Probe `region('wind')`.
   */
  wind?: WindSet;
  /**
   * P2B-028: small creatures (`src/world/creatures/`): moth swarms at the lamps and cockroach floor zones, drawn in at most
   * 2 draw calls (a build hook), stepped by the region runtime on the visual clock. Render only: no collider, light, nav
   * source or noise. Probe `region('creatures')`.
   */
  creatures?: CreatureSpec;
  /**
   * P2B-029: the region's reactive clutter (`src/world/clutter/`): caps, coins, butts, receipts, bands and pull tabs out of
   * its scatter, drawn as instances, pushed by the rat (never the other way), stepped by the region runtime each sim step.
   * A reaction plays a quiet tick and makes a tiny noise (kind `clutter`, at most 0.38 m). Probe `region('clutter')`.
   */
  clutter?: ClutterSet;
  /**
   * P3-009: the region's steel balls and ball boxes (`src/world/balls/`): its `mesh` (every ball, one InstancedMesh) is in
   * `root` and its `props` (the boxes) are in `props`. The region runtime steps it after the physics: a box knocked over or
   * off a ledge spills (noise 3 m, staff go to sweep it up), the rat pushes the balls and slips running over 3 or more.
   * Probe `region('balls')`.
   */
  balls?: BallField;
  /** False: no screen space AO in this region (P2B-005; the art bench stills, unless `?benchao=1`). Default on. */
  ao?: boolean;
  /** P2B-019 look pass: factor on the preset's AO intensity in this region (render only). Default 1. */
  aoScale?: number;
  /**
   * P2B-019 look pass: the region's render only look numbers at night, dusk and dawn (environment light, hemisphere ground,
   * fog, bloom, fill, vignette; `applyRegionLook`). None of them reaches the light gem.
   */
  look?: RegionLook;
  /** P2B-019 look pass: the region's baked light look (`BAKE_LOOK` numbers over the defaults; render only). */
  bakeLook?: BakeLookTweak;
  /**
   * P7-145: targets whose name holds one of these stay on split geometry (their material with them), or `false` for no
   * bake atlas in this region. For a region where the atlas variant measured slower than the vertex path (bakecheck
   * `--atlas-ab`).
   */
  bakeAtlasSkip?: false | readonly string[];
  /**
   * P7-193: the High preset's render scale while this region is current (0.5 to 1; the den hub's P2B-003 rule for a place).
   * For a region whose pinned High perf view is over the 10.5 ms gpuCost budget at full resolution (TECH "Performance budgets").
   */
  highRenderScale?: number;
  /** AI humans that live in this region (patrol routes are anchor names of this region); the runtime spawns them on load. */
  actors?: ActorSpawn[];
  /** Sleeping alley cats (P2-023, `actors/cat`): where each one curls up; the runtime spawns them on load. */
  cats?: CatSpawn[];
  /**
   * P4-008: the cat nav (`world/nav/catNav.ts`): where a moving cat's feet may be (floors inset by its body, box tops,
   * ledges) and what it never uses (squeeze gaps, wires, poles...). The region's squeeze gaps and balance lines are
   * added as barriers by the runtime. Built once on load, its jumps and leaps tested clear against the colliders.
   */
  catNav?: CatNavSpec;
  /** P4-008: moving cats (Shiro, the kitten) the runtime spawns on load (debug regions; a mission adds its own). */
  catWalkers?: CatWalkerSpawn[];
  /**
   * P4-013: the region's sidewalk lanes (`systems/crowd.ts` `CrowdLane`, ends out of sight) and, with `count`, a crowd the
   * runtime puts on them at load (`actors/crowd`). Without `count` the lanes wait for a mission or a staging call.
   */
  crowd?: { lanes: CrowdLane[]; count?: number; seed?: string };
  /** Looping ambience sources of the region (ids from sfx.json). */
  ambience?: AmbienceSpec[];
  /**
   * P2B-013: the kind of space the region is for the reverb (`src/audio/reverb.ts`): `kitchen` (small tiled steel room),
   * `vault` (concrete den), `arcade` (long hall, glass roof), `alley` (narrow, open to the rain), `pipe` (connector).
   * None: dry (debug regions). The same value is in the region's regions.json entry (`reverb`).
   */
  reverb?: ReverbSpace;
  /**
   * P2B-014: solid boxes that only block sound (world m, axis aligned): mass the physics world has no collider for, such
   * as the earth and brick over the den's vault (the vault is a drawn shell). Never collide, never in the bake or probes.
   */
  soundOccluders?: Array<{ min: [number, number, number]; max: [number, number, number] }>;
  /**
   * Ambient noise (running water, a pachinko hall) that masks what guards hear. P3-008: a zone with a `schedule` masks only
   * in its windows (the gadoshita train, `trainZone`), with its cues and shake; the runtime's `NoiseWindows` resolves them.
   */
  masking?: RegionMaskingZone[];
  /**
   * P4-005 wind gusts (`systems/gusts.ts`, GAME.md "Chapter 3 systems"): boxes over roof gaps and cable bridges where a
   * seeded gust every 6 to 9 s pushes the rat (0.6 m/s on the ground, a lean on a line) after a 1.0 s warning, and masks
   * noise to 0.5 while it blows. The runtime adds each zone's masking to the noise windows and draws its dust streaks; a
   * region's `WindSet` snaps its cloth near one (`windGustSync`).
   */
  gusts?: GustZone[];
  gnawables?: Gnawable[];
  interactables?: Interactable[];
  /** P6-018: conveyor belts: the runtime carries a rat and loose props on them (`BeltField`); the region draws them (`buildConveyor`). */
  belts?: BeltSpec[];
  props?: PropSpec[];
  checkpoints?: CheckpointZone[];
  /** Boxes that knock the rat out (P2-058): a drop into the void, a deep drain. Restart at the last checkpoint. */
  killVolumes?: KillVolume[];
  /** Timed hazards (P2-076: a drip to time in a connector). */
  hazards?: RegionHazard[];
  /**
   * P3-007 heat zones (`systems/hazards.ts`): grill fronts and charcoal boxes as boxes; a pip 0.6 s after the rat's feet go
   * in, then every 1.2 s. The runtime draws a heat shimmer and a glow cue over each (`cue`, default the zone's floor); the
   * region draws the grill itself (its coals emissive, no new light).
   */
  heatZones?: HeatZone[];
  /**
   * P3-007 smoke cover: grill smoke as ellipsoids; every AI sight ray through one counts x0.25 (perception reason `smoke`),
   * hearing unchanged. Drawn by the runtime as a soft grey haze (`world/hazards/hazardView.ts`).
   */
  smokeVolumes?: SmokeVolume[];
  /**
   * P3-007 gas clouds that are there at the load (a leak, the hazard lab's standing cloud). Scripts and sprayers add drifting
   * ones at run time (`RegionRuntime.spawnGas`, `MissionScriptHost.spawnGas`). A region that only gets gas at run time sets
   * `gasReady` so the haze is built and compiled at the load.
   */
  gasClouds?: GasCloudSpec[];
  gasReady?: boolean;
  /**
   * P6-014 gas cycle chambers (`systems/gasCycle.ts`): boxes whose gas runs safe, warning, fill, gas, clear on the region
   * clock with a seeded offset each. The runtime draws the cloud, the red lamp (render only) and the floor residue
   * (`world/hazards/gasChamberView.ts`); the region draws the chamber itself.
   */
  gasChambers?: GasChamberSpec[];
  /**
   * P3-031: rat looks a mission spawns here at run time (M16's four pups in the dusk alley): their body shapes (about 0.4 s
   * each, cached for the session) are made by a build hook behind the loading screen, not in the first frame of the spawn.
   */
  prebuildRats?: ReadonlyArray<Partial<RatParams>>;
  /**
   * P2-172: walk-onto radius (m) of a link anchor (key: the link's `via`), when the default 0.3 m (`LINK_ENTER`) is smaller than
   * the opening a player walks through (a 1.4 m alley mouth, a 0.9 m doorway).
   */
  linkRadius?: Record<string, number>;
  /**
   * P4-019: where a link fires when that is not where the rat arrives (via anchor to trigger anchor): a ladder's link fires at
   * its top (the climb), while a trip back arrives at its foot (the `via` anchor).
   */
  linkAt?: Record<string, string>;
  /**
   * P7-423: where a trip in through a link arrives when that is not the link's own anchor (via anchor to arrival anchor): the
   * alley's arcade_back stands at the tip of the arcade's ajar back door, so a camera behind a rat arriving there sat behind the
   * door leaf; arrivals land on arcade_step instead, out of the link's walk-onto radius.
   */
  arriveAt?: Record<string, string>;
  /** P2-171: context hints by place (the first box holding the feet wins). */
  hints?: RegionHint[];
  /**
   * Water flow zones (P2-022, `systems/water.ts`): moving water that slows a wading rat, carries it along the flow and
   * sweeps it to a reset anchor off the zone's end (the back alley floor in heavy rain). Missions add their own (a hose)
   * through the runtime (`RegionRuntime.water`).
   */
  water?: FlowZone[];
  /**
   * P5-005 currents (`systems/currents.ts`): boxes over water with a direction and a speed (0.25 to 0.9 m/s). They join the
   * live water zones as `current` zones: they push a swimmer (not a wader) and the rafts, mask strokes (x0.5), draw foam,
   * bubbles and ripple lines (`world/flowView.ts`) and hum (`sfx_current_rush_loop`, louder for a faster one).
   */
  flows?: FlowSpec[];
  /** P5-007: the current cues' look in this region (opacity and colour factors, default 1): a black water reach dims them. */
  flowCues?: { alpha?: number; color?: number };
  /**
   * P5-005 floating platforms (`systems/rafts.ts`, `world/raftField.ts`): trash rafts built from the `raft_<kind>` prefabs that
   * drift between two ends on a current, carry the rat and may sink under him. The runtime owns their moving colliders.
   */
  rafts?: RaftPlacement[];
  /**
   * P4-012 rising water (`systems/waterLevel.ts`): the room floods on a mission's timer (bus `water:rise`). `spec` is the
   * flooded footprint, its floor and its islands; `show(level)` draws the level (m over the floor) whenever it changes.
   */
  risingWater?: { spec: RisingWaterSpec; show?: (level: number) => void };
  /**
   * P2-076: the camera yaw to look along at a place (a connector's pipe: along it the way the rat faces), or null. P5-083: or a
   * yaw with an arm (at least, m) and an orbit pitch (rad) to frame with (`CameraFrameInput.guideFrame`: the keypad framing a man
   * who comes for the rat).
   */
  cameraGuide?(feet: [number, number, number], facing: number): number | { yaw: number; arm: number; pitch: number } | null;
  /**
   * P2-076 attempt 2: the tube the rat is in here (a connector's pipe), or null: the pipe axis yaw (either way along it) and
   * the half width of its floor. In a tube the camera keeps its arm level along the pipe (the look yaw is held to where the
   * arm fits, never lifted over the rat) and the noise ring is drawn only on the floor strip, not across the curved walls.
   * P2-076 attempt 3: with `behind` (the yaw the camera looks along, and a distance), also `heading` (the pipe's direction
   * nearest that yaw) and `rail` (the centre line point `dist` m back along the pipe from the rat, against `heading`): the
   * camera sits there, so it stays behind the rat along the pipe, bends included (`CAMERA.tube`). `side` is how far the
   * feet are off the centre line (m, + to the right of `yaw`): a rat steering outward near the wall turns along the pipe.
   */
  tubeAt?(feet: [number, number, number], behind?: { yaw: number; dist: number }): { yaw: number; halfWidth: number; side?: number; heading?: number; rail?: [number, number] } | null;
  /**
   * P3-023: per fixed step, after the guards queued their moves and before the physics step: where the AI humans and the
   * rat's feet are now. Automatic doors read it (they open for walkers) and swap their colliders through `onPhysics`'s api.
   */
  stepActors?(dt: number, humans: readonly Vec3Tuple[], rat: Vec3Tuple | null): void;
  /**
   * P4-034: a moving platform of the region that carries the rat (the rooftops' neon sign as it tilts): per fixed step after
   * the rat's own step, its feet now; returns where the platform puts them this step, or null to leave them.
   */
  carryRat?(feet: Vec3Tuple): Vec3Tuple | null;
  /**
   * P5-027: per fixed step after the boss's own step: the region's hazards act on him (the arena's current slam). `boss` is the
   * region's Gonzo, or null; `rats` the feet of the region's AI rats (the grunts) now.
   */
  stepBoss?(dt: number, boss: BossBody | null, rats: readonly Vec3Tuple[]): void;
  /**
   * P5-027: the speed factor of an AI rat's moves with its feet here (the arena's flood slows Gonzo and the grunts to x0.6;
   * `staggered` for a boss in a reaction). 1 where nothing slows it. Haru's own wading is the water zones' rule.
   */
  actorSpeedMul?(feet: Vec3Tuple, who: 'boss' | 'rival'): number;
  /** Called once after the physics world and props exist; keep the api to run gates and levers from `onDone` and `use`. */
  onPhysics?(api: RegionPhysicsApi): void;
  /** Staging regions that own their camera (turntables): called per frame while no manual pose is set; return true if it moved the camera. */
  cameraRig?(camera: THREE.PerspectiveCamera, simTime: number): boolean;
  /**
   * Staging regions without a player: the point the readability lights (fill and rim) follow, and the world direction
   * from it toward the camera. Called after `cameraRig` each frame; return null to leave the lights where they are.
   */
  lightFocus?(): { feet: THREE.Vector3; toCamera: THREE.Vector3 } | null;
  /** P6-018: the region is going, its bus still works (it is released right after): the last word, a loop it started stops here. */
  onLeave?(): void;
  /** P7-381: the quality preset changed while the region runs (settings menu): what the region chose per preset at build time switches in place here. */
  onQuality?(q: QualityPreset): void;
  /** Region specific debug commands (`debug.region(cmd, args)`). Returns a JSON-able result. */
  debugCommand?(cmd: string, args: unknown): unknown;
  /**
   * P3-036: a cutscene's staging of things only this region knows (`ActorAction.stage`: the storm drains' Gonzo rising from
   * the black water, the thief's dive). `null` resets it (the cutscene's end); `instant` jumps to the end state.
   */
  cutsceneStage?(args: Record<string, unknown> | null, o?: { instant?: boolean }): void;
  /** Per-frame hook (flicker, wind sway). P3-023: `camera` is the view's camera (a region may cull far detail by it). */
  update?(simTime: number, dt: number, look: ResolvedLook, camera?: THREE.Camera): void;
  dispose(): void;
}

export interface RegionModule {
  id: string;
  build(ctx: BuildContext, variant: RegionVariant): Promise<BuiltRegion>;
  /**
   * P7-258: starts the worker builds of the bodies the build makes (the den's sleeping pups: a rat shape meshed on the main
   * thread is a 0.6 s frame); a background build (`RegionManager.preload`) awaits it first, so its build only takes them.
   */
  shapesAhead?(variant: RegionVariant): Promise<unknown>;
}
