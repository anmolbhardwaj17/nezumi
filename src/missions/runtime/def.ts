import type { RegionVariant } from '../../render/look';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { QueuePlayer } from '../../narrative/queue';
import type { ActorSpawn } from '../../actors/ai/spawn';
import type { RegionArrival, RuntimeActorLooks } from '../../world/arrival';
import type { GuardAct, GuardInfo, GuardSeat } from '../../actors/ai/guard';
import type { RoutePoint } from '../../actors/ai/brain';
import type { CatInfo, CatSpawn } from '../../actors/cat/cat';
import type { ShiroInfo } from '../../actors/cat/shiro';
import type { MarketCatInfo } from '../../actors/cat/marketCat';
import type { EscortInfo, EscortSpec } from '../../actors/ai/escort';
import type { RivalInfo, RivalSpec } from '../../actors/dobu/rival';
import type { PupSquadSpec } from '../../actors/pup/pupEscort';
import type { KittenAct, KittenInfo, KittenSpec } from '../../actors/cat/kittenSystem';
import type { AllyInfo } from '../../actors/ai/allySystem';
import type { AllyOrder } from '../../actors/ai/ally';
import type { PupCounts } from '../../actors/pup/pupLine';
import type { FlowZone } from '../../systems/water';
import type { PropSpec } from '../../systems/props';
import type { Interactable } from '../../systems/interact';
import type { Gnawable } from '../../systems/gnaw';
import type { GasCloudSpec } from '../../systems/hazards';
import type { ColliderDesc } from '../../physics/colliders';
import type { Object3D } from 'three';
import type { MissionCastDef } from './cast';
import type { CheckpointDef } from './checkpoints';
import type { ObjectiveNode } from './graph';
import type { OptionalObjective } from './results';
import type { CheeseSpot, LinkSpot } from './triggers';

/** Where and how a mission starts. */
export interface MissionStart {
  region: string;
  anchor: string;
}

/**
 * Runtime mission definition. `harness/data/missions.json` is the design contract (title, time, weather, reward);
 * a def in `src/missions/defs` adds the objective graph, checkpoints and pickups. `variant` overrides the look the
 * design data names.
 */
