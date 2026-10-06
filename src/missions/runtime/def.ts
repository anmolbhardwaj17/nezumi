import type { RegionVariant } from '../../render/look';
import type { Vec3Tuple } from '../../core/events';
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
  /** Mission specific reactions; kept small, most missions need none. */
  onEvent?(e: { type: string; data?: unknown }, api: MissionApi): void;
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
