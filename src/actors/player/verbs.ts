import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { FoleyEnv } from './foley';
import type { BossFrameIn } from './bossCam';
import type { CameraGuideAt } from './cameraRig';
import type { BalanceLine } from '../../systems/balance';
import type { Climbable, ClimbPole } from '../../systems/climb';
import type { Gnawable } from '../../systems/gnaw';
import type { Interactable } from '../../systems/interact';
import type { HideSpot } from '../../systems/hide';
import type { FightTarget } from '../../systems/fight';
import type { PropWorld } from '../../systems/props';
import type { SqueezeGap } from '../../systems/squeeze';
import type { SwingCord } from '../../systems/swing';
import type { HookPoint, ZipLine } from '../../systems/threadLine';
import type { Pullable } from '../../systems/magnet';
import type { SlidePath } from '../../systems/slide';
import type { Launcher } from '../../systems/launcher';
import type { WaterSample } from '../../systems/water';
import type { GustAt } from '../../systems/gusts';

/** Everything in the world the player verbs act on. Built by the region runtime from the built region. */
export interface VerbContext {
  bus: EventBus<GameEvents>;
  climbables: readonly Climbable[];
  /** Free standing poles (P2-062): climbed up and down and circled. */
  poles?: readonly ClimbPole[];
  /** Balance lines (P2-061): the player steps their sway and runs along them. */
  balanceLines?: readonly BalanceLine[];
  /** Swing cords (P2-063): grabbed in the air, pumped and let go of. A live list: a gadget may add one at run time. */
  swingCords?: readonly SwingCord[];
  /** P3-017: adds a swing cord at run time (the Thread-Line's line to a hook, its loop on a zip line); returns the remover. */
  addSwingCord?: (c: SwingCord) => () => void;
  /** P3-017: the region's Thread-Line hook points and zip lines (`BuiltRegion.hooks`, `zipLines`). */
  hooks?: readonly HookPoint[];
  zipLines?: readonly ZipLine[];
  /** P5-016: the region's magnet charm pullables (`BuiltRegion.pullables`). */
  pullables?: readonly Pullable[];
  /** P2-064: the region's slides (gutters, rails) and spring launchers (`BuiltRegion.slides`, `launchers`). */
  slides?: readonly SlidePath[];
  launchers?: readonly Launcher[];
  squeezeGaps: readonly SqueezeGap[];
  gnawables: readonly Gnawable[];
  /** Fixed interactables from the region (levers, delivery spots). Pickups come from `props`. */
  interactables: readonly Interactable[];
  props: PropWorld | null;
  /** The region's hide spots (the Hide prompt and the hide verb). */
  hideSpots?: readonly HideSpot[];
  /** False while the Hide prompt would only be noise (story dialogue up, or nobody awake and hostile in the region, like the den). Default true. */
  hideAvailable?: () => boolean;
  /** P2-172: false for a carry the mission holds in the mouth (M09's capsule): no Drop prompt, interact does not drop it. Default true. */
  canDrop?: (propId: string) => boolean;
  /**
   * P3-013: what the bite and the lunge can hit (rival rats, the debug sparring sack). A live list: the combat AI (P3-014)
   * adds and removes its rats at run time.
   */
  fightTargets?: readonly FightTarget[];
  /** P3-013: feet of the humans and cats near the rat: attack does nothing close to them (combat is vs rats only). */
  nonCombatants?: () => readonly Vec3Tuple[];
  /** P3-037: a fight is on (a rival wound up: `fight:start` not ended): attack is live even with no target near. */
  fightOn?: () => boolean;
  /** P4-067: seconds until a rival's strike is due on Haru (a telegraph's end, 0 in a strike), or null: the perfect dodge. */
  fightThreat?: () => number | null;
  /** Feet positions of the AI humans in the region: the hide camera keeps its arm clear of the nearest one. */
  humans?: () => readonly Vec3Tuple[];
  /** P6-051: where a rat a rescue holds is now (`GnawRescue.who`), or null: Haru looks at it through the release beat. */
  ratPos?: (who: string) => Vec3Tuple | null;
  /**
   * P4-055: who the hide peek view frames (hidePeek.ts): the AI humans and hunting cats, `alert` when on to something
   * (suspicious, investigating, searching, chasing): those are framed first; `ambient` walkers are never framed, only kept
   * clear of (as every human is; `sitting`: a seated man's knees reach forward).
   */
  threats?: () => readonly { pos: Vec3Tuple; yaw: number; kind: 'human' | 'cat'; alert: boolean; ambient: boolean; sitting: boolean }[];
  /** Boxes that knock the rat out when its feet enter one (P2-058: a drop into the void, a deep drain). */
  killVolumes?: readonly KillVolume[];
  /** Where the current objective is (the HUD marker's point), for the head to glance at when it is close (P2-057). */
  objective?: () => Vec3Tuple | null;
  /** P2-032, P7-226: a cutscene's look at point for the head (held, not a glance), or null. */
  lookAt?: () => Vec3Tuple | null;
  /**
   * P2-076: a camera yaw to turn toward here (a connector's pipe: along the pipe the way the rat faces), or null. In a tight
   * space auto follow is off, so without it the camera stayed looking down the pipe's first leg after a bend.
   */
  cameraGuide?: (feet: Vec3Tuple, facing: number) => CameraGuideAt;
  /**
   * P7-294: a watcher the camera may turn a little to show, the first moments of his scan (M11's bagman looking up), or null:
   * his eyes. Only when he is off screen and the player does not own the view (`CameraRig` `attend`).
   */
  cameraAttend?: () => Vec3Tuple | null;
  /**
   * P7-437: a crow diving at the rat (or lined up for it): the follow camera tilts up to keep it and the rat in one frame,
   * the Thread-Line hook aim's framing (`CAMERA.hookAim`), or null.
   */
  cameraSky?: () => Vec3Tuple | null;
  /** P4-029: a follower the follow camera keeps in view (the kitten on young Tetsu's trail), or null (`CAMERA.follower`). */
  cameraFollower?: () => Vec3Tuple | null;
  /** P5-029: while a boss fight runs, what the boss camera frames beside Haru (`bossCam.ts`), else null. */
  cameraBoss?: (feet: Vec3Tuple) => BossFrameIn | null;
  /** P2-076 attempt 2: the tube the rat is in (a connector's pipe: axis yaw, floor half width), or null (`BuiltRegion.tubeAt`). */
  tubeAt?: (feet: Vec3Tuple, behind?: { yaw: number; dist: number }) => { yaw: number; halfWidth: number; side?: number; heading?: number; rail?: [number, number] } | null;
  /** P2-022: the water at the feet (a flow zone: wading slows the rat, the flow carries it), or null when dry. */
  water?: (feet: Vec3Tuple) => WaterSample | null;
  /** P4-012: the water's surface height over (x, z), whatever the feet height (swimming floats on it), or null. */
  waterSurface?: (x: number, z: number) => number | null;
  /** P4-005: the wind gust at the feet (a gust zone's phase and push), or null outside every zone. */
  gust?: (feet: Vec3Tuple) => GustAt | null;
  /** P2B-015: the floor's wetness and foley-only spots (puddles, grates) the claw foley sounds on. */
  foley?: FoleyEnv;
}

/** An axis aligned box (world meters). */
export interface KillVolume {
  min: Vec3Tuple;
  max: Vec3Tuple;
}

/** Numbers that dish buffs, upgrades and big rats change. Defaults are the normal rat. */
export interface PlayerTuning {
  speedMul: number;
  /** Multiplies every noise radius (menma crunch: 0.7). */
  noiseMul: number;
  gnawSpeedMul: number;
  staminaMaxMul: number;
  /** Body scale. Above a gap's `maxScale` the rat cannot squeeze. */
  scale: number;
}

export const defaultTuning = (): PlayerTuning => ({ speedMul: 1, noiseMul: 1, gnawSpeedMul: 1, staminaMaxMul: 1, scale: 1 });