export interface MissionDef {
  id: string;
  title: string;
  /** Regions the mission uses (links to other regions are only walked through when the target is listed). */
  regions: string[];
  start: MissionStart;
  variant?: Partial<RegionVariant>;
  objectives: ObjectiveNode[];
  checkpoints: CheckpointDef[];
  /** Hidden cheese (design says 3 per mission). */
  cheese: CheeseSpot[];
  /**
   * P4-074: speaking rats the runtime stands in a region for part of the mission (Ginko at a den brief, Miso at the nest),
   * so every in-world speaker of its lines is there when the line plays (`src/missions/runtime/cast.ts`).
   */
  cast?: readonly MissionCastDef[];
  optional?: OptionalObjective;
  /** Cheese paid on first completion. */
  reward: number;
  /**
   * P2-017: carry items that are items.json ingredients and go to the den pantry: `on: 'deliver'` when the carried prop
   * `item` (default: the ingredient id) is delivered (once per run, kept over restarts), `on: 'complete'` when the mission
   * is completed.
   */
  ingredients?: ReadonlyArray<{ id: string; on: 'deliver' | 'complete'; item?: string }>;
  /** AI humans this mission adds to its regions (anchor names of the region the mission is in when the run starts). Spawned when the run starts or restarts, removed when it ends. */
  actors?: ActorSpawn[];
  /**
   * P2-134: archetypes of the AI humans its script spawns (not in `actors`), so their bark portraits are preloaded at the
   * mission start with the rest (`preloadMissionPortraits`). Region guards are read from the loaded region.
   */
  barkers?: string[];
  /**
   * P2B-003: regions where its script spawns a guard with a carried light (a flashlight or a bike headlight) that is not in
   * `actors` or an `arrivalFor`. Those loads show the region's hidden carrier lights before the warm up, so the spawn
   * changes no light count (a hidden pool shown on the spawn recompiles every lit program in that frame).
   */
  carriedLights?: readonly string[];
  /**
   * P4-050: region id to the looks of the actors its script adds there at run time (M23's white cat on the fox statue, M24's
   * kitten, the Dobu-kai ambushes of M17 and M20). Their bodies are meshed in workers from the run's start and every load of
   * that region compiles their programs in its warm up (`ActorStandIns`), so the spawn does not freeze a frame (the white
   * cat's did for 0.4 s, the M20 ambush's for 0.5 s).
   */
  runtimeActors?: Readonly<Record<string, RuntimeActorLooks>>;
  /**
   * Holds a walk-onto region link shut while it returns false (a drain that only opens with the last scrap). Default: every
   * link in `regions` is open. `now.carrying` (P2-021) is the prop id in the rat's mouth (M04: the noren opens only with the
   * capsule), null when the mouth is empty or the host cannot tell. `now.pups` (P3-031) is the group escort's counts (M16: the
   * drain opens with every pup that is not lost in the line close behind).
   */
  travelGate?(link: LinkSpot, now: { done: string[]; active: string[]; carrying?: string | null; escort?: EscortInfo | null; pups?: PupCounts | null; prisoners?: PupCounts | null }): boolean;
  /**
   * P2-116: dialogue id to the objective ids during which it may start. A started dialogue is never cut mid sentence; its
   * flavour lines may finish under a later objective. The runtime logs a listed dialogue that starts outside them
   * (`debug.mission('lines')`, a verify mission run fails on any). Dialogues not listed (barks) are not checked.
   */
  lines?: Readonly<Record<string, readonly string[]>>;
  /**
   * P2-116: instruction line id (a line that tells the player what to do) to the objectives during which it may show. The
   * director skips a stale one at its line boundary; the runtime logs any shown outside them.
   */
  instructions?: Readonly<Record<string, readonly string[]>>;
  /**
   * P6-051: dialogues the moment can overtake (advice while the teeth work, a held rat's reaction): the director may stop one
   * mid line for something that is about now, so the runtime's no cut check (P2-129) leaves them out.
   */
  staleLines?: readonly string[];
  /**
   * P2-172: places the script judges by itself (a `scripted` objective done by standing somewhere, M09's cover), declared for
   * the trigger audit (`src/missions/audit`, `node harness/bin/triggers.mjs`). Every scripted objective needs an entry; one
   * judged by state, not by a place ("hide until he gives up"), has `radius: null` and says so in `note`.
   */
  spots?: readonly MissionSpot[];
  /**
   * P2-172: region interactables that offer no prompt during this mission (M09: the tobacco machine's Drop spot, which would
   * take the capsule straight back into the cup under Mori's light).
   */
  muteInteractables?: readonly string[];
  /**
   * P2-172: carried props the rat cannot drop at will in this mission (no Drop prompt; a deliver spot still takes them). M09
   * holds the capsule: a double tap of E after the Take dropped it under Mori's light.
   */
  holdCarry?: readonly string[];
  /**
   * P3-034: a gadget (items.json `gadgets` id) in the player's slot for the whole run, owned or not (M18: Denki hands Haru
   * the Thread-Line to test; it is owned and equipped only by the mission's reward).
   */
  gadget?: string;
  /**
   * P4-007: a throwable (items.json gadget with `throwable`: `pepper_pellet`, `firecracker`) ready to throw for the whole run,
   * whatever the pouch holds (M23: Denki hands Haru his first pellets; M27 the firecracker), with its uses per job.
   */
  throwable?: string;
  /**
   * P4-010: the rat variant the player is for this mission (missions.json `play_as`; `young_tetsu` in the flashbacks M24
   * and M28). Default: missions.json, else Haru. The player rat is swapped at the mission's loads and Haru is back on the
   * first load after it; while it is not Haru there is no gadget, no throwable and no cosmetic (`meta/loadout.ts`), and
   * the save's loadout is never touched.
   */
  playAs?: string;
  /**
   * P4-009: Shiro hunts in these regions (GAME.md "Chapter 3 systems" Shiro): the region's moving cat `walker` (default
   * `shiro`) is placed at `anchor` (default where the region stands him) and starts in `state` (default stalk: he knows
   * where Haru is). Bound per region load like the gadget (a caught flow restart makes a new hunt).
   */
  shiro?: ReadonlyArray<{ region: string; walker?: string; anchor?: string; yaw?: number; state?: 'stalk' | 'ambush' | 'lose' | 'search'; known?: Vec3Tuple }>;
  /**
   * P4-009: where Shiro waits on Haru's predicted route (the objective marker and Haru's heading): a point (anchor `at`),
   * his facing (`yaw`, or the anchor `face` he looks at) and the exit anchors it watches. He goes to the one whose exit
   * Haru reaches first among those he can reach 1 s or more before Haru.
   */
  ambushSpots?: ReadonlyArray<AmbushSpotDef>;
  /**
   * P4-028: actors the region itself spawns that this mission takes out at each load of it (M23 takes the shrine's sweeping
   * priest out and sweeps its own at another post, `actors`). Ids of `BuiltRegion.actors`.
   */
  removeActors?: readonly string[];
  /**
   * P6-011 raid state (GAME.md "Chapter 5 systems"): the regions this mission raids (den, ramen_kitchen, shotengai: M41).
   * Each load of one lays the raid over it (`systems/raid.ts`: the searchers, the gas, the den's Kujo trap over the drain
   * exit, the arcade's Kujo van, the siren sweeps, the HUD chip, the raid music). Off in every mission that does not list it.
   */
  raid?: readonly string[];
  /**
   * P6-038 epilogue morning (GAME.md "Chapter 5 systems"): the regions this mission washes (shotengai, rooftops: M50). Each
   * load of one lays the morning dressing over it (`systems/morning.ts`). The arcade is its morning whenever it is day.
   */
  morning?: readonly string[];
  /**
   * P6-012: the trip a connector link takes in this mission (`short`: the repeat trip that starts near the far end), whatever
   * the save has crossed. M41 carries the oath scroll up the den to kitchen pipe: the first trip's slab is a squeeze and its
   * footing a full jump, which the bulky scroll forbids; by Chapter 5 Haru knows the short way up.
   */
  connectorTrip?: 'full' | 'short';
  /**
   * P6-017: a speaker's portrait for this mission when it is not their usual one (M43: Tetsu in the cage shows
   * `portrait_tetsu_caged`). Speaker id to image id.
   */
  portraits?: Readonly<Record<string, string>>;
  /** Mission specific reactions; kept small, most missions need none. */
  onEvent?(e: { type: string; data?: unknown }, api: MissionApi): void;
  /**
   * A per run director for scripted beats (timed hazards, ambient dialogue, actors reacting): made when the run starts
   * or restarts, stepped every fixed step while the mission runs, disposed when the run ends. It sees the world only
   * through `MissionScriptHost`.
   */
  script?(host: MissionScriptHost): MissionScript;
}

