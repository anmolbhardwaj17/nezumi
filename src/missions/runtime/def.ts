import type { RegionVariant } from '../../render/look';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { QueuePlayer } from '../../narrative/queue';
import type { ActorSpawn } from '../../actors/ai/spawn';
import type { CheckpointDef } from './checkpoints';
import type { ObjectiveNode } from './graph';
import type { OptionalObjective } from './results';
import type { CheeseSpot } from './triggers';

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
  optional?: OptionalObjective;
  /** Cheese paid on first completion. */
  reward: number;
  /** AI humans this mission adds to its regions (anchor names of the region the mission is in when the run starts). Spawned when the run starts or restarts, removed when it ends. */
  actors?: ActorSpawn[];
  /** Mission specific reactions; kept small, most missions need none. */
  onEvent?(e: { type: string; data?: unknown }, api: MissionApi): void;
  /**
   * A per run director for scripted beats (timed hazards, ambient dialogue, actors reacting): made when the run starts
   * or restarts, stepped every fixed step while the mission runs, disposed when the run ends. It sees the world only
   * through `MissionScriptHost`.
   */
  script?(host: MissionScriptHost): MissionScript;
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
  elapsed(): number;
  /** Reports a mission event (`type`, `data`) on the bus like the runtime does. */
  emit(type: string, data?: Record<string, unknown>): void;
}

export interface MissionScript {
  step(dt: number): void;
  dispose(): void;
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
