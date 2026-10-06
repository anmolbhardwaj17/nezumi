import RAPIER from '@dimforge/rapier3d-compat';

export type Rapier = typeof RAPIER;

let ready: Promise<Rapier> | null = null;
let loaded: Rapier | null = null;

/** Initialises the Rapier WASM once. Await this before creating any `PhysicsWorld` (works in the browser and in Node). */
export function initRapier(): Promise<Rapier> {
  ready ??= RAPIER.init().then(() => {
    loaded = RAPIER;
    return RAPIER;
  });
  return ready;
}

/** The initialised Rapier module. Throws a clear error if `initRapier()` was not awaited first. */
export function rapier(): Rapier {
  if (!loaded) throw new Error('Rapier is not initialised: await initRapier() before creating a physics world');
  return loaded;
}