/** P4-009: an ambush spot of a hunting mission (`MissionDef.ambushSpots`), by anchors of `region`. */
export interface AmbushSpotDef {
  id: string;
  region: string;
  at: string;
  yaw?: number;
  face?: string;
  exits: readonly string[];
}

/** P4-028: what a mission script does with Shiro (`MissionScriptHost.shiro`). */
/**
 * P5-022 the hired market cat (`MissionScriptHost.marketCat`): `spawn` puts it at the anchor `post` (facing the anchor's yaw,
 * `yaw`, or the anchor `face`) and, with `lurk`, has it wait at that anchor until the ambush; `ambush` is the trigger (the bus
 * event `cat:ambush`: every lurking market cat, or `id`, springs to its post); `remove` takes it out. The id defaults to
 * `market_cat`. Fish scraps for it: `lendThrowable('fish_scrap')` (2 a job).
 */
export type MissionMarketCatOp =
  | { op: 'spawn'; id?: string; post: string; face?: string; yaw?: number; lurk?: string; lurkYaw?: number }
  | { op: 'ambush'; id?: string }
  /** P5-024: turned for good (M38): it rests at the anchor `post` (facing its yaw, `yaw`, or the anchor `face`) and no longer hunts. */
  | { op: 'turn'; id?: string; post?: string; face?: string; yaw?: number }
  | { op: 'remove'; id?: string };

