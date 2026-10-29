import type { PrefabDef, PrefabFamily } from './types';
import { UTILITY_PREFABS } from './utility';
import { CONTAINER_PREFABS } from './containers';
import { FURNITURE_PREFABS } from './furniture';
import { SMALL_PREFABS } from './small';
import { VEHICLE_PREFABS } from './vehicles';
import { RAFT_PREFABS } from './rafts';

export * from './types';

/** The prefab library v1: every prop the regions place, in the order the gallery shows them. */
export const PREFABS: readonly PrefabDef[] = [...UTILITY_PREFABS, ...CONTAINER_PREFABS, ...RAFT_PREFABS, ...FURNITURE_PREFABS, ...VEHICLE_PREFABS, ...SMALL_PREFABS];

const BY_ID = new Map(PREFABS.map((p) => [p.id, p]));

export type PrefabId = string;

export const PREFAB_IDS: readonly string[] = PREFABS.map((p) => p.id);

export const prefabDef = (id: string): PrefabDef => {
  const d = BY_ID.get(id);
  if (!d) throw new Error(`unknown prefab id: ${id}`);
  return d;
};

export const hasPrefab = (id: string): boolean => BY_ID.has(id);

export const prefabsInFamily = (family: PrefabFamily): PrefabDef[] => PREFABS.filter((p) => p.family === family);
export { RAFT_PREFABS } from './rafts';