/**
 * P5-023 Ginko the ally (`MissionScriptHost.ally`): `spawn` puts her at `anchor` (facing its yaw, or `yaw`) or `behind` the
 * rat (m, where there is room), with `pips` left (default 3: a script carries them across loads) and her commands on unless
 * `commands` is false; `commands` turns the buttons on or off; `order` sets Wait here or Follow; `remove` takes her out. Bound
 * to the region load. A guard's catch of her, or her last pip, fails the mission with `ally_hurt` ("Ginko is hurt").
 */
export type MissionAllyOp =
  | { op: 'spawn'; anchor?: string; yaw?: number; behind?: number; pips?: number; commands?: boolean; order?: AllyOrder; nav?: boolean }
  | { op: 'commands'; on: boolean }
  | { op: 'order'; order: AllyOrder }
  | { op: 'remove' };

export type MissionShiroOp =
  | { op: 'appear'; anchor: string; yaw?: number }
  /** P4-034: `search` starts by looking where `known` (an anchor) is, as after losing sight of Haru there. */
  | { op: 'hunt'; state?: 'stalk' | 'ambush' | 'lose' | 'search'; known?: string }
  | { op: 'remove' }
  /**
   * P4-034 (M30): the hunting cat waits crouched at anchor `anchor` facing `yaw` while Haru stays out of his reach (a lure:
   * the catwalk's sign bay under Haru on the sign's top); `swoop`: a crow (`crow`, a crow of the region) stoops at his face and
   * he is blind `seconds`, then searches; `hold`: held crouched where he stands, the hunt over (trapped under the sign).
   */
  | { op: 'lure'; anchor: string; yaw?: number }
  | { op: 'swoop'; seconds: number; crow?: string }
  | { op: 'hold' }
  /**
   * P4-031: the held white cat driven one step by the script (M27: off Mori's sofa and into his arms): the feet at `at` facing
   * `yaw`, a held pose (`sit`, `curl`) or a hop in flight (`CatWalker.drive`), the head's look (relative to the body).
   */
  | { op: 'drive'; at: Vec3Tuple; yaw: number; dt: number; hold?: 'sit' | 'curl' | null; hop?: { t: number; from: Vec3Tuple; to: Vec3Tuple } | null; look?: { yaw: number; pitch: number } | null };

/** P2-172: a place a mission script checks itself (see `MissionDef.spots`). */
export interface MissionSpot {
  /** The scripted objective it finishes. */
  objective: string;
  region: string;
  /** Anchor of `region` the radius is measured from (for the audit's shots), when the place is an anchor. */
  at?: string;
  /** Radius (m) the feet must be within, or null when the objective is judged by state, not by a place. */
  radius: number | null;
  /** The button prompt shown there, when the place has one. */
  prompt?: string;
  /**
   * P7-173: the place as a test on the feet, when the script judges a shape (a corridor's floor, a roof behind a unit), not a
   * circle round an anchor. The marker ring audit (`ringIssues`) checks the step's marker stands inside it.
   */
  zone?: (feet: Vec3Tuple) => boolean;
  note: string;
}

/** What a mission script may read and do. */
export interface MissionScriptHost {
  bus: EventBus<GameEvents>;
  dialogue: QueuePlayer;
  /** The run starts from the beginning (not from a checkpoint or restart), so opening lines should play. */
  fresh: boolean;
  feet(): Vec3Tuple | null;
  anchor(name: string): Vec3Tuple | null;
  /** Puts the rat on an anchor of the current region (a fall sends it back). False when it could not. */
  placePlayer(anchor: string): boolean;
  /** Anchor of the latest checkpoint, else the mission start. */
  checkpointAnchor(): string;
  /** Id of the objective the tracker shows, or null. */
  current(): string | null;
  /**
   * Meters between the rat and the spot of the current `reach` objective (0 inside it; null when the current objective is
   * not a reach in this region). P2-129: a director predicts the beat's end from it (`GoalEta`).
   */
  goalGap?(): number | null;
  elapsed(): number;
  /** P4-032: seconds left on the active timer objective `id` (M28's flood clock), or null when it is not running. */
  timerLeft?(id: string): number | null;
  /** Reports a mission event (`type`, `data`) on the bus like the runtime does. */
  emit(type: string, data?: Record<string, unknown>): void;
  /** Region the player is in (changes when a link carries the rat away). */
  region(): string | undefined;
  /** Ids of the objectives done so far (already restored from a checkpoint on the first step). */
  done(): string[];
  /** Finishes an active `scripted` objective. */
  complete(id: string): void;
  /** Spawns AI humans in the current region; returns the remover (no-op after the region changes). */
  spawnActors(list: readonly ActorSpawn[]): () => void;
  /** Adds carryable props to the current region; returns the remover. */
  addProps(specs: readonly PropSpec[]): () => void;
  /**
   * P2-021: adds a carryable prop to the current region straight into the rat's mouth (M04's capsule after a link or a
   * checkpoint load: a carry does not survive a region change). Returns the remover. Optional so script tests need none.
   */
  carryProp?(spec: PropSpec): () => void;
  /** P2-021: id of the prop in the rat's mouth now, or null. Optional so script tests need none. */
  carrying?(): string | null;
  /**
   * P5-014: picks the current region's own carryable prop `id` up into the rat's mouth (M33's ledger, a region prop, after a
   * load at the checkpoint past its pickup). False when there is no such prop free to take. Optional so script tests need none.
   */
  takeProp?(id: string): boolean;
  /**
   * P5-021: the current region's carryable prop `id` is stowed for good (handed over, out of the world; the mouth emptied first
   * when it holds it): M35's capsule tubes after the magnet pulls each one into the mouth. False when there is no such prop.
   * Optional so script tests need none.
   */
  stowProp?(id: string): boolean;
  addObject(o: Object3D): () => void;
  addInteractable(i: Interactable): () => void;
  /**
   * P2-030: a gnawable in the current region (M07's glue trap paper and the cage's string); returns the remover. Its
   * `onDone` runs when the rat chews through it (also the bus event `gnaw:done`). Optional so script tests need none.
   */
  addGnawable?(g: Gnawable): () => void;
  /**
   * P3-007: sprays a gas cloud in the current region (the exterminator's sprayer, a burst pipe): radius 0.6 to 1.2 m, drift up
   * to 0.3 m/s, life 12 to 20 s (GAME.md "Gas clouds"). Returns the remover (a no-op once it thinned away or the region
   * changed). Optional so script tests need none.
   */
  spawnGas?(spec: GasCloudSpec): () => void;
  /** P2-030: static colliders under one tag in the current region (M07's cage trap walls); returns the remover. */
  addColliders?(descs: readonly ColliderDesc[], tag: string): () => void;
  /**
   * P2-173: remembers a fact for the whole mission run. The script is remade on every checkpoint restart, so a flag in a
   * script local is forgotten there; a kept fact is carried over every restart (as Times caught) and never stored in a
   * checkpoint. Optional so script tests need none.
   */
  keep?(key: string): void;
  /** P2-173: a fact `keep` remembered earlier in this run (also before a checkpoint restart). */
  kept?(key: string): boolean;
  /** Read only snapshot of the AI humans of the current region. */
  guards(): GuardInfo[];
  /** Overrides where the HUD marker points (a scrap that still lies around); null gives the objective's own target back. */
  setMarker(pos: Vec3Tuple | null): void;
  /**
   * P4-057: true hides the marker and its ground ring for the current objective while it stays current (a wait whose own spot
   * is under the rat: M30's lure until the cat is in the bay); false shows them again. Optional so script tests need none.
   */
  hideMarker?(on: boolean): void;
  /**
   * P4-057: replaces the current objective's hint while it stays current (M30's sign step by where Haru is on the way up);
   * null gives the def's hint back. Optional so script tests need none.
   */
  setHint?(text: string | null): void;
  /** Sends guard `id` to search these spots (positions in the current region), for `maxSeconds` at most. False when it cannot. */
  tipGuard(id: string, spots: readonly Vec3Tuple[], maxSeconds?: number): boolean;
  /**
   * P2-033: plays a staged act on guard `id` (a cutscene: M09's Mori bends for the chewed wrapper and studies it): he stands,
   * sees and thinks nothing while it runs; null ends it. False when it cannot. Optional so script tests need none.
   */
  actGuard?(id: string, act: GuardAct | null): boolean;
  /**
   * P2-034: gives guard `id` a seat he sits on while he is calm at home (M10's night cook drinking at the counter); his
   * senses and brain run as usual (`GuardSeat`). Calling it again with a new yaw swivels him on the stool. Optional so
   * script tests need none.
   */
  seatGuard?(id: string, seat: GuardSeat | null): boolean;
  /**
   * P4-030: gives guard `id` a new route (world positions; M26's Mori gets off his stool and walks from the bath to his
   * locker): calm, he walks it at once; his senses and brain run as usual. False when it cannot. Optional so script tests need
   * none.
   */
  routeGuard?(id: string, route: readonly RoutePoint[], mode?: 'loop' | 'pingpong'): boolean;
  /**
   * P4-030: the current region's own staging (`BuiltRegion.cutsceneStage`, the hook a cutscene's `do: 'stage'` uses): M26
   * writes the evidence room code on Mori's page and shows the page taken after a restart. Optional so script tests need none.
   */
  stageRegion?(args: Record<string, unknown> | null): void;
  /**
   * P6-039: a story cut to `anchor` of `region`, not a walk through a link (M50's rooftops to the den): the screen fades to the
   * loading screen (always shown, with a tip), the region swaps behind it and the run goes on there (`region:loaded` tells the
   * script). False when it cannot start now. `face`: an anchor the rat looks at. Optional so script tests need none.
   */
  storyCut?(region: string, anchor: string, face?: string): boolean;
  /**
   * P4-030: a four digit secret of this save by name (`SaveData.codes`), drawn the first time it is asked for and kept in the
   * save (M26's evidence room code on Mori's page; M35's door takes it). Optional so script tests need none.
   */
  secretCode?(key: string): string;
  /**
   * P2-034: opens the cooking minigame for `dish` over the paused game (a mission's stove cook spot, M10). Obaa Miso's
   * step tips show for the step kinds the save has not seen yet (the host marks them seen). `tipLines` and `gradeLines`
   * replace her Chapter 1 tip line of a step kind and her line for a final grade with the mission's own dialogue ids.
   * `onDone` gets the result, or null when the cook was left. Nothing is paid or used from the pantry. False when it
   * cannot open. Optional so script tests need none.
   */
  openCooking?(dish: string, opts: MissionCookOptions): boolean;
  /** P2-025: adds cats to the current region (M05's alley cat); returns the remover. Optional so script tests need none. */
  spawnCats?(list: readonly CatSpawn[]): () => void;
  /** P2-025: read only snapshot of the cats of the current region. */
  cats?(): CatInfo[];
  /**
   * P2-029: an escort (Kobu) that follows the rat on his trail in the current region (`actors/ai/escort.ts`); returns the
   * remover. Freed from a trap by the `mission:event` named in `freeOn` (default `escort_free`). Optional so script tests need none.
   */
  spawnEscort?(spec: EscortSpec): () => void;
  /** P2-029: read only snapshot of the escort, or null. */
  escort?(): EscortInfo | null;
  /**
   * P3-016: the group escort (up to four pups in their nests; a squeak gathers them) in the current region
   * (`actors/pup/pupEscort.ts`); returns the remover. A pup grabbed by a human raises `mission:event` `pup_lost`.
   */
  spawnPups?(spec: PupSquadSpec): () => void;
  /** P6-019: the mass escort: up to eight prisoners in the region (`RegionRuntime.spawnPrisoners`). */
  spawnPrisoners?(spec: PupSquadSpec): () => void;
  /** P6-026: a freed prisoner takes an authored run (`PupLine.run`, M46: the stern gate, the leap, the quay). False when it cannot. */
  runPrisoner?(id: string, path: ReadonlyArray<{ pos: Vec3Tuple; verb?: 'walk' | 'jump'; mode?: string }>, speed: number, endYaw: number): boolean;
  /** P6-026: the rat is sneaking now (M46's teach step: a sneak holds in a gust). */
  sneaking?(): boolean;
  /** P3-016: the group escort's counts (with you, waiting, lost, home, fleeing), or null. */
  pups?(): PupCounts | null;
  /** P6-019: the mass escort's counts (`line` is "with you", `total - lost` the rats left). */
  prisoners?(): PupCounts | null;
  /**
   * P4-029: young Shiro, the kitten that follows young Tetsu on his trail (`actors/cat/kittenSystem.ts`), in the current region;
   * returns the remover (a no-op once the region changed). M24 spawns it in its basket by the alley's back door.
   */
  spawnKitten?(spec: KittenSpec): () => void;
  /** P4-029: read only snapshot of the kitten (state, place, gap, bells), or null. */
  kitten?(): KittenInfo | null;
  /** P4-029: out of the basket (`release`), a walk to a spot and the curled sleep (`curl`), or following from a spot (`place`). */
  kittenAct?(op: KittenAct): boolean;
  /**
   * P4-028: Shiro on the script's cue in the current region (M23: the white cat appears on a fox statue after the capsule).
   * `appear` puts the white cat (the moving cat `shiro`) at an anchor, held still (no hunt yet); `hunt` starts the hunt with
   * the mission's `ambushSpots` of this region (the held cat moves); `remove` takes him out. Bound to the region load like
   * the gadget (a caught flow restart loads a fresh region). False when it cannot. Optional so script tests need none.
   */
  shiro?(op: MissionShiroOp): boolean;
  /** P4-028: read only snapshot of the hunting Shiro (state, place, ambush spot, the pounce), or null with none. */
  shiroInfo?(): ShiroInfo | null;
  /** P5-022: the hired market cat on the script's cue in the current region (spawn, ambush, remove). False when it cannot. */
  marketCat?(op: MissionMarketCatOp): boolean;
  /** P5-022: read only snapshot of the current region's market cats (state, place, scrap, the pounce). */
  marketCats?(): MarketCatInfo[];
  /** P5-023: Ginko the ally in the current region (spawn, commands, order, remove). False when it cannot. */
  ally?(op: MissionAllyOp): boolean;
  /** P5-023: read only snapshot of Ginko (state, order, pips, place, trip), or null. */
  allyInfo?(): AllyInfo | null;
  /**
   * P4-031: pedestrians on the current region's sidewalk lanes (`BuiltRegion.crowd`, the crowd archetype: M27's street canyon);
   * returns the remover (a no-op once the region changed). Optional so script tests need none.
   */
  spawnCrowd?(count: number, seed?: string): () => void;
  /** P4-031: where the current region's pedestrians walk now (out of sight ones left out). Optional so script tests need none. */
  crowd?(): Vec3Tuple[];
  /**
   * P4-031: readies a throwable in the pouch from now on in this region load (M27: Denki hands over the firecracker after the
   * reveal), like `MissionDef.throwable` for the whole run. Optional so script tests need none.
   */
  lendThrowable?(id: string): void;
  /**
   * P3-014: Dobu-kai rival rats in the current region (`actors/dobu/rival.ts`: grunts and the thief, a group shares one
   * attack token and one fight); returns the remover. Their fights raise `mission:event` combat_start, combat_telegraph,
   * dodge_ok, bite_hit, lunge_hit and dobu_beaten.
   */
  spawnRivals?(list: readonly RivalSpec[]): () => void;
  /**
   * P3-033: read only snapshot of the rival rats of the current region (mode, place, tail gap, fight phase), empty with none.
   * M17 reads where its tail stands. Optional so script tests need none.
   */
  rivals?(): RivalInfo[];
  /**
   * P3-035: these rival rats of the current region (every one without ids) stop fighting and run off unhurt, gone a few
   * seconds later (M20's grunts once the thief has the capsule). Optional so script tests need none.
   */
  callOffRivals?(ids?: readonly string[]): void;
  /** P3-035: what rival rat `id` carries in its mouth now (M20's thief picks the dropped capsule up); null its own item. */
  rivalCarry?(id: string, carry: 'capsule' | null): void;
  /** P4-067: a rival hunting Haru stands and faces him for `sec` s (0 ends a stare down now: M17's lesson ends). */
  holdRival?(id: string, sec: number): void;
  /**
   * P7-178: a taught crow dive (M22's first): crow `id`, locking on the rat now, holds its lock `hold` s longer, the other crows
   * wait `calm` s, and the camera looks up at it through the lock and the start of its stoop. False when it cannot now. Optional so script tests need none.
   */
  crowTeach?(o: CrowTeach): boolean;
  /** P7-207: every flying crow drops a lock and waits at least `secs` s (M22 holds the sky while Ginko briefs). Optional. */
  crowsCalm?(secs: number): void;
  /**
   * P7-179: a local camera hint: the follow camera turns to look along `yaw` (rad, the view's heading: 0 looks +z, -pi/2 looks
   * -x) and holds it like look input (no ledge overlook stop or side swing turns it away; look input still wins for a while),
   * over the region's own guide. The script sets it where it applies and clears it with null (M27's sill: the way out).
   * Gate it by place, not by the rat's facing: a facing gate flips the camera as the rat turns, and a camera relative stick
   * then walks the rat in circles. Optional so script tests need none.
   */
  cameraHint?(h: { yaw: number } | null): void;
  /**
   * P7-178: the HUD marks these spots (world points on the floor) with a small "Cover" tag for `secs` s of the run (M22's
   * taught dive: where to hide from a crow). An empty list or 0 s takes them down. Optional so script tests need none.
   */
  markCover?(spots: readonly Vec3Tuple[], secs: number): void;
  /**
   * P2-025: sets (adds or moves, by id) a water flow zone in the current region (`RegionRuntime.water`, M05's sweeper hose is
   * a `stream` set every step), or removes the zone `id`. Optional so script tests need none.
   */
  setWater?(zone: FlowZone): void;
  removeWater?(id: string): void;
}

/** P7-178: a taught crow dive (`MissionScriptHost.crowTeach`). */
export interface CrowTeach {
  id: string;
  /** Extra lock time (s) before the dive. */
  hold: number;
  /** The other crows drop their lock and wait this long (s). */
  calm: number;
  /** How far the view turns to the crow (0..1). */
  weight?: number;
}

/** P2-034: what a mission's cook spot asks of the cooking minigame (`MissionScriptHost.openCooking`). */
export interface MissionCookOptions {
  tipLines?: Readonly<Record<string, string>>;
  gradeLines?: Readonly<Record<string, string>>;
  /** A step tip went up on the card (the step kind). */
  onTip?(kind: string): void;
  onDone(result: { dish: string; grade: string; score: number } | null): void;
}

export interface MissionScript {
  step(dt: number): void;
  dispose(): void;
  /**
   * P2-164: what this script adds as soon as `region` loads (M02: the cook, the lid and the scraps in the kitchen). A
   * connector trip into that region builds and compiles it in the background, so the hand over frame does not.
   */
  arrivalFor?(region: string): RegionArrival | null;
}

/** What mission code may do to its own run. */
export interface MissionApi {
  complete(id: string): void;
  fail(reason: string): void;
  markOptional(id: string): void;
  playDialogue(id: string): void;
}

/** A resolved cheese spot in the loaded region. */
export interface PlacedCheese {
  id: string;
  pos: Vec3Tuple;
}
